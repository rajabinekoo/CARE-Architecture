import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { after, describe, it } from "node:test";
import { network } from "hardhat";
import { BaseError, ContractFunctionRevertedError, decodeFunctionResult, zeroAddress,
  type Abi, type Address, type Hex } from "viem";
import { capability, domain, encodeCall, normalizeAddress as addr, requireHex } from "./helpers.js";
import { actors, admins, apply, capabilities, count, directed, domains, generated, initial,
  modules, operationsPerSeed, seeds, type Actor, type Domain, type Operation, type State } from "./model/MatchedRoutingOracle.js";

const profiles = ["domain-keyed", "hierarchical-shared", "care-v2"] as const;
type Profile = typeof profiles[number];
type Contract = { address: Address; abi: Abi };
type Invocation = { target: Contract; name: string; args: readonly unknown[] };
const mutationMode = process.env.CARE_G51_MODE === "mutation";
const traces = [{label:"directed", ops:directed}, ...(!mutationMode ? seeds.map(seed =>
  ({label:`seed-${seed}`,ops:generated(seed,operationsPerSeed)})) : [])];
const hash = (x: string | Buffer) => createHash("sha256").update(x).digest("hex");
const evidence: Array<{profile:Profile; label:string; operations:number; traceSha256:string;
  stateSequenceSha256:string; workloadBytecodeSha256:Record<string,string>; outcomes:Record<string,number>; steps:unknown[]}> = [];

// Only explicit mismatches produce this marker. RPC/compile/deployment errors
// propagate normally and must never be scored as killed mutants.
function equal(actual: unknown, expected: unknown, profile: Profile, step: number, check: string) {
  try { assert.deepEqual(actual, expected); }
  catch (error) {
    console.log(`[G51_MISMATCH] profile=${profile} step=${step} check=${check}`);
    throw error;
  }
}

describe("G5.1: common-spec differential conformance", async () => {
  const { viem } = await network.create();
  const client = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();
  const w = Object.fromEntries(actors.map((a,i)=>[a,wallets[i]!])) as Record<Actor, typeof wallets[number]>;
  const ds = {D1:domain("g51-D1"),D2:domain("g51-D2")};
  const cs = {C1:capability("g51-C1"),C2:capability("g51-C2"),C3:capability("g51-C3")};
  const call = (target:Contract,name:string,...args:unknown[]):Invocation=>({target,name,args});
  async function send(i:Invocation,actor:Actor) {
    const wallet = w[actor];
    const tx = await wallet.sendTransaction({account:wallet.account,chain:wallet.chain,
      to:i.target.address,data:encodeCall(i.target.abi,i.name,i.args)});
    const r = await client.waitForTransactionReceipt({hash:tx});
    assert.equal(r.status,"success","Unexpected transaction failure after successful simulation");
    return r.transactionHash;
  }
  async function read(i:Invocation) {
    const r = await client.call({to:i.target.address,data:encodeCall(i.target.abi,i.name,i.args)});
    return decodeFunctionResult({abi:i.target.abi,functionName:i.name,data:requireHex(r.data)});
  }
  async function fixture(profile:Profile) {
    const g = w.global.account.address;
    let entry:Contract, registry:Contract, ras: Record<Domain,Contract> | undefined;
    if (profile === "care-v2") {
      entry = await viem.deployContract("RuntimeKernel",[g]); registry=entry;
      ras = {D1:await viem.deployContract("ResolutionAuthority",[ds.D1,w.adminA.account.address]),
        D2:await viem.deployContract("ResolutionAuthority",[ds.D2,w.adminB.account.address])};
    } else if (profile === "domain-keyed") {
      entry = await viem.deployContract("DomainKeyedRegistry",[g]); registry=entry;
    } else {
      registry = await viem.deployContract("SharedDomainRegistry",[g]);
      entry = await viem.deployContract("HierarchicalRouter",[g,registry.address]);
    }
    const ms = {M1:await viem.deployContract("ComputeModuleV1"),M2:await viem.deployContract("ComputeModuleV2")};
    const data = encodeCall(ms.M1.abi,"compute",[40n]);
    const workloadBytecodeSha256 = Object.fromEntries(await Promise.all(modules.map(async m=>[m,
      hash(requireHex(await client.getCode({address:ms[m].address})))])));
    // Include errors bubbled from external resolver contracts when decoding a
    // simulation. Do not compare RPC error message strings or assume success.
    const resolverAbi = ras ? ras.D1.abi : registry.abi;
    const extraErrors = resolverAbi.filter(x=>x.type === "error");
    function local(d:Domain,name:string,...args:unknown[]) {
      return ras ? call(ras[d],name,...args) : call(registry,name,ds[d],...args);
    }
    const activate = (d:Domain) => call(registry,"registerDomain",ds[d],ras?.[d].address ?? w[admins[d]].account.address);
    for (const d of domains) await send(activate(d),"global");
    const inv = (o:Operation):Invocation => {
      switch(o.kind) {
        case "activate": return activate(o.d);
        case "deactivate": return call(registry,"deactivateDomain",ds[o.d]);
        case "admit": return local(o.d,"admitModule",ms[o.m].address);
        case "revoke": return local(o.d,"revokeModule",ms[o.m].address);
        case "bind": return local(o.d,"bind",cs[o.c],ms[o.m].address);
        case "unbind": return local(o.d,"unbind",cs[o.c]);
        case "batch": return local(o.d,"bindBatch",o.entries.map(([c])=>cs[c]),o.entries.map(([,m])=>ms[m].address));
        case "execute": return call(entry,"execute",ds[o.d],cs[o.c],data);
      }
    };
    async function simulate(i:Invocation, actor:Actor):Promise<{error?:string; result?:unknown}> {
      // ABI errors already declared by the target are not duplicated.
      const known = new Set(i.target.abi.filter(x=>x.type==="error").map(x=>x.name));
      const abi:Abi = [...i.target.abi,...extraErrors.filter(x=>!known.has(x.name))];
      try {
        const r = await client.simulateContract({address:i.target.address,abi,functionName:i.name,
          args:i.args,account:w[actor].account.address});
        return {result:r.result};
      } catch (e) {
        const revert = e instanceof BaseError ? e.walk(x=>x instanceof ContractFunctionRevertedError) : undefined;
        if (revert instanceof ContractFunctionRevertedError && revert.data?.errorName) {
          return {error:revert.data.errorName};
        }
        throw e;
      }
    }
    function symbolic(value:unknown) {
      const a = addr(value);
      if (a === addr(zeroAddress)) return null;
      return modules.find(m=>addr(ms[m].address)===a) ?? `unexpected:${a}`;
    }
    async function snapshot() {
      return Object.fromEntries(await Promise.all(domains.map(async d=>{
        const authority = ras ? addr(await read(call(registry,"authorityOf",ds[d]))) : null;
        const active = ras ? authority!==addr(zeroAddress) : await read(call(registry,"isActive",ds[d]));
        const localAdmin = ras ? await read(call(ras[d],"administrator")) : await read(call(registry,"domainAdministrator",ds[d]));
        return [d,{active, authorityValid:ras ? authority===addr(zeroAddress)||authority===addr(ras[d].address) : true,
          administrator:actors.find(a=>addr(w[a].account.address)===addr(localAdmin)),
          admitted:Object.fromEntries(await Promise.all(modules.map(async m=>[m,await read(local(d,"isAdmitted",ms[m].address))]))),
          bindings:Object.fromEntries(await Promise.all(capabilities.map(async c=>[c,symbolic(await read(local(d,"moduleOf",cs[c])))]))),
          counts:Object.fromEntries(await Promise.all(modules.map(async m=>{
            const n = await read(local(d,"bindingCount",ms[m].address));
            assert.equal(typeof n,"bigint"); return [m,String(n)];
          })))}];
      })));
    }
    return {inv,simulate,snapshot,ms,workloadBytecodeSha256};
  }
  function expectedSnapshot(s:State) {
    return Object.fromEntries(domains.map(d=>[d,{...s[d],authorityValid:true,
      counts:Object.fromEntries(modules.map(m=>[m,String(count(s[d],m))]))}]));
  }
  for (const profile of profiles) for (const {label,ops} of traces) {
    it(`${profile}: ${label}`,async()=>{
      const f=await fixture(profile);
      let state=initial();
      const outcomes:Record<string,number>={}, steps:unknown[]=[];
      const states=createHash("sha256");
      const compare=async(step:number)=>{
        const actual=await f.snapshot();
        equal(actual,expectedSnapshot(state),profile,step,"snapshot");
        // Canonicalize by selecting keys in a fixed order (not RPC addresses).
        states.update(JSON.stringify(domains.map(d=>actual[d]))+"\n");
        return hash(JSON.stringify(domains.map(d=>actual[d])));
      };
      await compare(0);
      for (const [index,op] of ops.entries()) {
        const step=index+1;
        const expected=apply(state,op), invocation=f.inv(op);
        const actual=await f.simulate(invocation,op.actor);
        equal(actual.error,expected.error,profile,step,"outcome");
        let txHash:Hex|undefined, value:string|undefined;
        if (!expected.error) {
          if (op.kind==="execute") {
            assert.ok(expected.target);
            const result=decodeFunctionResult({abi:f.ms.M1.abi,functionName:"compute",data:requireHex(actual.result)});
            equal(result,expected.target==="M1"?41n:42n,profile,step,"execution-result");
            value=String(result);
          }
          txHash=await send(invocation,op.actor);
        }
        state=expected.state;
        const snapshotSha256=await compare(step);
        const key=`${op.kind}:${actual.error??"accepted"}`;
        outcomes[key]=(outcomes[key]??0)+1;
        steps.push({step,op,outcome:actual.error??"accepted",value,txHash,snapshotSha256});
      }
      evidence.push({profile,label,operations:ops.length,traceSha256:hash(JSON.stringify(ops)),
        stateSequenceSha256:states.digest("hex"),workloadBytecodeSha256:f.workloadBytecodeSha256,outcomes,steps});
      console.log(`[G51_TRACE_PASS] profile=${profile} label=${label} operations=${ops.length}`);
    });
  }
  after(async()=>{
    if (mutationMode || evidence.length!==profiles.length*traces.length) return;
    for (const {label} of traces) {
      const rows=evidence.filter(e=>e.label===label);
      assert.equal(new Set(rows.map(e=>e.traceSha256)).size,1);
      assert.equal(new Set(rows.map(e=>e.stateSequenceSha256)).size,1);
      for(const row of rows.slice(1)) {
        assert.deepEqual(row.outcomes,rows[0].outcomes);
        assert.deepEqual(row.workloadBytecodeSha256,rows[0].workloadBytecodeSha256);
      }
    }
    const root="results/revision-v2/baseline-validation";
    await mkdir(root,{recursive:true});
    const dir=await mkdtemp(`${root}/differential-`);
    async function files(path:string):Promise<string[]> {
      const entries=await readdir(path,{withFileTypes:true});
      const nested=await Promise.all(entries.map(e=>e.isDirectory()?files(`${path}/${e.name}`):[`${path}/${e.name}`]));
      return nested.flat().sort();
    }
    const paths=[...await files("contracts"),...await files("test"),"hardhat.config.ts","tsconfig.json","package.json","pnpm-lock.yaml"];
    const sha256=Object.fromEntries(await Promise.all(paths.map(async p=>[p,hash(await readFile(p))])));
    function git(...args:string[]) {try{return execFileSync("git",args,{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();}catch{return null;}}
    await writeFile(`${dir}/differential.json`,JSON.stringify({status:"passed-bounded-common-contract",node:process.version,
      gitHead:git("rev-parse","HEAD"),gitStatus:git("status","--porcelain"),seeds,operationsPerSeed,sha256,evidence},null,2)+"\n");
    console.log(`[G51] ${evidence.reduce((s,e)=>s+e.operations,0)} profile-operation checks; ${dir}/differential.json`);
  });
});
