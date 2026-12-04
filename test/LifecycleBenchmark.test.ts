import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { network } from "hardhat";
import { decodeFunctionResult, keccak256, stringToHex, type Abi, type Address, type Hex } from "viem";
import { capability, domain, encodeCall, requireHex, normalizeAddress as addr } from "./helpers.js";
import { phaseRecorder, receiptRow, writeG9, type G9Row } from "./lifecycleEvidence.js";

const profiles = ["domain-keyed", "hierarchical-shared", "care-v2"] as const;
type Profile = typeof profiles[number] | "care-integrity";
type Contract = { address: Address; abi: Abi };
const cells = [[1,1,1],[1,8,1],[1,32,1],[4,8,1],[16,8,1],[16,32,1],[4,8,4],[4,8,8],[4,32,32]] as const;
const repeats = 3;
// Stay within the observed Hardhat L1 transaction cap for every migration copy.
// Receipt gasUsed, not this explicit limit, is the measured cost.
const migrationCopyGasLimit = 16_777_216n;
const rows: G9Row[] = [];
const codeHashes = new Map<string, Hex>();

describe("G9: controlled lifecycle and workload measurements", { skip: process.env.CARE_G9 !== "1" }, async () => {
  const { viem } = await network.create();
  const client = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();
  const [global, localA, localB, user, reviewer] = wallets;
  type Actor = typeof global;
  const read = async (target: Contract, name: string, args: readonly unknown[]) => decodeFunctionResult({abi:target.abi,functionName:name,data:requireHex((await client.call({account:user.account.address,to:target.address,data:encodeCall(target.abi,name,args)})).data)});
  async function send(target: Contract, name: string, args: readonly unknown[], actor: Actor, gas?: bigint) {
    const hash=await actor.sendTransaction({account:actor.account,chain:actor.chain,to:target.address,data:encodeCall(target.abi,name,args),...(gas === undefined ? {} : {gas})});
    const r=await client.waitForTransactionReceipt({hash}); assert.equal(r.status,"success"); return r;
  }
  function recorder() { return phaseRecorder(() => client.getBlockNumber({cacheTime:0}), async n => {
    const b=await client.getBlock({blockNumber:n,includeTransactions:true});
    assert.equal(b.transactions.length,1,"sequential automining required");
    const tx=b.transactions[0]; assert.ok(typeof tx!=="string");
    return [receiptRow(await client.waitForTransactionReceipt({hash:tx.hash}),tx.input,n,b.timestamp)];
  }); }
  async function commonCode(name:string,c:Contract) {
    const h=keccak256(requireHex(await client.getCode({address:c.address})));
    const old=codeHashes.get(name); if(old) assert.equal(h,old,`matched workload ${name}`); else codeHashes.set(name,h);
    return h;
  }
  async function routing(profile:Profile, count:number, caps:number, module:Contract) {
    const ds=Array.from({length:count},(_,i)=>domain(`g9.domain.${i}`));
    const cs=Array.from({length:caps},(_,i)=>capability(`g9.cap.${i}`));
    const actor=(i:number)=>i%2===0?localA:localB;
    const g=global.account.address;
    let entry:Contract, registry:Contract;
    const ras:Contract[]=[], policies:Contract[]=[];
    if(profile==="care-v2"||profile==="care-integrity") {entry=await viem.deployContract("RuntimeKernel",[g]);registry=entry;
      for(let i=0;i<count;i++)ras.push(await viem.deployContract("ResolutionAuthority",[ds[i],actor(i).account.address]));
    } else if(profile==="domain-keyed") {entry=await viem.deployContract("DomainKeyedRegistry",[g]);registry=entry;}
    else {registry=await viem.deployContract("SharedDomainRegistry",[g]);entry=await viem.deployContract("HierarchicalRouter",[g,registry.address]);}
    const local=(i:number,name:string,args:readonly unknown[])=>send(ras[i]??registry,name,ras[i]?args:[ds[i],...args],actor(i));
    const localRead=(i:number,name:string,args:readonly unknown[])=>read(ras[i]??registry,name,ras[i]?args:[ds[i],...args]);
    for(let i=0;i<count;i++){
      let target=ras[i]?.address??actor(i).account.address;
      if(profile==="care-integrity") {const p=await viem.deployContract("IntegrityResolutionAuthority",[ras[i].address,reviewer.account.address]);policies.push(p);target=p.address;
        await send(p,"approve",[module.address,keccak256(requireHex(await client.getCode({address:module.address})))],reviewer);}
      await send(registry,"registerDomain",[ds[i],target],global);
      await local(i,"admitModule",[module.address]); await local(i,"bindBatch",[cs,cs.map(()=>module.address)]);
      assert.equal(await localRead(i,"bindingCount",[module.address]),BigInt(caps));
    }
    const invoke=(i:number,j:number,payload:Hex,observed=false)=>send(entry,observed?"executeObserved":"execute",[ds[i],cs[j],payload],user);
    const result=async(i:number,j:number,payload:Hex,abi:Abi,name:string)=>decodeFunctionResult({abi,functionName:name,data:requireHex(await read(entry,"execute",[ds[i],cs[j],payload]))});
    return {entry,ds,cs,local,localRead,policies,invoke,result};
  }
  for(const [d,c,b] of cells) for(let repeat=0;repeat<repeats;repeat++) {
    const variants:Profile[]=[...profiles]; if(d===4&&c===8&&b===1) variants.push("care-integrity");
    // Rotate order, but keep the fixed per-profile logical workload.
    for(const profile of [...variants.slice(repeat%variants.length),...variants.slice(0,repeat%variants.length)]) it(`${profile} D${d} C${c} B${b} rep${repeat}`,async()=>{
      const p=recorder();
      const {f,v1,h1}=await p.phase("setup",async()=>{const v1=await viem.deployContract("ComputeModuleV1");const h1=await commonCode("ComputeModuleV1",v1);return {v1,h1,f:await routing(profile,d,c,v1)};});
      const payload=encodeCall(v1.abi,"compute",[40n]);
      const target=d-1;
      assert.equal(await f.result(target,0,payload,v1.abi,"compute"),41n);
      await p.phase("execute-v1",()=>f.invoke(target,0,payload));
      const v2=await p.phase("deploy-v2",()=>viem.deployContract("ComputeModuleV2"));
      const h2=await commonCode("ComputeModuleV2",v2);
      await p.phase("admit-v2",()=>f.local(target,"admitModule",[v2.address]));
      if(profile==="care-integrity")await p.phase("approve-v2",()=>send(f.policies[target],"approve",[v2.address,h2],reviewer));
      const caps=f.cs.slice(0,b);
      await p.phase("replace",()=>b===1?f.local(target,"bind",[caps[0],v2.address]):f.local(target,"bindBatch",[caps,caps.map(()=>v2.address)]));
      for(let i=0;i<d;i++) {
        assert.equal(await f.localRead(i,"bindingCount",[v1.address]),BigInt(i===target?c-b:c));
        assert.equal(await f.localRead(i,"bindingCount",[v2.address]),BigInt(i===target?b:0));
        for(let j=0;j<c;j++) assert.equal(addr(await f.localRead(i,"moduleOf",[f.cs[j]])),addr(i===target&&j<b?v2.address:v1.address));
      }
      assert.equal(await f.result(target,0,payload,v1.abi,"compute"),42n);
      await p.phase("execute-v2",()=>f.invoke(target,0,payload));
      await p.phase("rollback",()=>b===1?f.local(target,"bind",[caps[0],v1.address]):f.local(target,"bindBatch",[caps,caps.map(()=>v1.address)]));
      assert.equal(await f.result(target,0,payload,v1.abi,"compute"),41n);
      await p.phase("revoke-v2",()=>f.local(target,"revokeModule",[v2.address]));
      if(profile==="care-integrity") await p.phase("revoke-approval",()=>send(f.policies[target],"revoke",[v2.address],reviewer));
      rows.push({family:"routing",profile,cell:`D${d}-C${c}-B${b}`,repeat,phases:p.phases,facts:{domains:d,capabilitiesPerDomain:c,batch:b,workloadHashes:[h1,h2],checksPassed:true}});
    });
  }
  for(let repeat=0;repeat<repeats;repeat++)for(const profile of [...profiles.slice(repeat),...profiles.slice(0,repeat)])it(`${profile} workload ladder rep${repeat}`,async()=>{
    const p=recorder();
    const {f,w,readService,counter,hub,h}=await p.phase("setup",async()=>{
      const w=await viem.deployContract("BenchmarkWorkload");const h=await commonCode("BenchmarkWorkload",w);
      const f=await routing(profile,1,4,w);
      const readService=await viem.deployContract("MockReadService",[3n]);const counter=await viem.deployContract("MockCounterService");
      const hub=await viem.deployContract("ObservationHub",[global.account.address]);await send(hub,"setEmitter",[f.entry.address,true],global);await send(f.entry,"setObservationHub",[hub.address],global);
      return {f,w,readService,counter,hub,h};
    });
    async function run(label:string,j:number,name:string,args:readonly unknown[],expected:bigint,observed=false) {
      const input=encodeCall(w.abi,name,args); assert.equal(await f.result(0,j,input,w.abi,name),expected);
      const receipt=await p.phase(label,()=>f.invoke(0,j,input,observed));
      const hubLogs=receipt.logs.filter(l=>addr(l.address)===addr(hub.address));
      if(label==="w0-observed")assert.equal(hubLogs.length,1);
      else assert.equal(hubLogs.length,0);
      if(label==="w0-observation-failure")assert.ok(receipt.logs.some(l=>addr(l.address)===addr(f.entry.address)&&l.topics[0]===keccak256(stringToHex("ObservationFailure(bytes32,bytes32,address)"))));
    }
    await run("w0",0,"w0Compute",[40n],41n);
    await run("w0-observed",0,"w0Compute",[40n],41n,true);
    await run("w1-zero-to-nonzero",1,"w1StateWrite",[10n],10n);
    assert.equal(await f.result(0,1,encodeCall(w.abi,"operationalValue",[]),w.abi,"operationalValue"),10n);
    await run("w1-nonzero-to-nonzero",1,"w1StateWrite",[20n],20n);
    assert.equal(await f.result(0,1,encodeCall(w.abi,"operationalValue",[]),w.abi,"operationalValue"),20n);
    await run("w2",2,"w2ExternalRead",[readService.address,40n],120n);
    await run("w3-first-counter-write",3,"w3StateAndExternalCall",[counter.address,30n],30n);
    await run("w3-next-counter-write",3,"w3StateAndExternalCall",[counter.address,30n],60n);
    assert.equal(await read(counter,"total",[]),60n);
    assert.equal(await f.result(0,3,encodeCall(w.abi,"operationalValue",[]),w.abi,"operationalValue"),60n);
    await p.phase("configure-observation-failure",()=>send(hub,"setForceFailure",[true],global));
    await run("w0-observation-failure",0,"w0Compute",[40n],41n,true);
    rows.push({family:"ladder",profile,cell:"W0-W3",repeat,phases:p.phases,facts:{workloadHash:h,checksPassed:true}});
  });
  // Separate bounded G8 migration fixture: never charge these costs to a
  // matched routing profile or pretend the applications have the same schema.
  for(const [role,count,batch] of [[0,1,1],[0,16,16],[0,64,16],[0,128,16],[0,128,64],[1,2,2],[1,8,8],[1,16,8]] as const)for(let repeat=0;repeat<repeats;repeat++)it(`migration role=${role} records=${count} batch=${batch} rep${repeat}`,async()=>{
    const p=recorder(),d=domain("g9.migration"),c=capability("g9.credit");
    const {k,ss,sa,m}=await p.phase("setup",async()=>{
      const k=await viem.deployContract("G8MigrationKernel",[global.account.address]);
      const ss=await viem.deployContract("G8DatasetV1",[k.address,0]),sa=await viem.deployContract("G8DatasetV1",[k.address,1]);
      const ra=await viem.deployContract("ResolutionAuthority",[d,localA.account.address]);const m=await viem.deployContract("G8Workflow");
      const oh=await viem.deployContract("ObservationHub",[global.account.address]);
      await send(k,"initialize",[ss.address,sa.address],global);await send(k,"registerDomain",[d,ra.address],global);
      await send(ra,"admitModule",[m.address],localA);await send(ra,"bind",[c,m.address],localA);
      await send(oh,"setEmitter",[k.address,true],global);await send(k,"setObservationHub",[oh.address],global);
      assert.ok(role===0||wallets.length>=count);
      for(let i=0;i<count;i++)await send(k,"executeObserved",[d,c,encodeCall(m.abi,"applyCredit",[capability(`g9.migration.nonce.${i}`),10n])],role===0?user:wallets[i]);
      return {k,ss,sa,m};
    });
    const old=role===0?ss:sa,other=role===0?sa:ss;
    async function snapshot(t:Contract) {const n=await read(t,"count",[]);assert.ok(typeof n==="bigint");const records:{key:Hex;value:bigint}[]=[];
      for(let i=0n;i<n;i++){const key=requireHex(await read(t,"keyAt",[i]));const value=await read(t,"read",[key]);assert.ok(typeof value==="bigint");assert.equal(await read(t,"exists",[key]),true);records.push({key,value});}return records;}
    const before=await snapshot(old),otherBefore=await snapshot(other);assert.equal(before.length,count);
    const target=await p.phase("deploy-destination",()=>viem.deployContract("G8DatasetV2",[k.address,role,old.address]));
    await p.phase("begin",()=>send(k,"begin",[role,target.address],global));
    for(let i=0;i<Math.ceil(count/batch);i++)await p.phase(`copy-${i}`,async()=>{await send(k,"copy",[BigInt(batch)],global,migrationCopyGasLimit);assert.equal(await read(target,"cursor",[]),BigInt(Math.min((i+1)*batch,count)));});
    assert.deepEqual(await snapshot(target),before);await p.phase("commit",()=>send(k,"finish",[true],global));
    assert.equal(addr(await read(k,"owners",[BigInt(role)])),addr(target.address));assert.equal(await read(old,"frozen",[]),true);assert.deepEqual(await snapshot(old),before);assert.deepEqual(await snapshot(other),otherBefore);
    const fresh=capability("g9.migration.fresh");await p.phase("post-migration-credit",()=>send(k,"executeObserved",[d,c,encodeCall(m.abi,"applyCredit",[fresh,10n])],user));
    assert.equal(await read(role===0?target:ss,"exists",[fresh]),true);
    rows.push({family:"migration",profile:"care-v2-fixture",cell:`${role===0?"SS":"SA"}-N${count}-B${batch}`,repeat,phases:p.phases,facts:{role,records:count,batch,copyGasLimit:migrationCopyGasLimit.toString(),checksPassed:true}});
  });
  after(async()=>{assert.equal(rows.length,117,"all predeclared fixtures must complete");await writeG9("core",rows);});
});
