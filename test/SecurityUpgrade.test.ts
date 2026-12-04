import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { network } from "hardhat";
import { decodeFunctionResult, keccak256, type Abi, type Address, type Hex } from "viem";
import { capability, domain, encodeCall, normalizeAddress as addr, requireHex } from "./helpers.js";
import { changeCosts, type ChangeReceipt } from "./architectureEvidence.js";

import { writeSecurityEvidence } from "./securityEvidence.js";

type Contract = { address: Address; abi: Abi };
const rows: Record<string, unknown>[] = [];
const d = domain("g8.workflow"), c = capability("g8.main");
const zero = "0x0000000000000000000000000000000000000000";

describe("G8: integrity policy and recoverable evolution", async () => {
  const { viem, provider } = await network.create();
  const client = await viem.getPublicClient();
  const [global, local, reviewer, user] = await viem.getWalletClients();
  type Actor = typeof global;
  async function send(t: Contract, n: string, args: unknown[], actor: Actor = global) {
    const hash = await actor.sendTransaction({ account: actor.account, chain: actor.chain, to: t.address, data: encodeCall(t.abi,n,args) });
    const r = await client.waitForTransactionReceipt({ hash }); assert.equal(r.status,"success"); return r;
  }
  async function read(t: Contract, n: string, args: unknown[] = []) {
    const result = await client.call({ to:t.address, data:encodeCall(t.abi,n,args), account:user.account.address });
    return decodeFunctionResult({abi:t.abi,functionName:n,data:requireHex(result.data)});
  }
  async function reject(t: Contract,n:string,args:unknown[],actor:Actor,pattern:RegExp,extra:Abi=[]){
    await assert.rejects(()=>client.simulateContract({address:t.address,abi:[...t.abi,...extra],functionName:n,args,account:actor.account.address}),pattern);
  }
  async function deployment(t:Contract) {
    const b=await client.getBlock({includeTransactions:true}); assert.equal(b.transactions.length,1);
    const tx=b.transactions[0]; const r=await client.waitForTransactionReceipt({hash:typeof tx==="string"?tx:tx.hash});
    assert.equal(addr(r.contractAddress),addr(t.address)); return r;
  }
  async function hash(t:Contract){ return keccak256(requireHex(await client.getCode({address:t.address}))); }
  it("C11/S10: independent code approval, rejected candidate, and recovery",async()=>{
    const k=await viem.deployContract("RuntimeKernel",[global.account.address]);
    const ra=await viem.deployContract("ResolutionAuthority",[d,local.account.address]);
    const v1=await viem.deployContract("ComputeModuleV1"),v2=await viem.deployContract("ComputeModuleV2");
    await send(ra,"admitModule",[v1.address],local); await send(ra,"bind",[c,v1.address],local);
    await send(k,"registerDomain",[d,ra.address]);
    const args=[d,c,encodeCall(v1.abi,"compute",[40n])];
    const execute=async()=>decodeFunctionResult({abi:v1.abi,functionName:"compute",data:requireHex(await read(k,"execute",args))});
    const base=await send(k,"execute",args,user); assert.equal(await execute(),41n);
    const policy=await viem.deployContract("IntegrityResolutionAuthority",[ra.address,reviewer.account.address]);
    const deploy=await deployment(policy); const h1=await hash(v1),h2=await hash(v2);
    await reject(policy,"approve",[v1.address,h1],local,/UnauthorizedReviewer/);
    await reject(policy,"approve",[v1.address,h2],reviewer,/InvalidCode/);
    const approve=await send(policy,"approve",[v1.address,h1],reviewer);
    const install=await send(k,"registerDomain",[d,policy.address]);
    const guarded=await send(k,"execute",args,user); assert.equal(await execute(),41n);
    const admit2=await send(ra,"admitModule",[v2.address],local);
    // A client can preflight approval; the base RA does not enforce it on bind.
    assert.equal(await read(policy,"approvedHash",[v2.address]),`0x${"0".repeat(64)}`);
    // Local admin can still bind; execution fails closed, not atomic activation.
    const badBind=await send(ra,"bind",[c,v2.address],local);
    await reject(k,"execute",args,user,/UnapprovedCode/,policy.abi);
    assert.equal(addr(await read(ra,"moduleOf",[c])),addr(v2.address));
    const restore=await send(ra,"bind",[c,v1.address],local); assert.equal(await execute(),41n);
    const approve2=await send(policy,"approve",[v2.address,h2],reviewer);
    const upgrade=await send(ra,"bind",[c,v2.address],local); assert.equal(await execute(),42n);
    const revoke=await send(policy,"revoke",[v2.address],reviewer);
    await reject(k,"execute",args,user,/UnapprovedCode/,policy.abi);
    const restoreAfterRevoke=await send(ra,"bind",[c,v1.address],local); assert.equal(await execute(),41n);
    rows.push({scenario:"C11-approval",baseGas:base.gasUsed.toString(),guardedGas:guarded.gasUsed.toString(),hashes:[h1,h2],setup:changeCosts([deploy,approve,install]),recovery:changeCosts([badBind,restore]),upgrade:changeCosts([admit2,approve2,upgrade]),revocation:changeCosts([revoke,restoreAfterRevoke]),execution:changeCosts([base,guarded]),failedClosed:true});
  });
  it("C11: injected runtime code drift fails closed at both table and module boundaries",async()=>{
    const k=await viem.deployContract("RuntimeKernel",[global.account.address]);
    const ra=await viem.deployContract("ResolutionAuthority",[d,local.account.address]);
    const m=await viem.deployContract("ComputeModuleV1"), replacement=await viem.deployContract("ComputeModuleV2");
    const policy=await viem.deployContract("IntegrityResolutionAuthority",[ra.address,reviewer.account.address]);
    await send(ra,"admitModule",[m.address],local);await send(ra,"bind",[c,m.address],local);
    await send(policy,"approve",[m.address,await hash(m)],reviewer);await send(k,"registerDomain",[d,policy.address]);
    const args=[d,c,encodeCall(m.abi,"compute",[40n])];
    const original= requireHex(await client.getCode({address:m.address})),tableCode=requireHex(await client.getCode({address:ra.address}));
    const different=requireHex(await client.getCode({address:replacement.address}));
    assert.notEqual(keccak256(original),keccak256(different));
    // Fault injection via local development RPC, not a mainnet mutation mechanism.
    try {
      await provider.request({method:"hardhat_setCode",params:[m.address,different]});
      await reject(k,"execute",args,user,/ModuleCodeChanged/,policy.abi);
      await provider.request({method:"hardhat_setCode",params:[m.address,"0x"]});
      await reject(k,"execute",args,user,/ModuleCodeChanged/,policy.abi);
    } finally { await provider.request({method:"hardhat_setCode",params:[m.address,original]}); }
    try {
      await provider.request({method:"hardhat_setCode",params:[ra.address,different]});
      await reject(k,"execute",args,user,/TableCodeChanged/,policy.abi);
    } finally { await provider.request({method:"hardhat_setCode",params:[ra.address,tableCode]}); }
    assert.equal(decodeFunctionResult({abi:m.abi,functionName:"compute",data:requireHex(await read(k,"execute",args))}),41n);
    assert.equal(addr(await read(ra,"moduleOf",[c])),addr(m.address));
    rows.push({scenario:"C11-code-drift",faultInjection:"hardhat_setCode (local only)",moduleMismatchRejected:true,missingCodeRejected:true,tableMismatchRejected:true,restored:true});
  });
  it("C11: approved malicious code is still trusted; global admin can bypass adapter",async()=>{
    const k=await viem.deployContract("RuntimeKernel",[global.account.address]);
    const ra=await viem.deployContract("ResolutionAuthority",[d,local.account.address]);
    const m=await viem.deployContract("MaliciousKernelStorageModule");
    const policy=await viem.deployContract("IntegrityResolutionAuthority",[ra.address,reviewer.account.address]);
    await send(ra,"admitModule",[m.address],local);await send(ra,"bind",[c,m.address],local);
    await send(k,"registerDomain",[d,policy.address]);
    const args=[d,c,encodeCall(m.abi,"overwriteObservationHub",[user.account.address])];
    await reject(k,"execute",args,user,/UnapprovedCode/,policy.abi);
    await send(policy,"approve",[m.address,await hash(m)],reviewer);
    await send(k,"execute",args,user);assert.equal(addr(await read(k,"observationHub")),addr(user.account.address));
    await send(policy,"revoke",[m.address],reviewer);await send(k,"registerDomain",[d,ra.address]);
    await send(k,"setObservationHub",[zero]);
    await send(k,"execute",args,user);assert.equal(addr(await read(k,"observationHub")),addr(user.account.address)); rows.push({scenario:"C11-trust-boundary",approvedMaliciousCodeExecuted:true,globalBypass:true});
  });
  for(const role of [0,1] as const) it(`S06/S07/S12: migrate ${role===0?"SS":"SA"} with interruption, abort and resume`,async()=>{
    const k=await viem.deployContract("G8MigrationKernel",[global.account.address]);
    const ss=await viem.deployContract("G8DatasetV1",[k.address,0]),sa=await viem.deployContract("G8DatasetV1",[k.address,1]);
    const ra=await viem.deployContract("ResolutionAuthority",[d,local.account.address]);
    const m=await viem.deployContract("G8Workflow");
    const oh=await viem.deployContract("ObservationHub",[global.account.address]);
    await send(k,"initialize",[ss.address,sa.address]);await send(oh,"setEmitter",[k.address,true]);await send(k,"setObservationHub",[oh.address]);
    await send(ra,"admitModule",[m.address],local);await send(ra,"bind",[c,m.address],local);await send(k,"registerDomain",[d,ra.address]);
    const nonce=(i:number)=>capability(`g8.nonce.${i}`);
    const args=(i:number)=>[d,c,encodeCall(m.abi,"applyCredit",[nonce(i),10n])];
    const credit=(i:number,actor:Actor=user)=>send(k,"executeObserved",args(i),actor);
    await credit(1);await credit(2,reviewer);
    const old=role===0?ss:sa, other=role===0?sa:ss;
    async function snapshot(t:Contract){const n=await read(t,"count");assert.ok(typeof n==="bigint");const records: {key:Hex;value:bigint;exists:boolean}[]=[];for(let i=0n;i<n;i++){const key=requireHex(await read(t,"keyAt",[i]));const value=await read(t,"read",[key]);const exists=await read(t,"exists",[key]);assert.ok(typeof value==="bigint" && typeof exists==="boolean");records.push({key,value,exists});}return records;}
    const before=await snapshot(old),otherBefore=await snapshot(other);
    assert.equal(before.length,2);
    const partial=await viem.deployContract("G8DatasetV2",[k.address,role,old.address]);
    const costs:ChangeReceipt[]=[await deployment(partial)];
    await reject(k,"begin",[role,partial.address],user,/Unauthorized/);
    await reject(k,"begin",[1-role,partial.address],global,/InvalidOwner/);
    assert.equal(addr(await read(k,"owners",[BigInt(role)])),addr(old.address));
    assert.deepEqual(await snapshot(old),before);assert.equal(await read(old,"frozen"),false);
    costs.push(await send(k,"begin",[role,partial.address]),await send(k,"copy",[1n]));
    await reject(k,"finish",[true],global,/IncompleteMigration/);
    await reject(k,"executeObserved",args(3),user,/MigrationInProgress/,m.abi);
    assert.equal(await read(partial,"cursor"),1n);assert.deepEqual(await snapshot(old),before);
    costs.push(await send(k,"finish",[false]));assert.equal(await read(old,"frozen"),false);
    await reject(k,"begin",[role,partial.address],global,/InvalidOwner/);
    await credit(3); // committed data after abort must be included in next migration
    const latest=await snapshot(old),otherLatest=await snapshot(other);
    const target=await viem.deployContract("G8DatasetV2",[k.address,role,old.address]);
    const success:ChangeReceipt[]=[await deployment(target),await send(k,"begin",[role,target.address]),await send(k,"copy",[1n])];
    assert.equal(await read(target,"cursor"),1n); // interruption boundary; separate transaction resumes
    success.push(await send(k,"copy",[100n]));assert.deepEqual(await snapshot(target),latest);
    for(const record of latest) assert.deepEqual(await read(target,"raw",[record.key]),[record.value*100n,true]);
    await reject(target,"put",[nonce(99),1n],user,/WrongWriter/);
    await reject(old,"setFrozen",[false],user,/WrongWriter/);
    success.push(await send(k,"finish",[true]));
    assert.equal(addr(await read(k,"owners",[BigInt(role)])),addr(target.address));
    assert.equal(addr(await read(k,"owners",[BigInt(1-role)])),addr(other.address));
    assert.deepEqual(await snapshot(other),otherLatest);assert.equal(await read(old,"frozen"),true);
    assert.equal(addr(await read(target,"writer")),addr(k.address));assert.equal(await read(target,"frozen"),false);
    assert.equal(addr(await read(k,"authorityOf",[d])),addr(ra.address));assert.equal(addr(await read(k,"observationHub")),addr(oh.address));
    assert.equal(await read(oh,"allowedEmitters",[k.address]),true);
    await reject(k,"executeObserved",args(1),user,/Replay/,m.abi);const tx=await credit(4);
    const activeSS=role===0?target:ss,activeSA=role===1?target:sa;
    assert.equal(await read(activeSS,"exists",[nonce(4)]),true);
    const account=`0x${user.account.address.slice(2).padStart(64,"0")}`;
    assert.equal(await read(activeSA,"read",[account]),30n);
    assert.ok(tx.logs.some(log=>addr(log.address)===addr(oh.address)));
    assert.deepEqual(await snapshot(old),latest);assert.equal(addr(await read(k,"pending")),zero);
    rows.push({scenario:role===0?"S07-SS":"S06-SA",abort:changeCosts(costs),migration:changeCosts(success),recordsBefore:before,recordsMigrated:latest,otherRecordsBefore:otherBefore,otherRecordsAfter:otherLatest,oldFrozen:true,replayPreserved:true,continuedWrites:true,stableWriter:true});
  });
  it("S11: restoring prior EM does not reverse committed application data",async()=>{
    const k=await viem.deployContract("G8MigrationKernel",[global.account.address]);
    const ss=await viem.deployContract("G8DatasetV1",[k.address,0]),sa=await viem.deployContract("G8DatasetV1",[k.address,1]);
    const ra=await viem.deployContract("ResolutionAuthority",[d,local.account.address]);
    const v1=await viem.deployContract("G8Workflow"),v2=await viem.deployContract("G8WorkflowV2");
    await send(k,"initialize",[ss.address,sa.address]);await send(ra,"admitModule",[v1.address],local);await send(ra,"bind",[c,v1.address],local);await send(k,"registerDomain",[d,ra.address]);
    const n=capability("g8.rollback.nonce"),args=[d,c,encodeCall(v1.abi,"applyCredit",[n,10n])];
    await reject(ra,"bind",[c,v2.address],local,/ModuleNotAdmitted/);
    assert.equal(addr(await read(ra,"moduleOf",[c])),addr(v1.address));
    assert.equal(await read(ss,"exists",[n]),false);
    await send(ra,"admitModule",[v2.address],local);const change=await send(ra,"bind",[c,v2.address],local);await send(k,"execute",args,user);
    const restore=await send(ra,"bind",[c,v1.address],local);assert.equal(await read(ss,"exists",[n]),true);
    await reject(k,"execute",args,user,/Replay/,v1.abi);assert.equal(addr(await read(ra,"moduleOf",[c])),addr(v1.address));
    rows.push({scenario:"S11-binding-rollback",cost:changeCosts([change,restore]),committedNoncePreserved:true});
  });
  after(async()=>{if(rows.length===6)await writeSecurityEvidence("integrity-and-migration",rows);});
});
