import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { network } from "hardhat";
import { changeCosts, delta, writeEvidence, type Snapshot } from "./architectureEvidence.js";
import { writeSecurityEvidence } from "./securityEvidence.js";
import { phaseRecorder, receiptRow, writeG9, type G9Row } from "./lifecycleEvidence.js";
import { decodeFunctionResult, decodeAbiParameters, encodeAbiParameters, keccak256, stringToHex, padHex, type Abi, type Address, type Hash, type Hex } from "viem";
import { capability, domain, encodeCall, normalizeAddress as addr, requireHex } from "./helpers.js";

// Deploy the published 0.5.16 artifacts, not reimplemented AMM contracts.
const require = createRequire(import.meta.url);
const upstream = "@uniswap/v2-core";
const profiles = ["domain-keyed", "hierarchical-shared", "care-v2"] as const;
type Profile = typeof profiles[number];
type Contract = { address: Address; abi: Abi };
type Call = { target: Contract; name: string; args: readonly unknown[] };
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const upstreamHashes: Record<string, string> = {};
function packageFile(path: string) {
  const data = readFileSync(require.resolve(`${upstream}/${path}`));
  upstreamHashes[path] = sha(data); return data;
}
function bytecode(value: unknown): Hex {
  assert.equal(typeof value, "string");
  assert.ok(typeof value === "string" && value.length > 0);
  return requireHex(value.startsWith("0x") ? value : `0x${value}`);
}
function artifact(name: string) {
  const obj = JSON.parse(packageFile(`build/${name}.json`).toString("utf8"));
  assert.ok(Array.isArray(obj.abi));
  return { abi: obj.abi as Abi, creation: bytecode(obj.evm.bytecode.object), runtime: bytecode(obj.evm.deployedBytecode.object),
    compiler: JSON.parse(obj.metadata).compiler.version as string };
}
const packageMeta = JSON.parse(packageFile("package.json").toString("utf8"));
assert.equal(packageMeta.version, "1.0.1");
for (const path of ["contracts/UniswapV2Factory.sol", "contracts/UniswapV2Pair.sol", "contracts/UniswapV2ERC20.sol"]) packageFile(path);
const factoryArtifact = artifact("UniswapV2Factory");
const pairArtifact = artifact("UniswapV2Pair");
assert.ok(factoryArtifact.compiler.startsWith("0.5.16"));
assert.ok(pairArtifact.compiler.startsWith("0.5.16"));
function address(value: unknown): Address { return `0x${addr(value).slice(2)}`; }
function integer(value: unknown): bigint { assert.equal(typeof value, "bigint"); assert.ok(typeof value === "bigint"); return value; }
function tuple(value: unknown, length: number): unknown[] { assert.ok(Array.isArray(value) && value.length === length); return value; }
const ds = { pools: domain("uniswap.pools"), liquidity: domain("uniswap.liquidity"), swap: domain("uniswap.swap") };
const cs = { register: capability("uniswap.register"), add: capability("uniswap.add"), remove: capability("uniswap.remove"), swap: capability("uniswap.swap") };
const scenarios = ["U01-pool-and-liquidity", "U02-swap-upgrade", "U03-rollback", "U04-observation-and-direct-core"];
const architectureRows: Record<string, unknown>[] = [];
const rollbackRows: Record<string, unknown>[] = [];
const completed: { profile: Profile; scenario: string; facts: Record<string, unknown> }[] = [];
const receipts: { profile: Profile; operation: string; txHash: Hash; gasUsed: string }[] = [];
const digest = (s: string) => keccak256(stringToHex(s));
// Independent integer oracle for the fee-adjusted exact-input operation.
const quote = (input: bigint, rin: bigint, rout: bigint) => (997n * input * rout) / (1000n * rin + 997n * input);

describe("G6b: Uniswap v2 upstream-core six-role regressions", async () => {
  const { viem, provider } = await network.create();
  const client = await viem.getPublicClient();
  const [global, poolAdmin, liquidityAdmin, swapAdmin, lp, trader, outsider, ohAdmin] = await viem.getWalletClients();
  type Actor = typeof global;
  type Receipt = Awaited<ReturnType<typeof client.waitForTransactionReceipt>>;
  const call = (target: Contract, name: string, ...args: unknown[]): Call => ({target, name, args});
  async function deploymentReceipt(contract: Contract) {
    const block = await client.getBlock({ includeTransactions: true });
    assert.equal(block.transactions.length, 1, "requires sequential automining");
    const tx = block.transactions[0];
    const receipt = await client.waitForTransactionReceipt({ hash: typeof tx === "string" ? tx : tx.hash });
    assert.equal(addr(receipt.contractAddress), addr(contract.address));
    return receipt;
  }
  async function send(c: Call, actor: Actor): Promise<Receipt> {
    const hash = await actor.sendTransaction({ account: actor.account, chain: actor.chain, to: c.target.address, data: encodeCall(c.target.abi,c.name,c.args) });
    const r = await client.waitForTransactionReceipt({ hash }); assert.equal(r.status, "success"); return r;
  }
  async function read(c: Call, actor: Actor = lp) {
    const r = await client.call({ account: actor.account.address, to: c.target.address, data: encodeCall(c.target.abi,c.name,c.args) });
    return decodeFunctionResult({abi:c.target.abi,functionName:c.name,data:requireHex(r.data)});
  }
  async function reject(c: Call, actor: Actor, pattern: RegExp, extra: Abi = []) {
    await assert.rejects(() => client.simulateContract({ address:c.target.address, abi:[...c.target.abi,...extra], functionName:c.name,args:c.args,account:actor.account.address }),pattern);
  }
  function record(profile: Profile, operation: string, r: Receipt) { receipts.push({profile,operation,txHash:r.transactionHash,gasUsed:r.gasUsed.toString()}); }
  function observed(r: Receipt, hub: Contract, d: Hex, cap: Hex, actor: Address, result: Hex, entry: Address) {
    const logs = r.logs.filter(l => addr(l.address) === addr(hub.address) && l.topics[0] === digest("ArchitecturalObservation(bytes32,bytes32,address,bytes32,address)"));
    assert.equal(logs.length,1);
    assert.equal(logs[0].topics[1],d); assert.equal(logs[0].topics[2],cap);
    assert.equal(logs[0].topics[3]?.toLowerCase(),padHex(actor,{size:32}).toLowerCase());
    const [hash, emitter] = decodeAbiParameters([{type:"bytes32"},{type:"address"}],logs[0].data);
    assert.equal(hash,keccak256(result)); assert.equal(addr(emitter),addr(entry));
  }
  const balance = async (token: Contract, who: Address) => integer(await read(call(token,"balanceOf",who)));
  const allowance = async (token: Contract, owner: Address, spender: Address) => integer(await read(call(token,"allowance",owner,spender)));
  async function reserves(pair: Contract): Promise<[bigint,bigint]> {
    const r = tuple(await read(call(pair,"getReserves")),3); return [integer(r[0]),integer(r[1])];
  }
  async function verifyCode(c: Contract, expected: Hex) { assert.equal(keccak256(requireHex(await client.getCode({address:c.address}))),keccak256(expected)); }
  async function fixture(profile: Profile) {
    const admin = global.account.address;
    const factoryHash = await global.deployContract({ account:global.account,chain:global.chain,abi:factoryArtifact.abi,bytecode:factoryArtifact.creation,args:[admin] });
    const deployment = await client.waitForTransactionReceipt({hash:factoryHash});
    assert.equal(deployment.status,"success"); assert.ok(deployment.contractAddress);
    const factory: Contract = {address:deployment.contractAddress,abi:factoryArtifact.abi};
    await verifyCode(factory,factoryArtifact.runtime);
    assert.equal(addr(await read(call(factory,"feeTo"))),addr("0x0000000000000000000000000000000000000000"));
    let entry: Contract, registry: Contract;
    const ras = new Map<Hex,Contract>();
    if(profile === "care-v2") { entry=await viem.deployContract("RuntimeKernel",[admin]);registry=entry;
      for(const [d,a] of [[ds.pools,poolAdmin],[ds.liquidity,liquidityAdmin],[ds.swap,swapAdmin]] as const) ras.set(d,await viem.deployContract("ResolutionAuthority",[d,a.account.address]));
    } else if(profile === "domain-keyed") {entry=await viem.deployContract("DomainKeyedRegistry",[admin]);registry=entry;}
    else {registry=await viem.deployContract("SharedDomainRegistry",[admin]);entry=await viem.deployContract("HierarchicalRouter",[admin,registry.address]);}
    const state=await viem.deployContract("UniswapStudyState",[entry.address,factory.address]);
    const hub=await viem.deployContract("ObservationHub",[ohAdmin.account.address]);
    const pools=await viem.deployContract("UniswapPoolModule",[state.address]);
    const liquidity=await viem.deployContract("UniswapLiquidityModule",[state.address]);
    const swaps=await viem.deployContract("UniswapSwapModule",[state.address]);
    const local=(d:Hex,name:string,...args:unknown[])=>{const ra=ras.get(d); return ra ? call(ra,name,...args):call(registry,name,d,...args);};
    for(const [d,a,m,caps] of [[ds.pools,poolAdmin,pools,[cs.register]],[ds.liquidity,liquidityAdmin,liquidity,[cs.add,cs.remove]],[ds.swap,swapAdmin,swaps,[cs.swap]]] as const){
      await send(call(registry,"registerDomain",d,ras.get(d)?.address??a.account.address),global);
      await send(local(d,"admitModule",m.address),a); await send(local(d,"bindBatch",caps,caps.map(()=>m.address)),a);
    }
    await send(call(hub,"setEmitter",entry.address,true),ohAdmin); await send(call(entry,"setObservationHub",hub.address),global);
    const a=await viem.deployContract("UniswapStudyToken"),b=await viem.deployContract("UniswapStudyToken");
    const token0=BigInt(a.address)<BigInt(b.address)?a:b,token1=token0===a?b:a;
    const deadline=(await client.getBlock()).timestamp+3600n;
    const route=(d:Hex,cap:Hex,m:Contract,name:string,...args:unknown[])=>call(entry,"executeObserved",d,cap,encodeCall(m.abi,name,args));
    const register=route(ds.pools,cs.register,pools,"registerPool",token0.address,token1.address,deadline);
    async function create(adopt=false) {
      if(adopt) await send(call(factory,"createPair",token0.address,token1.address),outsider);
      const tx=await send(register,lp);
      const pair: Contract={address:address(await read(call(factory,"getPair",token0.address,token1.address))),abi:pairArtifact.abi};
      await verifyCode(pair,pairArtifact.runtime);
      assert.equal(addr(await read(call(state,"poolOf",token1.address,token0.address))),addr(pair.address));
      assert.equal(await read(call(state,"registered",pair.address)),true);
      observed(tx,hub,ds.pools,cs.register,lp.account.address,encodeAbiParameters([{type:"address"}],[pair.address]),entry.address);
      return pair;
    }
    async function fund(who:Actor, amount=3_000_000n){for(const token of [token0,token1]){await send(call(token,"mint",who.account.address,amount),global);await send(call(token,"approve",entry.address,amount),who);}}
    const add=(x=1_000_000n,y=1_000_000n,min=0n)=>route(ds.liquidity,cs.add,liquidity,"addLiquidity",token0.address,token1.address,x,y,min,deadline);
    const remove=(shares:bigint,min0=0n,min1=0n)=>route(ds.liquidity,cs.remove,liquidity,"removeLiquidity",token0.address,token1.address,shares,min0,min1,deadline);
    const swap=(input:bigint,min:bigint,reverse=false,m:Contract=swaps)=>route(ds.swap,cs.swap,m,"swapExactInput",reverse?token1.address:token0.address,reverse?token0.address:token1.address,input,min,deadline);
    async function seeded(){const pair=await create();await fund(lp);await send(add(),lp);await fund(trader);return pair;}
    return {entry,registry,ras,state,hub,factory,pools,liquidity,swaps,token0,token1,deadline,local,route,register,create,fund,add,remove,swap,seeded};
  }
  for(const profile of profiles){
    it(`${profile}: U01 upstream pool registration, mint and burn`,async()=>{
      const f=await fixture(profile);const p=await f.create(true); // adoption of a permissionlessly created upstream pair
      assert.equal(await read(call(f.state,"poolCount")),1n);
      await reject(call(f.state,"register",f.token0.address,f.token1.address,p.address),global,/UnauthorizedWriter/);
      await reject(f.register,lp,/InvalidPair/,f.state.abi);
      await reject(call(f.pools,"registerPool",f.token0.address,f.token1.address,f.deadline),lp,/WrongEntry/);
      await f.fund(lp);const minted=await send(f.add(1_000_000n,1_000_000n,999_000n),lp); record(profile,"add-liquidity",minted);
      observed(minted,f.hub,ds.liquidity,cs.add,lp.account.address,encodeAbiParameters([{type:"uint256"}],[999_000n]),f.entry.address);
      assert.deepEqual(await reserves(p),[1_000_000n,1_000_000n]);
      assert.equal(await balance(p,lp.account.address),999_000n);assert.equal(await read(call(p,"totalSupply")),1_000_000n);
      await send(call(p,"approve",f.entry.address,100_000n),lp);
      const burned=await send(f.remove(100_000n,100_000n,100_000n),lp);record(profile,"remove-liquidity",burned);
      observed(burned,f.hub,ds.liquidity,cs.remove,lp.account.address,encodeAbiParameters([{type:"uint256"},{type:"uint256"}],[100_000n,100_000n]),f.entry.address);
      assert.deepEqual(await reserves(p),[900_000n,900_000n]);assert.equal(await balance(p,lp.account.address),899_000n);
      assert.equal(await read(call(p,"totalSupply")),900_000n);
      completed.push({profile,scenario:scenarios[0],facts:{adopted:true,registryCount:1,minted:"999000",burned:"100000",reserves:["900000","900000"],lpBalance:"899000"}});
    });
    it(`${profile}: U02 fee-adjusted swaps, stable approval and compatible module upgrade`,async()=>{
      const f=await fixture(profile);const p=await f.seeded();
      const run=async(reverse:boolean,module:Contract)=>{
        const [r0,r1]=await reserves(p),rin=reverse?r1:r0,rout=reverse?r0:r1,expected=quote(10_000n,rin,rout);
        const input=reverse?f.token1:f.token0,output=reverse?f.token0:f.token1;
        const beforeIn=await balance(input,trader.account.address),beforeOut=await balance(output,trader.account.address);
        await reject(f.swap(10_000n,expected+1n,reverse,module),trader,/Slippage/,module.abi);
        const tx=await send(f.swap(10_000n,expected,reverse,module),trader);record(profile,reverse?"swap-v2":"swap-v1",tx);
        assert.equal(await balance(input,trader.account.address),beforeIn-10_000n);assert.equal(await balance(output,trader.account.address),beforeOut+expected);
        const after=await reserves(p); assert.deepEqual(after,reverse?[r0-expected,r1+10_000n]:[r0+10_000n,r1-expected]);
        assert.ok(after[0]*after[1]>=r0*r1); assert.ok((rin*1000n+997n*10_000n)*(rout-expected)>=rin*rout*1000n);
        observed(tx,f.hub,ds.swap,cs.swap,trader.account.address,encodeAbiParameters([{type:"uint256"}],[expected]),f.entry.address);
        assert.ok(tx.logs.some(l=>addr(l.address)===addr(p.address)&&l.topics[0]===digest("Swap(address,uint256,uint256,uint256,uint256,address)")));
        return expected;
      };
      const out1=await run(false,f.swaps);
      const v2=await viem.deployContract("UniswapSwapModuleV2",[f.state.address]);
      const v2Deployment=await deploymentReceipt(v2);
      // Same input and unchanged reserves: compare simulated old/new execution before further trades.
      const probe=f.swap(10_000n,0n,false,f.swaps);
      const expectedProbe=requireHex(await read(probe,trader));
      const before={r:await reserves(p),lp:await balance(p,lp.account.address),a0:await allowance(f.token0,trader.account.address,f.entry.address),a1:await allowance(f.token1,trader.account.address,f.entry.address),count:await read(call(f.state,"poolCount"))};
      const config=async():Promise<Snapshot>=>({binding:addr(await read(f.local(ds.swap,"moduleOf",cs.swap))),oldCount:String(await read(f.local(ds.swap,"bindingCount",f.swaps.address))),newCount:String(await read(f.local(ds.swap,"bindingCount",v2.address))),
        oldAdmission:await read(f.local(ds.swap,"isAdmitted",f.swaps.address))===true,newAdmission:await read(f.local(ds.swap,"isAdmitted",v2.address))===true,
        add:addr(await read(f.local(ds.liquidity,"moduleOf",cs.add))),remove:addr(await read(f.local(ds.liquidity,"moduleOf",cs.remove))),pool:addr(await read(f.local(ds.pools,"moduleOf",cs.register))),hub:addr(await read(call(f.entry,"observationHub")))});
      const configBefore=await config();
      await reject(f.local(ds.swap,"admitModule",v2.address),poolAdmin,/Unauthorized/);
      const admission=await send(f.local(ds.swap,"admitModule",v2.address),swapAdmin);record(profile,"swap-admission",admission);
      const binding=await send(f.local(ds.swap,"bind",cs.swap,v2.address),swapAdmin);record(profile,"swap-replacement",binding);
      const configDelta=delta(configBefore,await config(),{binding:addr(v2.address),oldCount:"0",newCount:"1",newAdmission:true});
      assert.deepEqual({r:await reserves(p),lp:await balance(p,lp.account.address),a0:await allowance(f.token0,trader.account.address,f.entry.address),a1:await allowance(f.token1,trader.account.address,f.entry.address),count:await read(call(f.state,"poolCount"))},before);
      assert.equal(requireHex(await read(f.swap(10_000n,0n,false,v2),trader)),expectedProbe);
      architectureRows.push({profile,scenario:"S04-uniswap-em",delta:configDelta,cost:changeCosts([v2Deployment,admission,binding]),preservedPostconditions:Object.keys(before).length,preexistingPermissionChanges:0});
      assert.equal(addr(await read(f.local(ds.liquidity,"moduleOf",cs.add))),addr(f.liquidity.address));
      assert.equal(addr(await read(f.local(ds.pools,"moduleOf",cs.register))),addr(f.pools.address));
      const out2=await run(true,v2);await verifyCode(p,pairArtifact.runtime);
      completed.push({profile,scenario:scenarios[1],facts:{out1:out1.toString(),out2:out2.toString(),reserves:(await reserves(p)).map(String),upgradePreservedState:true,sameStateSameInputExecution:true,unrelatedBindingsPreserved:true}});
    });
    it(`${profile}: U03 mined second-token failure and late slippage roll back`,async()=>{
      const f=await fixture(profile);const p=await f.create();const h=await viem.deployContract("G4CallHarness");
      const attempt=async(c:Call)=>{const hash=await h.write.attempt([c.target.address,encodeCall(c.target.abi,c.name,c.args)],{account:outsider.account,gas:3_000_000n});const r=await client.waitForTransactionReceipt({hash});assert.equal(r.status,"success");return r;};
      for(const token of [f.token0,f.token1])await send(call(token,"mint",h.address,1_000_000n),global);
      await attempt(call(f.token0,"approve",f.entry.address,1_000_000n));assert.equal(await h.read.lastSucceeded(),true);
      const snapshot=async()=>({r:await reserves(p),supply:await read(call(p,"totalSupply")),lp:await balance(p,h.address),b0:await balance(f.token0,h.address),b1:await balance(f.token1,h.address),p0:await balance(f.token0,p.address),p1:await balance(f.token1,p.address),a0:await allowance(f.token0,h.address,f.entry.address),a1:await allowance(f.token1,h.address,f.entry.address),count:await read(call(f.state,"poolCount"))});
      const before=await snapshot(),failed=await attempt(f.add());assert.equal(await h.read.lastSucceeded(),false);
      assert.equal(requireHex(await h.read.lastResult()).slice(0,10),digest("ERC20InsufficientAllowance(address,uint256,uint256)").slice(0,10));
      assert.deepEqual(await snapshot(),before);
      const noLogs=(r:Receipt)=>assert.ok(r.logs.every(l=>![p.address,f.token0.address,f.token1.address,f.hub.address,f.state.address].map(addr).includes(addr(l.address))));noLogs(failed);
      await attempt(call(f.token1,"approve",f.entry.address,1_000_000n));assert.equal(await h.read.lastSucceeded(),true);
      const beforeLate=await snapshot(),late=await attempt(f.add(1_000_000n,1_000_000n,1_000_000n));assert.equal(await h.read.lastSucceeded(),false);
      assert.equal(requireHex(await h.read.lastResult()).slice(0,10),digest("Slippage()").slice(0,10)); assert.deepEqual(await snapshot(),beforeLate);noLogs(late);
      await attempt(f.add());assert.equal(await h.read.lastSucceeded(),true);assert.deepEqual(await reserves(p),[1_000_000n,1_000_000n]);assert.equal(await balance(p,h.address),999_000n);
      completed.push({profile,scenario:scenarios[2],facts:{secondTransferRollback:true,lateSlippageRollback:true,logsRollback:true,retrySucceeded:true}});
    });
    it(`${profile}: U04 independent OH and direct upstream swap boundary`,async()=>{
      const f=await fixture(profile);const p=await f.seeded();
      await reject(call(f.hub,"record",ds.swap,cs.swap,trader.account.address,digest("spoof")),outsider,/UnauthorizedEmitter/);
      const next=await viem.deployContract("ObservationHub",[ohAdmin.account.address]);const deployment=await deploymentReceipt(next);
      const grant=await send(call(next,"setEmitter",f.entry.address,true),ohAdmin);
      const config=async():Promise<Snapshot>=>({hub:addr(await read(call(f.entry,"observationHub"))),pool:addr(await read(f.local(ds.pools,"moduleOf",cs.register))),add:addr(await read(f.local(ds.liquidity,"moduleOf",cs.add))),remove:addr(await read(f.local(ds.liquidity,"moduleOf",cs.remove))),swap:addr(await read(f.local(ds.swap,"moduleOf",cs.swap))),poolCount:String(await read(call(f.state,"poolCount"))),pair:addr(await read(call(f.state,"poolOf",f.token0.address,f.token1.address)))});
      const before=await config();
      await reject(call(f.entry,"setObservationHub",next.address),swapAdmin,/Unauthorized/);
      const switched=await send(call(f.entry,"setObservationHub",next.address),global);
      assert.equal(await read(call(next,"allowedEmitters",f.entry.address)),true);
      architectureRows.push({profile,scenario:"S08-uniswap-oh",delta:delta(before,await config(),{hub:addr(next.address)}),cost:changeCosts([deployment,grant,switched]),preexistingPermissionChanges:0,newPermissionGrants:1});
      const first=quote(10_000n,1_000_000n,1_000_000n);const routed=await send(f.swap(10_000n,first),trader);
      observed(routed,next,ds.swap,cs.swap,trader.account.address,encodeAbiParameters([{type:"uint256"}],[first]),f.entry.address);
      assert.ok(routed.logs.every(l=>addr(l.address)!==addr(f.hub.address)));
      await send(call(next,"setForceFailure",true),ohAdmin);
      const [r0,r1]=await reserves(p),expected=quote(10_000n,r0,r1);const failedObs=await send(f.swap(10_000n,expected),trader);
      assert.deepEqual(await reserves(p),[r0+10_000n,r1-expected]);assert.ok(failedObs.logs.some(l=>addr(l.address)===addr(f.entry.address)&&l.topics[0]===digest("ObservationFailure(bytes32,bytes32,address)")));
      assert.ok(failedObs.logs.every(l=>addr(l.address)!==addr(next.address)));
      // Direct native core path remains public and emits native logs, not application OH logs.
      const [x,y]=await reserves(p),out=quote(10_000n,x,y);
      await reject(call(p,"swap",0n,out,trader.account.address,"0x"),trader,/INSUFFICIENT_INPUT_AMOUNT/);
      await send(call(f.token0,"transfer",p.address,10_000n),trader);
      const direct=await send(call(p,"swap",0n,out,trader.account.address,"0x"),trader);
      assert.deepEqual(await reserves(p),[x+10_000n,y-out]);
      assert.ok(direct.logs.some(l=>addr(l.address)===addr(p.address)&&l.topics[0]===digest("Swap(address,uint256,uint256,uint256,uint256,address)")));
      assert.ok(direct.logs.every(l=>![f.hub.address,next.address].map(addr).includes(addr(l.address))));
      assert.equal(await read(call(f.state,"poolCount")),1n);
      completed.push({profile,scenario:scenarios[3],facts:{replacement:true,ordinaryFailureNonFatal:true,directCoreNativeEventsOnly:true,directSwapOutput:out.toString(),reserves:(await reserves(p)).map(String)}});
    });
    it(`${profile}: G8 S11 compatible swap rollback preserves committed reserves and approvals`,async()=>{
      const f=await fixture(profile),p=await f.seeded();
      const v2=await viem.deployContract("UniswapSwapModuleV2",[f.state.address]);const deploy=await deploymentReceipt(v2);
      await reject(f.local(ds.swap,"bind",cs.swap,v2.address),swapAdmin,/ModuleNotAdmitted/);
      assert.equal(addr(await read(f.local(ds.swap,"moduleOf",cs.swap))),addr(f.swaps.address));
      const admit=await send(f.local(ds.swap,"admitModule",v2.address),swapAdmin);
      const upgrade=await send(f.local(ds.swap,"bind",cs.swap,v2.address),swapAdmin);
      const snapshot=async()=>({reserves:await reserves(p),lp:await balance(p,lp.account.address),supply:await read(call(p,"totalSupply")),
        t0:await balance(f.token0,trader.account.address),t1:await balance(f.token1,trader.account.address),a0:await allowance(f.token0,trader.account.address,f.entry.address),a1:await allowance(f.token1,trader.account.address,f.entry.address),
        poolCount:await read(call(f.state,"poolCount")),add:addr(await read(f.local(ds.liquidity,"moduleOf",cs.add))),hub:addr(await read(call(f.entry,"observationHub")))});
      const before=await snapshot(),firstOut=quote(10_000n,...before.reserves),first=await send(f.swap(10_000n,firstOut,false,v2),trader);
      const committed=await snapshot();assert.deepEqual(committed.reserves,[before.reserves[0]+10_000n,before.reserves[1]-firstOut]);assert.notDeepEqual(before,committed);
      await reject(f.local(ds.swap,"bind",cs.swap,f.swaps.address),liquidityAdmin,/Unauthorized/);
      const restore=await send(f.local(ds.swap,"bind",cs.swap,f.swaps.address),swapAdmin);
      const restored=await snapshot();assert.deepEqual(restored,committed);assert.equal(addr(await read(f.local(ds.swap,"moduleOf",cs.swap))),addr(f.swaps.address));
      const secondOut=quote(10_000n,...restored.reserves),second=await send(f.swap(10_000n,secondOut),trader);
      const final=await snapshot();assert.deepEqual(final.reserves,[restored.reserves[0]+10_000n,restored.reserves[1]-secondOut]);assert.ok(final.reserves[0]*final.reserves[1]>=restored.reserves[0]*restored.reserves[1]);
      assert.equal(final.lp,before.lp);assert.equal(final.supply,before.supply);assert.equal(final.a0,committed.a0-10_000n);assert.equal(final.a1,committed.a1);assert.equal(final.poolCount,before.poolCount);await verifyCode(p,pairArtifact.runtime);
      observed(second,f.hub,ds.swap,cs.swap,trader.account.address,encodeAbiParameters([{type:"uint256"}],[secondOut]),f.entry.address);
      rollbackRows.push({profile,scenario:"S11-uniswap",before,committed,afterRollback:restored,final,upgrade:changeCosts([deploy,admit,upgrade]),restore:changeCosts([restore]),businessTransactions:changeCosts([first,second]),upstreamCoreUnchanged:true});
    });
  }
  it("care-v2: G7 S05 policy replacement on a live upstream pool",async()=>{
    const f=await fixture("care-v2"),p=await f.seeded();
    const old=f.ras.get(ds.swap);assert.ok(old);
    const snapshot=async():Promise<Snapshot>=>({authority:addr(await read(call(f.entry,"authorityOf",ds.swap))),
      poolAuthority:addr(await read(call(f.entry,"authorityOf",ds.pools))),liquidityAuthority:addr(await read(call(f.entry,"authorityOf",ds.liquidity))),
      swapBinding:addr(await read(call(old,"moduleOf",cs.swap))),poolBinding:addr(await read(f.local(ds.pools,"moduleOf",cs.register))),addBinding:addr(await read(f.local(ds.liquidity,"moduleOf",cs.add))),removeBinding:addr(await read(f.local(ds.liquidity,"moduleOf",cs.remove))),
      pair:addr(await read(call(f.state,"poolOf",f.token0.address,f.token1.address))),poolCount:String(await read(call(f.state,"poolCount"))),
      reserve0:String((await reserves(p))[0]),reserve1:String((await reserves(p))[1]),lpShares:String(await balance(p,lp.account.address)),
      traderAllowance0:String(await allowance(f.token0,trader.account.address,f.entry.address)),traderAllowance1:String(await allowance(f.token1,trader.account.address,f.entry.address)),hub:addr(await read(call(f.entry,"observationHub")))});
    const before=await snapshot();const policy=await viem.deployContract("G7ResolutionPolicy",[old.address,swapAdmin.account.address]);const deploy=await deploymentReceipt(policy);
    await reject(call(policy,"setPaused",cs.swap,true),poolAdmin,/Unauthorized/);
    await reject(call(f.entry,"registerDomain",ds.swap,policy.address),swapAdmin,/Unauthorized/);
    const pause=await send(call(policy,"setPaused",cs.swap,true),swapAdmin);assert.equal(await read(call(policy,"paused",cs.swap)),true);
    const install=await send(call(f.entry,"registerDomain",ds.swap,policy.address),global);
    const configDelta=delta(before,await snapshot(),{authority:addr(policy.address)});
    await reject(f.swap(10_000n,0n),trader,/CapabilityPaused/,policy.abi);assert.deepEqual(await snapshot(),configDelta.after);
    // Unrelated liquidity remains executable through the live pool during the routed swap pause.
    const [x,y]=await reserves(p);assert.deepEqual([x,y],[1_000_000n,1_000_000n]);
    await send(f.add(100_000n,100_000n,100_000n),lp);assert.deepEqual(await reserves(p),[1_100_000n,1_100_000n]);
    const during=await snapshot();const restore=await send(call(f.entry,"registerDomain",ds.swap,old.address),global);
    const restoreDelta=delta(during,await snapshot(),{authority:addr(old.address)});
    assert.equal(await read(call(policy,"paused",cs.swap)),true); // inactive policy retains its own state
    const expected=quote(10_000n,1_100_000n,1_100_000n);await send(f.swap(10_000n,expected),trader);assert.deepEqual(await reserves(p),[1_110_000n,1_100_000n-expected]);await verifyCode(p,pairArtifact.runtime);
    architectureRows.push({profile:"care-v2",scenario:"S05-uniswap-native-policy",scope:"native-extension-not-matched",activation:configDelta,restore:restoreDelta,cost:changeCosts([deploy,pause,install,restore]),unrelatedLiquiditySucceeded:true,swapRestored:true,permissionChanges:0});
  });
  // G9 is opt-in: ordinary regression counts and historical reports remain intact.
  const g9Rows: G9Row[] = [];
  if (process.env.CARE_G9 === "1") {
    for (let repeat=0;repeat<3;repeat++) for(const profile of [...profiles.slice(repeat),...profiles.slice(0,repeat)]) it(`${profile}: G9 application lifecycle rep${repeat}`,async()=>{
      const p=phaseRecorder(()=>client.getBlockNumber({cacheTime:0}),async n=>{
        const block=await client.getBlock({blockNumber:n,includeTransactions:true});
        assert.equal(block.transactions.length,1,"sequential automining required");
        const tx=block.transactions[0];assert.ok(typeof tx!=="string");
        return [receiptRow(await client.waitForTransactionReceipt({hash:tx.hash}),tx.input,n,block.timestamp)];
      });
      const {f,pair}=await p.phase("setup",async()=>{const f=await fixture(profile);return {f,pair:await f.seeded()};});
      async function swap(label:string,module:Contract) {
        const before=await reserves(pair),out=quote(10000n,...before);
        const x=await balance(f.token0,trader.account.address),y=await balance(f.token1,trader.account.address);
        // Match the Pair's TWAP time transition across profiles and repetitions.
        const pairTime=async()=>{const t=tuple(await read(call(pair,"getReserves")),3)[2];assert.ok(typeof t==="number"||typeof t==="bigint");return BigInt(t);};
        const last=await pairTime();
        const next=last+300n;assert.ok(next>(await client.getBlock()).timestamp && next<f.deadline);
        await provider.request({method:"evm_setNextBlockTimestamp",params:[Number(next)]});
        const tx=await p.phase(label,()=>send(f.swap(10000n,out,false,module),trader));
        assert.equal(await pairTime(),next);
        assert.deepEqual(await reserves(pair),[before[0]+10000n,before[1]-out]);
        assert.equal(await balance(f.token0,trader.account.address),x-10000n);assert.equal(await balance(f.token1,trader.account.address),y+out);
        observed(tx,f.hub,ds.swap,cs.swap,trader.account.address,encodeAbiParameters([{type:"uint256"}],[out]),f.entry.address);
      }
      await swap("execute-v1",f.swaps);
      const v2=await p.phase("deploy-v2",()=>viem.deployContract("UniswapSwapModuleV2",[f.state.address]));
      await p.phase("admit-v2",()=>send(f.local(ds.swap,"admitModule",v2.address),swapAdmin));
      await p.phase("replace",()=>send(f.local(ds.swap,"bind",cs.swap,v2.address),swapAdmin));
      assert.equal(addr(await read(f.local(ds.swap,"moduleOf",cs.swap))),addr(v2.address));
      await swap("execute-v2",v2);
      const committed=await reserves(pair);
      await p.phase("rollback",()=>send(f.local(ds.swap,"bind",cs.swap,f.swaps.address),swapAdmin));assert.deepEqual(await reserves(pair),committed);
      assert.equal(addr(await read(f.local(ds.swap,"moduleOf",cs.swap))),addr(f.swaps.address));
      await p.phase("revoke-v2",()=>send(f.local(ds.swap,"revokeModule",v2.address),swapAdmin));
      await swap("execute-restored",f.swaps);await verifyCode(pair,pairArtifact.runtime);
      g9Rows.push({family:"uniswap",profile,cell:"exact-input-swap",repeat,phases:p.phases,facts:{checksPassed:true,finalReserves:await reserves(pair),upstreamHashes,upstreamPairRuntime:keccak256(pairArtifact.runtime),swapTimeStepSeconds:300}});
    });
    after(async()=>{assert.equal(g9Rows.length,9);await writeG9("uniswap",g9Rows);});
  }

  after(async()=>{
    if(rollbackRows.length===profiles.length)await writeSecurityEvidence("uniswap-rollback",rollbackRows);
    if(completed.length!==profiles.length*scenarios.length)return;
    for(const scenario of scenarios){const rows=completed.filter(r=>r.scenario===scenario);assert.equal(rows.length,3);assert.equal(new Set(rows.map(r=>r.profile)).size,3);assert.deepEqual(rows[1].facts,rows[0].facts);assert.deepEqual(rows[2].facts,rows[0].facts);}
    async function files(dir:string):Promise<string[]>{const children=await readdir(dir,{withFileTypes:true});return(await Promise.all(children.map(c=>c.isDirectory()?files(`${dir}/${c.name}`):[`${dir}/${c.name}`]))).flat();}
    const paths=[...await files("contracts/case-studies/uniswap"),...await files("contracts/care"),...await files("contracts/baselines"),"contracts/test/G4Probes.sol","test/UniswapCaseStudy.test.ts","test/helpers.ts","hardhat.config.ts","package.json","pnpm-lock.yaml"].sort();
    const sha256=Object.fromEntries(await Promise.all(paths.map(async p=>[p,sha(await readFile(p))])));
    const git=(args:string[])=>{try{return execFileSync("git",args,{encoding:"utf8"}).trim();}catch{return null;}};
    const root="results/revision-v2/case-studies";await mkdir(root,{recursive:true});const out=await mkdtemp(`${root}/uniswap-`);
    await writeFile(`${out}/regression.json`,JSON.stringify({status:"application-regression-not-final-benchmark",upstream:{package:upstream,version:packageMeta.version,license:packageMeta.license,compiler:factoryArtifact.compiler,sha256:upstreamHashes,factoryRuntimeHash:keccak256(factoryArtifact.runtime),pairRuntimeHash:keccak256(pairArtifact.runtime)},gitCommit:git(["rev-parse","HEAD"]),gitStatus:git(["status","--porcelain"]),node:process.version,completed,receipts,sha256},null,2)+"\n");
    assert.equal(architectureRows.length,7);
    await writeEvidence("uniswap-evolution",{rows:architectureRows,upstreamHashes});
    console.log(`[G6b] ${completed.length} matched application scenario checks; evidence: ${out}/regression.json`);
  });
});
