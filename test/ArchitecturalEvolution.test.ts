import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { network } from "hardhat";
import { decodeFunctionResult, type Abi, type Address, type Hex } from "viem";
import { capability, domain, encodeCall, normalizeAddress as addr, requireHex } from "./helpers.js";
import { changeCosts, delta, writeEvidence, type Snapshot, type ChangeReceipt } from "./architectureEvidence.js";

const profiles=["domain-keyed","hierarchical-shared","care-v2"] as const;
type Profile=typeof profiles[number];
type Contract={address:Address;abi:Abi};
const zero="0x0000000000000000000000000000000000000000";
const domains=[domain("g7.a"),domain("g7.b"),domain("g7.c")] as const;
const caps=[capability("g7.main"),capability("g7.extra")] as const;
const rows: Record<string,unknown>[]=[];

describe("G7a: measured configuration evolution",async()=>{
  const {viem}=await network.create(); const client=await viem.getPublicClient();
  const [global,a,b,c,user,outsider]=await viem.getWalletClients();
  const admins=[a,b,c]; type Actor=typeof global;
  async function send(t:Contract,n:string,args:unknown[],actor:Actor){
    const hash=await actor.sendTransaction({account:actor.account,chain:actor.chain,to:t.address,data:encodeCall(t.abi,n,args)});
    const r=await client.waitForTransactionReceipt({hash});assert.equal(r.status,"success");return r;
  }
  async function read(t:Contract,n:string,args:unknown[]){const r=await client.call({to:t.address,data:encodeCall(t.abi,n,args),account:user.account.address});return decodeFunctionResult({abi:t.abi,functionName:n,data:requireHex(r.data)});}
  async function reject(t:Contract,n:string,args:unknown[],actor:Actor,pattern:RegExp,extra:Abi=[]){await assert.rejects(()=>client.simulateContract({address:t.address,abi:[...t.abi,...extra],functionName:n,args,account:actor.account.address}),pattern);}
  async function fixture(profile:Profile){
    let entry:Contract,registry:Contract; const ras:Contract[]=[]; let preallocatedDomainDeployment: ChangeReceipt | undefined;
    if(profile==="care-v2") {entry=await viem.deployContract("RuntimeKernel",[global.account.address]);registry=entry;
      for(let i=0;i<3;i++){
        const ra=await viem.deployContract("ResolutionAuthority",[domains[i],admins[i].account.address]);ras.push(ra);
        if(i===2){const block=await client.getBlock({includeTransactions:true});assert.equal(block.transactions.length,1);const tx=block.transactions[0];const receipt=await client.waitForTransactionReceipt({hash:typeof tx==="string"?tx:tx.hash});assert.equal(addr(receipt.contractAddress),addr(ra.address));preallocatedDomainDeployment=receipt;}
      }
    } else if(profile==="domain-keyed"){entry=await viem.deployContract("DomainKeyedRegistry",[global.account.address]);registry=entry;}
    else{registry=await viem.deployContract("SharedDomainRegistry",[global.account.address]);entry=await viem.deployContract("HierarchicalRouter",[global.account.address,registry.address]);}
    const v1=await viem.deployContract("ComputeModuleV1"),v2=await viem.deployContract("ComputeModuleV2");
    const local=(i:number,n:string,...args:unknown[])=>({t:ras[i]??registry,n,args:ras[i]?args:[domains[i],...args]});
    const mutate=(i:number,n:string,args:unknown[],actor=admins[i])=>{const x=local(i,n,...args);return send(x.t,x.n,x.args,actor);};
    const query=(i:number,n:string,...args:unknown[])=>{const x=local(i,n,...args);return read(x.t,x.n,x.args);};
    const activate=(i:number)=>send(registry,"registerDomain",[domains[i],ras[i]?.address??admins[i].account.address],global);
    for(let i=0;i<2;i++){await activate(i);await mutate(i,"admitModule",[v1.address]);await mutate(i,"bind",[caps[0],v1.address]);}
    const execArgs=(i:number,j=0)=>[domains[i],caps[j],encodeCall(v1.abi,"compute",[40n])];
    const execute=async(i:number,j=0)=>decodeFunctionResult({abi:v1.abi,functionName:"compute",data:requireHex(await read(entry,"execute",execArgs(i,j)))});
    const snapshot=async():Promise<Snapshot>=>{
      const s:Snapshot={"entry":addr(entry.address),"global":addr(await read(entry,"administrator",[])),"observation":addr(await read(entry,"observationHub",[]))};
      for(let i=0;i<3;i++){
        const owner=ras[i]??registry;const active=profile==="care-v2"?addr(await read(entry,"authorityOf",[domains[i]]))!==zero:await read(registry,"isActive",[domains[i]])===true;
        s[`${i}.active`]=active;s[`${i}.owner`]=addr(owner.address);
        s[`${i}.admin`]=addr(profile==="care-v2"?await read(owner,"administrator",[]):await query(i,"domainAdministrator"));
        for(let j=0;j<2;j++)s[`${i}.binding.${j}`]=addr(await query(i,"moduleOf",caps[j]));
        for(const [j,m] of [v1,v2].entries()){s[`${i}.admission.${j}`]=await query(i,"isAdmitted",m.address)===true;s[`${i}.count.${j}`]=String(await query(i,"bindingCount",m.address));}
        if(profile==="care-v2")s[`${i}.activeAuthority`]=addr(await read(entry,"authorityOf",[domains[i]]));
      }return s;
    };
    return {entry,registry,ras,v1,v2,local,mutate,query,activate,execute,execArgs,snapshot,preallocatedDomainDeployment};
  }
  for(const profile of profiles){
    it(`${profile}: S01/S02/S03/S09 common changes and measured frame`,async()=>{
      const f=await fixture(profile);
      async function change(name:string,expected:Snapshot,action:()=>Promise<ChangeReceipt[]>,regression:()=>Promise<unknown[]>){
        const before=await f.snapshot(),r=await action(),after=await f.snapshot();
        const d=delta(before,after,expected);const checks=await regression();
        const activeOwners=[0,1,2].filter(i=>after[`${i}.active`]===true).map(i=>after[`${i}.owner`]);
        const placement={activeDomains:activeOwners.length,distinctResolutionOwners:new Set(activeOwners).size,resolutionCoLocatedWithEntry:activeOwners.some(owner=>owner===after.entry)};
        rows.push({profile,scenario:name,scope:"common",delta:d,placement,cost:changeCosts(r),preallocatedDomainCost:name==="S02-add-preallocated-domain"?changeCosts(f.preallocatedDomainDeployment?[f.preallocatedDomainDeployment]:[]):null,regressionChecks:checks.map(String)});
      }
      await change("S01-add-capability",{"0.binding.1":addr(f.v1.address),"0.count.0":"2"},async()=>[await f.mutate(0,"bind",[caps[1],f.v1.address])],async()=>{const checks=[await f.execute(0),await f.execute(1),await f.execute(0,1)];assert.deepEqual(checks,[41n,41n,41n]);return checks;});
      const expected:Snapshot={"2.active":true,"2.admission.0":true,"2.binding.0":addr(f.v1.address),"2.count.0":"1"};
      if(profile==="care-v2")expected["2.activeAuthority"]=addr(f.ras[2].address);else expected["2.admin"]=addr(c.account.address);
      await change("S02-add-preallocated-domain",expected,async()=>[await f.activate(2),await f.mutate(2,"admitModule",[f.v1.address]),await f.mutate(2,"bind",[caps[0],f.v1.address])],async()=>{const checks=[await f.execute(0),await f.execute(0,1),await f.execute(1),await f.execute(2)];assert.deepEqual(checks,[41n,41n,41n,41n]);return checks;});
      // Same capability ID, deliberately different result in one domain.
      const target=f.local(1,"admitModule",f.v2.address);await reject(target.t,target.n,target.args,a,/Unauthorized/);
      await change("S03-local-replacement",{"1.admission.1":true,"1.binding.0":addr(f.v2.address),"1.count.0":"0","1.count.1":"1"},async()=>[await f.mutate(1,"admitModule",[f.v2.address]),await f.mutate(1,"bind",[caps[0],f.v2.address])],async()=>{const checks=[await f.execute(0),await f.execute(1),await f.execute(2)];assert.deepEqual(checks,[41n,42n,41n]);return checks;});
    });
    it(`${profile}: S09 local updates commute in both actual orders`,async()=>{
      async function run(order:number[]){const f=await fixture(profile);const before=await f.snapshot();const receipts:ChangeReceipt[]=[];
        for(const i of order){receipts.push(await f.mutate(i,"admitModule",[f.v2.address]),await f.mutate(i,"bind",[caps[0],f.v2.address]));}
        const expected:Snapshot={};for(const i of order){expected[`${i}.admission.1`]=true;expected[`${i}.binding.0`]=addr(f.v2.address);expected[`${i}.count.0`]="0";expected[`${i}.count.1`]="1";}
        const d=delta(before,await f.snapshot(),expected);const outputs=[await f.execute(0),await f.execute(1)];assert.deepEqual(outputs,[42n,42n]);
        rows.push({profile,scenario:`S09-${order.join("-")}`,scope:"common",delta:d,cost:changeCosts(receipts),outputs:outputs.map(String)});
        // Normalize deployment-specific addresses before comparing the two independent fixtures.
        return Object.fromEntries(Object.entries(d.after).map(([k,v])=>[k,v===addr(f.v1.address)?"V1":v===addr(f.v2.address)?"V2":k.endsWith(".owner")||k.endsWith(".activeAuthority")||k==="entry"? (v===zero?"inactive":"allocated"):v]));
      }
      assert.deepEqual(await run([0,1]),await run([1,0]));
    });
  }
  it("CARE S05: install local pause policy without moving the original table",async()=>{
    const f=await fixture("care-v2"),old=f.ras[0];const before=await f.snapshot();
    const policy=await viem.deployContract("G7ResolutionPolicy",[old.address,a.account.address]);
    const block=await client.getBlock({includeTransactions:true});assert.equal(block.transactions.length,1);const tx=block.transactions[0];
    const deployment=await client.waitForTransactionReceipt({hash:typeof tx==="string"?tx:tx.hash});assert.equal(addr(deployment.contractAddress),addr(policy.address));
    await reject(policy,"setPaused",[caps[0],true],outsider,/Unauthorized/);
    await reject(f.entry,"registerDomain",[domains[0],policy.address],a,/Unauthorized/);
    const r=[await send(policy,"setPaused",[caps[0],true],a),await send(f.entry,"registerDomain",[domains[0],policy.address],global)];
    const d=delta(before,await f.snapshot(),{"0.activeAuthority":addr(policy.address)});
    assert.equal(await read(policy,"paused",[caps[0]]),true);assert.equal(addr(await read(policy,"table",[])),addr(old.address));
    await reject(f.entry,"execute",f.execArgs(0),user,/CapabilityPaused/,policy.abi);assert.equal(await f.execute(1),41n);
    assert.equal(addr(await f.query(0,"moduleOf",caps[0])),addr(f.v1.address));
    r.push(await send(policy,"setPaused",[caps[0],false],a));assert.equal(await f.execute(0),41n);
    r.push(await send(f.entry,"registerDomain",[domains[0],old.address],global));assert.deepEqual(await f.snapshot(),before);assert.equal(await f.execute(0),41n);
    rows.push({profile:"care-v2",scenario:"S05-policy-adapter",scope:"native-extension-not-matched",activationDelta:d,policyDeployment:addr(policy.address),cost:changeCosts([deployment,...r]),restored:true});
    // The pinned controls do not expose a per-domain policy contract pointer.
    for(const profile of profiles.filter(p=>p!=="care-v2"))rows.push({profile,scenario:"S05-policy-adapter",scope:"not-native",cost:null,reason:"Requires an extended routing implementation; not a failed matched workload"});
  });
  after(async()=>{if(rows.length===18)await writeEvidence("routing-evolution",rows);});
});
