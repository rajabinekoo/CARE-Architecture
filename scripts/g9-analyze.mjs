import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

// Explicit inputs prevent picking the best or latest run by accident.
const [core, hermeneia, uniswap, out] = process.argv.slice(2);
assert.ok(core && hermeneia && uniswap && out, "usage: node scripts/g9-analyze.mjs CORE.json HERMENEIA.json UNISWAP.json OUTPUT_DIR");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const docs = [core,hermeneia,uniswap].map(path=>{const bytes=readFileSync(path);return {path,hash:sha(bytes),doc:JSON.parse(bytes)};});
const [a,h,u]=docs.map(x=>x.doc);
for(const [d,label,n] of [[a,"core",117],[h,"hermeneia",9],[u,"uniswap",9]]) {
  assert.equal(d.schema,"care-g9-v1");assert.equal(d.label,label);assert.equal(d.rows.length,n);assert.deepEqual(d.sha256,a.sha256,"identical measured source/configuration");
  assert.equal(d.git.head,a.git.head);assert.equal(d.compiler,"0.8.28");assert.equal(d.optimizerRuns,200);assert.equal(d.evmVersion,"cancun");
  assert.equal(d.node,a.node);assert.equal(d.git.status,a.git.status);assert.equal(d.git.status,"","run G9 on a committed, clean tree");
}
const rows=docs.flatMap(x=>x.doc.rows),groups=new Map(),ids=new Set();
const matched=["domain-keyed","hierarchical-shared","care-v2"];
const cells=["D1-C1-B1","D1-C8-B1","D1-C32-B1","D4-C8-B1","D16-C8-B1","D16-C32-B1","D4-C8-B4","D4-C8-B8","D4-C32-B32"];
const migrationCells=["SS-N1-B1","SS-N16-B16","SS-N64-B16","SS-N128-B16","SS-N128-B64","SA-N2-B2","SA-N8-B8","SA-N16-B8"];
const expected=new Set();
function expect(family,cell,profiles){for(const profile of profiles)for(let r=0;r<3;r++)expected.add(`${family}/${cell}/${profile}/${r}`);}
for(const c of cells)expect("routing",c,c==="D4-C8-B1"?[...matched,"care-integrity"]:matched);
expect("ladder","W0-W3",matched);expect("hermeneia","lazy-settlement",matched);expect("uniswap","exact-input-swap",matched);
for(const c of migrationCells)expect("migration",c,["care-v2-fixture"]);
const sum=xs=>xs.reduce((a,b)=>a+b,0n);
function stats(xs){const s=[...xs].sort((a,b)=>a<b?-1:a>b?1:0);assert.equal(s.length,3);return {n:3,min:String(s[0]),median:String(s[1]),max:String(s[2]),samples:xs.map(String)};}
for(const r of rows){
  const key=`${r.family}/${r.cell}/${r.profile}`,id=`${key}/${r.repeat}`;
  assert.ok(expected.delete(id),`unknown or duplicate fixture ${id}`);assert.ok(!ids.has(id));ids.add(id);assert.equal(r.facts.checksPassed,true);
  const gas={},payloadGas={},seen=new Set();let lastBlock=-1n;
  for(const phase of r.phases){assert.ok(!(phase.name in gas));assert.ok(phase.receipts.length>0);
    for(const t of phase.receipts){assert.match(t.hash,/^0x[0-9a-f]{64}$/i);assert.ok(!seen.has(t.hash));seen.add(t.hash);assert.ok(BigInt(t.block)>lastBlock);lastBlock=BigInt(t.block);
      assert.match(t.input,/^0x(?:[0-9a-f]{2})*$/i);const bytes=Buffer.from(t.input.slice(2),"hex"),z=bytes.filter(x=>x===0).length;
      assert.equal(t.zeroBytes,z);assert.equal(t.nonzeroBytes,bytes.length-z);assert.ok(BigInt(t.gas)>0n);}
    gas[phase.name]=sum(phase.receipts.map(t=>BigInt(t.gas)));
    payloadGas[phase.name]=sum(phase.receipts.map(t=>4n*BigInt(t.zeroBytes)+16n*BigInt(t.nonzeroBytes)));
  }
  assert.ok(gas.setup>0n);
  if(["routing","hermeneia","uniswap"].includes(r.family)){
    const names=["setup","execute-v1","deploy-v2","admit-v2","replace","execute-v2","rollback","revoke-v2"];
    if(r.profile==="care-integrity")names.push("approve-v2","revoke-approval");if(r.family!=="routing")names.push("execute-restored");
    assert.deepEqual(Object.keys(gas).sort(),names.sort());
    gas.upgrade=gas["deploy-v2"]+gas["admit-v2"]+gas.replace+(gas["approve-v2"]??0n);
    gas.recovery=gas.rollback+gas["revoke-v2"]+(gas["revoke-approval"]??0n);
    gas.measuredPath=sum(r.phases.map(p=>gas[p.name]));
    assert.ok(r.phases.filter(p=>p.name!=="setup").every(p=>p.receipts.length===1));
  }else if(r.family==="migration"){
    const n=Math.ceil(r.facts.records/r.facts.batch);assert.equal(Object.keys(gas).length,n+5);
    gas.migration=gas["deploy-destination"]+gas.begin+gas.commit+sum(Array.from({length:n},(_,i)=>gas[`copy-${i}`]));
  }else assert.deepEqual(Object.keys(gas).sort(),["setup","w0","w0-observed","w1-zero-to-nonzero","w1-nonzero-to-nonzero","w2","w3-first-counter-write","w3-next-counter-write","configure-observation-failure","w0-observation-failure"].sort());
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push({r,gas,payloadGas});
}
assert.equal(expected.size,0,"missing predeclared fixtures");
// Verify actual workload bytecode identity across every routing and ladder run.
for(const f of ["routing","ladder"]){const members=rows.filter(r=>r.family===f);const unique=new Set(members.map(r=>JSON.stringify(r.facts.workloadHashes??r.facts.workloadHash)));assert.equal(unique.size,1);}
for(const family of ["hermeneia","uniswap"]){const members=rows.filter(r=>r.family===family);assert.equal(new Set(members.map(r=>JSON.stringify(r.facts))).size,1,"equal application outcomes / provenance");}
const summaries=[];
for(const [key,items] of groups){items.sort((a,b)=>a.r.repeat-b.r.repeat);const [family,cell,profile]=key.split("/");
  summaries.push({family,cell,profile,gas:Object.fromEntries(Object.keys(items[0].gas).map(k=>[k,stats(items.map(i=>i.gas[k]))])),calldataIntrinsicComponent:Object.fromEntries(Object.keys(items[0].payloadGas).map(k=>[k,stats(items.map(i=>i.payloadGas[k]))]))});}
const pick=(family,cell,profile)=>{const s=summaries.find(s=>s.family===family&&s.cell===cell&&s.profile===profile);assert.ok(s);return s;};
const med=(s,k)=>BigInt(s.gas[k].median);
// Exact integer inequality: deltaSetup + N*deltaExecution + U*deltaUpgrade + R*deltaRecovery <= 0.
function boundary(a,b,minU){
  // Intersect the inequality with the feasible integer domain U >= minU.
  const atMin=a+b*minU;
  if(b===0n)return atMin<=0n?{relation:"all feasible U"}:{relation:"no feasible U"};
  if(b<0n)return {relation:"U >=",value:String(minU+(atMin<=0n?0n:(atMin+(-b)-1n)/(-b)))};
  if(atMin>0n)return {relation:"no feasible U"};
  return {relation:"U <=",value:String(minU+(-atMin)/b)};
}
const comparisons=[];
for(const s of summaries.filter(s=>["routing","hermeneia","uniswap"].includes(s.family)&&s.profile==="care-v2"))for(const baseline of matched.slice(0,2)){
  const b=pick(s.family,s.cell,baseline),ds=med(s,"setup")-med(b,"setup"),du=med(s,"upgrade")-med(b,"upgrade"),dr=med(s,"recovery")-med(b,"recovery");
  // Use V1 and V2 as distinct observed state stages, not pure version effects.
  for(const [n1,n2] of [[0,0],[100,0],[0,100],[500,500],[5000,5000],[50000,50000]])for(const recoveries of [0,1,10]){
    const de1=med(s,"execute-v1")-med(b,"execute-v1"),de2=med(s,"execute-v2")-med(b,"execute-v2");
    const fixed=ds+BigInt(n1)*de1+BigInt(n2)*de2+BigInt(recoveries)*dr;
    comparisons.push({family:s.family,cell:s.cell,baseline,n1,n2,recoveries,deltaSetup:String(ds),deltaExecutionV1:String(de1),deltaExecutionV2:String(de2),deltaUpgrade:String(du),deltaRecovery:String(dr),minimumFeasibleUpgrades:Math.max(recoveries,Number(n2>0)),algebraicBoundary:boundary(fixed,du,BigInt(Math.max(recoveries,Number(n2>0)))),
      // A modeled recovery requires a preceding upgrade. Keep hypothetical frequencies explicit.
      scenarios:[0,1,10,100,1000].filter(U=>U>=recoveries&&(U>0||n2===0)).map(U=>{const total=x=>med(x,"setup")+BigInt(n1)*med(x,"execute-v1")+BigInt(n2)*med(x,"execute-v2")+BigInt(U)*med(x,"upgrade")+BigInt(recoveries)*med(x,"recovery");return {upgrades:U,care:String(total(s)),baseline:String(total(b)),difference:String(total(s)-total(b))};})});
  }
}
const base=pick("routing","D4-C8-B1","care-v2"),guard=pick("routing","D4-C8-B1","care-integrity");
const integrity=Object.fromEntries(["setup","execute-v1","execute-v2","upgrade","recovery"].map(k=>[k,String(med(guard,k)-med(base,k))]));
mkdirSync(out,{recursive:true});
const result={schema:"care-g9-analysis-v1",sourceHead:a.git.head,inputs:docs.map(({path,hash})=>({path,sha256:hash})),fixtures:rows.length,summary:summaries,comparisons,integrity,limitations:["Observed stage gas, not pure version effect; additive lifecycle sensitivity assumes constant stage gas and fresh replacement code per modeled upgrade.","Recovery includes rollback and removal of the replacement admission (and approval when applicable). Migration fixture is separate, not a matched application migration.","Calldata component is diagnostic only; it is not subtracted from the reported receipt gas. Creation gas has additional initcode rules.","Median of each measured aggregate, not statistical inference; three fresh fixtures per cell."]};
writeFileSync(join(out,"analysis.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});
const csv=["family,cell,profile,phase,n,min,median,max",...summaries.flatMap(s=>Object.entries(s.gas).map(([k,v])=>[s.family,s.cell,s.profile,k,v.n,v.min,v.median,v.max].join(",")))];
writeFileSync(join(out,"summary.csv"),csv.join("\n")+"\n",{flag:"wx"});
console.log(`[G9] verified ${rows.length} fixtures, ${summaries.length} groups; ${out}/analysis.json`);
