import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { network } from "hardhat";
import { decodeFunctionResult, decodeAbiParameters, encodeAbiParameters, keccak256, stringToHex, type Abi, type Address, type Hex } from "viem";
import { capability, domain, encodeCall, normalizeAddress as addr, requireHex } from "./helpers.js";
import { changeCosts, delta, writeEvidence, type Snapshot } from "./architectureEvidence.js";

const profiles=["separated","ss-inline","sa-inline","oh-inline"] as const;
const domains=[domain("g7.concern.a"),domain("g7.concern.b")];
const cap=capability("g7.concern.process"), key=keccak256(stringToHex("g7.shared-key"));
const event=keccak256(stringToHex("ArchitecturalObservation(bytes32,bytes32,address,bytes32,address)"));
const rows:Record<string,unknown>[]=[];
type Contract={address:Address;abi:Abi};
describe("G7b: matched physical concern placement controls",async()=>{
  const {viem}=await network.create();const client=await viem.getPublicClient();
  const [global,a,b,stateAdmin,serviceAdmin,ohAdmin,user,outsider]=await viem.getWalletClients();type Actor=typeof global;
  async function send(t:Contract,n:string,args:unknown[],actor:Actor){const hash=await actor.sendTransaction({account:actor.account,chain:actor.chain,to:t.address,data:encodeCall(t.abi,n,args)});const r=await client.waitForTransactionReceipt({hash});assert.equal(r.status,"success");return r;}
  async function read(t:Contract,n:string,args:unknown[]){const r=await client.call({to:t.address,data:encodeCall(t.abi,n,args),account:user.account.address});return decodeFunctionResult({abi:t.abi,functionName:n,data:requireHex(r.data)});}
  async function reject(t:Contract,n:string,args:unknown[],actor:Actor,pattern:RegExp,extra:Abi=[]){await assert.rejects(()=>client.simulateContract({address:t.address,abi:[...t.abi,...extra],functionName:n,args,account:actor.account.address}),pattern);}
  for(const profile of profiles)it(`${profile}: identical stateful workload and independent role policy`,async()=>{
    const g=global.account.address;
    const rk=profile==="ss-inline"?await viem.deployContract("G7StateKernel",[g,stateAdmin.account.address]):profile==="sa-inline"?await viem.deployContract("G7ServiceKernel",[g,serviceAdmin.account.address]):profile==="oh-inline"?await viem.deployContract("G7InlineObservationKernel",[g,ohAdmin.account.address]):await viem.deployContract("RuntimeKernel",[g]);
    const ss=profile==="ss-inline"?rk:await viem.deployContract("G7StateOwner",[stateAdmin.account.address,rk.address]);
    const sa=profile==="sa-inline"?rk:await viem.deployContract("G7ServiceOwner",[serviceAdmin.account.address,rk.address]);
    const oh=profile==="oh-inline"?rk:await viem.deployContract("ObservationHub",[ohAdmin.account.address]);
    const em=await viem.deployContract("G7ConcernWorkflow",[ss.address,sa.address]);const ras:Contract[]=[];
    for(const [i,actor] of [a,b].entries()) {const ra=await viem.deployContract("ResolutionAuthority",[domains[i],actor.account.address]);ras.push(ra);await send(rk,"registerDomain",[domains[i],ra.address],global);await send(ra,"admitModule",[em.address],actor);await send(ra,"bind",[cap,em.address],actor);}
    await send(oh,"setEmitter",[rk.address,true],ohAdmin);await send(rk,"setObservationHub",[oh.address],global);
    assert.equal(addr(await read(ss,"stateWriter",[])),addr(rk.address));assert.equal(addr(await read(sa,"serviceWriter",[])),addr(rk.address));
    assert.equal(addr(await read(em,"stateOwner",[])),addr(ss.address));assert.equal(addr(await read(em,"serviceOwner",[])),addr(sa.address));
    const snapshot=async():Promise<Snapshot>=>({limit:String(await read(ss,"limit",[])),consumed:String(await read(ss,"consumed",[key])),rate:String(await read(sa,"rate",[])),total:String(await read(sa,"serviceTotal",[])),hub:addr(await read(rk,"observationHub",[])),stateWriter:addr(await read(ss,"stateWriter",[])),serviceWriter:addr(await read(sa,"serviceWriter",[])),stateAdmin:addr(await read(ss,"stateAdmin",[])),serviceAdmin:addr(await read(sa,"serviceAdmin",[])),emitter:await read(oh,"allowedEmitters",[rk.address])===true,forceFailure:await read(oh,"forceFailure",[])===true,bindingA:addr(await read(ras[0],"moduleOf",[cap])),bindingB:addr(await read(ras[1],"moduleOf",[cap]))});
    const args=(i:number,amount:bigint)=>[domains[i],cap,encodeCall(em.abi,"process",[key,amount])];
    let destination:Contract=oh;
    async function run(i:number,amount:bigint,expected:bigint){
      const output=decodeFunctionResult({abi:em.abi,functionName:"process",data:requireHex(await read(rk,"executeObserved",args(i,amount)))});assert.equal(output,expected);
      const r=await send(rk,"executeObserved",args(i,amount),user);const logs=r.logs.filter(l=>addr(l.address)===addr(destination.address)&&l.topics[0]===event);assert.equal(logs.length,1);assert.equal(logs[0].topics[1],domains[i]);assert.equal(logs[0].topics[2],cap);
      const [resultHash,emitter]=decodeAbiParameters([{type:"bytes32"},{type:"address"}],logs[0].data);assert.equal(resultHash,keccak256(encodeAbiParameters([{type:"uint256"}],[expected])));assert.equal(addr(emitter),addr(rk.address));return r;
    }
    await reject(ss,"setLimit",[200n],global,/StateUnauthorized/);await reject(sa,"setRate",[3n],global,/ServiceUnauthorized/);await reject(ss,"consume",[key,1n],outsider,/StateUnauthorized/);await reject(sa,"applyService",[1n],outsider,/ServiceUnauthorized/);await reject(oh,"record",[domains[0],cap,user.account.address,key],outsider,/UnauthorizedEmitter/);
    await run(0,20n,40n);await run(1,30n,60n);assert.equal(await read(ss,"consumed",[key]),50n);assert.equal(await read(sa,"serviceTotal",[]),100n);
    const beforeReject=await snapshot();await reject(rk,"executeObserved",args(1,60n),user,/limit/,ss.abi);assert.deepEqual(await snapshot(),beforeReject);
    const beforeSS=await snapshot(),sr=await send(ss,"setLimit",[200n],stateAdmin),ssChange=delta(beforeSS,await snapshot(),{limit:"200"});
    const beforeSA=await snapshot(),ar=await send(sa,"setRate",[3n],serviceAdmin),saChange=delta(beforeSA,await snapshot(),{rate:"3"});
    await run(0,60n,180n);assert.equal(await read(ss,"consumed",[key]),110n);assert.equal(await read(sa,"serviceTotal",[]),280n);
    const next=await viem.deployContract("ObservationHub",[ohAdmin.account.address]);const block=await client.getBlock({includeTransactions:true});assert.equal(block.transactions.length,1);const tx=block.transactions[0];const deploy=await client.waitForTransactionReceipt({hash:typeof tx==="string"?tx:tx.hash});assert.equal(addr(deploy.contractAddress),addr(next.address));
    const beforeOH=await snapshot();const grant=await send(next,"setEmitter",[rk.address,true],ohAdmin);const switchTx=await send(rk,"setObservationHub",[next.address],global);const ohChange=delta(beforeOH,await snapshot(),{hub:addr(next.address)});assert.equal(await read(next,"allowedEmitters",[rk.address]),true);destination=next;
    const observed=await run(1,10n,30n);assert.ok(observed.logs.every(l=>addr(l.address)!==addr(oh.address)||l.topics[0]!==event));
    assert.equal(await read(ss,"consumed",[key]),120n);assert.equal(await read(sa,"serviceTotal",[]),310n);
    const roleOwners={RK:addr(rk.address),RA_A:addr(ras[0].address),RA_B:addr(ras[1].address),EM:addr(em.address),SS:addr(ss.address),SA:addr(sa.address),OH:addr(oh.address)};
    const logicalEdges=[["RK","RA_A","resolution"],["RK","RA_B","resolution"],["RA_A","EM","binding"],["RA_B","EM","binding"],["RK","EM","delegate-execution"],["EM","SS","state-api"],["EM","SA","service-api"],["RK","OH","observation"]] as const;
    const physicalEdges=logicalEdges.map(([from,to,type])=>({from:roleOwners[from],to:roleOwners[to],type}));
    // Logical EM calls to SS/SA execute in RK context. Report both the declared
    // role graph and effective EVM caller graph, not a purported trace count.
    const runtimeCallEdges=physicalEdges.map((edge,i)=>i===5||i===6?{...edge,from:roleOwners.RK}:edge);
    rows.push({profile,roleOwners,distinctOwners:new Set(Object.values(roleOwners)).size,logicalEdges,physicalEdges,runtimeCallEdges,selfCalls:runtimeCallEdges.filter(e=>e.from===e.to),ssChange,saChange,ohChange,cost:{ss:changeCosts([sr]),sa:changeCosts([ar]),oh:changeCosts([deploy,grant,switchTx])},newEmitterGrant:true,preexistingWriterLinksChanged:0,oldOHCodeRemainsAtEntry:profile==="oh-inline",facts:{consumed:"120",total:"310",limit:"200",rate:"3"}});
  });
  after(async()=>{if(rows.length===profiles.length){for(const row of rows)assert.deepEqual(row.facts,rows[0].facts);await writeEvidence("concern-placement",rows);}});
});
