// Run selected, independently specified single-fault mutations on isolated
// source copies. Never mutate the working tree or count build failures as kills.
import { createHash } from "node:crypto";
import { spawnSync, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const profiles = ["domain-keyed", "hierarchical-shared", "care-v2"];
const shared = "contracts/baselines/DomainRoutingTable.sol";
const ra = "contracts/care/ResolutionAuthority.sol";
const mutation = (id, description, file, before, after, targets) => ({id,description,file,before,after,targets});
const f = (id,desc,before,after)=>mutation(`FH-${id}`,desc,shared,before,after,profiles.slice(0,2));
const c = (id,desc,before,after)=>mutation(`C-${id}`,desc,ra,before,after,["care-v2"]);
const mutants = [
  f("01","Bypass local administrator check","if (msg.sender != _domains[domainId].administrator) revert Unauthorized();","// MUTATION: accept any local caller"),
  f("02","Bind without local admission","if (!t.admitted[module]) revert ModuleNotAdmitted(module);\n        address previous", "// MUTATION: skip admission\n        address previous"),
  f("03","Write binding into another domain's table","t.modules[capabilityId] = module;",'_domains[keccak256("care.domain.g51-D2")].modules[capabilityId] = module;'),
  f("04","Omit new binding count increment","++t.counts[module];","// MUTATION: skip count increment"),
  f("05","Revoke a module with live bindings","if (count != 0) revert ModuleInUse(module, count);","// MUTATION: revoke in-use module"),
  f("06","Resolve using wrong capability key","module = t.modules[capabilityId];","module = t.modules[bytes32(0)];"),
  c("01","Bypass local administrator check","if (msg.sender != administrator) revert Unauthorized();","// MUTATION: accept any local caller"),
  c("02","Bind without local admission","if (!isAdmitted[module]) revert ModuleNotAdmitted(module);\n\n        address previous","// MUTATION: skip admission\n\n        address previous"),
  c("03","Write binding under another capability key","_modules[capabilityId] = module;",'_modules[keccak256("care.capability.g51-C2")] = module;'),
  c("04","Omit new binding count increment","++bindingCount[module];","// MUTATION: skip count increment"),
  c("05","Revoke a module with live bindings","if (count != 0) revert ModuleInUse(module, count);","// MUTATION: revoke in-use module"),
  c("06","Resolve using wrong capability key","module = _modules[capabilityId];","module = _modules[bytes32(0)];"),
];
const sha = data => createHash("sha256").update(data).digest("hex");
function git(...args) {try{return execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();}catch{return null;}}
function files(path) {
  return readdirSync(join(root,path),{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(`${path}/${e.name}`):[`${path}/${e.name}`]).sort();
}
const inputs = [...files("contracts"),...files("test"),"package.json","pnpm-lock.yaml","hardhat.config.ts","tsconfig.json","scripts/run-g51-mutations.mjs"];
const sourceHashes = Object.fromEntries(inputs.map(p=>[p,sha(readFileSync(join(root,p)))]));
const deps = resolve(root,"node_modules");
const hardhatPkg = JSON.parse(readFileSync(join(deps,"hardhat/package.json"),"utf8"));
const hardhatBin = join(deps,"hardhat",typeof hardhatPkg.bin==="string"?hardhatPkg.bin:hardhatPkg.bin.hardhat);
const resultRoot = join(root,"results/revision-v2/baseline-validation");
mkdirSync(resultRoot,{recursive:true});
const output = mkdtempSync(join(resultRoot,"mutation-"));
const scratch = mkdtempSync(join(tmpdir(),"care-g51-"));
const meta = {status:"running",node:process.version,hardhat:hardhatPkg.version,gitHead:git("rev-parse","HEAD"),
  gitStatus:git("status","--porcelain"),sourceHashes,mutants,control:null,results:[]};
function save(){writeFileSync(join(output,"mutations.json"),JSON.stringify(meta,null,2)+"\n");}
function fresh(id){
  const dir=join(scratch,id);mkdirSync(dir);
  for(const p of ["contracts","test","package.json","pnpm-lock.yaml","hardhat.config.ts","tsconfig.json","pnpm-workspace.yaml"]){
    if(existsSync(join(root,p)))cpSync(join(root,p),join(dir,p),{recursive:true});
  }
  symlinkSync(deps,join(dir,"node_modules"),"dir");
  return dir;
}
function run(dir,id,phase,args){
  const log=`${id}-${phase}.log`;
  const p=spawnSync(process.execPath,[hardhatBin,...args],{cwd:dir,
    env:{...process.env,CARE_G51_MODE:"mutation",NO_COLOR:"1",FORCE_COLOR:"0"},encoding:"utf8",timeout:240000,maxBuffer:32*1024*1024});
  const text=(p.stdout??"")+"\n"+(p.stderr??"")+(p.error?`\nProcess error: ${p.error.message}\n`:"");
  writeFileSync(join(output,log),text);
  return {exitCode:p.status,signal:p.signal,error:p.error?.message??null,log,text};
}
const compact = ({text,...r})=>r;
const matches = (text,pattern)=>[...new Set([...text.matchAll(pattern)].map(m=>m[1]))].sort();
function markers(text){return {
  passed:matches(text,/\[G51_TRACE_PASS\] profile=([\w-]+) label=directed\b/g),
  mismatched:matches(text,/\[G51_MISMATCH\] profile=([\w-]+) step=\d+ check=[\w-]+/g),
  witnesses:[...new Set([...text.matchAll(/\[G51_MISMATCH\] profile=[\w-]+ step=\d+ check=[\w-]+/g)].map(m=>m[0]))],
};}
const same = (a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
const healthy = p=>p.exitCode===0&&!p.signal&&!p.error;
try {
  // Preflight exact source matches, so drift cannot silently change the experiment.
  for (const m of mutants) {
    const source=readFileSync(join(root,m.file),"utf8");
    if(source.split(m.before).length!==2)throw new Error(`${m.id}: expected exactly one matching source fragment`);
  }
  const control=fresh("control");
  const b=run(control,"control","build",["build"]);
  const t=healthy(b)?run(control,"control","test",["test","nodejs","test/BaselineDifferential.test.ts"]):null;
  const marks=t?markers(t.text):null;
  meta.control={build:compact(b),test:t?compact(t):null,markers:marks};save();
  if(!t||!healthy(t)||!same(marks.passed,profiles)||marks.mismatched.length!==0)throw new Error("Unmutated directed control did not pass; mutation score is invalid");
  rmSync(control,{recursive:true,force:true});
  for(const m of mutants){
    const dir=fresh(m.id);
    const path=join(dir,m.file), original=readFileSync(path,"utf8"), changed=original.replace(m.before,m.after);
    writeFileSync(path,changed);
    const build=run(dir,m.id,"build",["build"]);
    const test=healthy(build)?run(dir,m.id,"test",["test","nodejs","test/BaselineDifferential.test.ts"]):null;
    const observed=test?markers(test.text):null;
    let classification="unresolved";
    if(test&&!test.error&&!test.signal){
      const unaffected=profiles.filter(p=>!m.targets.includes(p));
      if(test.exitCode!==null&&test.exitCode!==0&&same(observed.mismatched,m.targets)&&same(observed.passed,unaffected))classification="killed";
      else if(test.exitCode===0&&same(observed.passed,profiles)&&observed.mismatched.length===0)classification="survived";
    }
    meta.results.push({id:m.id,classification,originalSha256:sha(original),mutatedSha256:sha(changed),
      build:compact(build),test:test?compact(test):null,markers:observed});
    save();console.log(`[G51 mutation] ${m.id} ${classification} ${observed?.witnesses.join("; ")??""}`);
    rmSync(dir,{recursive:true,force:true});
  }
  const killed=meta.results.filter(r=>r.classification==="killed").length;
  const survived=meta.results.filter(r=>r.classification==="survived").length;
  const unresolved=meta.results.filter(r=>r.classification==="unresolved").length;
  meta.summary={selected:mutants.length,killed,survived,unresolved,
    // Do not exclude unresolved failures from the denominator to inflate score.
    scorePercent:unresolved===0?100*killed/mutants.length:null};
  meta.status=killed===mutants.length?"passed-selected-faults":"incomplete-or-surviving-faults";
  if(killed!==mutants.length)process.exitCode=1;
} catch(e){meta.status="infrastructure-or-control-failure";meta.error=String(e);process.exitCode=1;console.error(e);}
finally {
  const unchanged=inputs.every(p=>sha(readFileSync(join(root,p)))===sourceHashes[p]);
  meta.originalInputsUnchanged=unchanged;
  if(!unchanged){meta.status="source-integrity-failure";process.exitCode=1;}
  save();rmSync(scratch,{recursive:true,force:true});
  console.log(`[G51 mutation] ${JSON.stringify(meta.summary??{})} evidence: ${join(output,"mutations.json")}`);
}
