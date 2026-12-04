// File-level local-import graph; deliberately NOT a contract call graph or a
// measurement of developer productivity. Shared multi-contract files remain shared.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const walk=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);
const files=walk("contracts").filter(p=>p.endsWith(".sol")).sort();
const set=new Set(files),edges=[],external=[];
// Tokenize comments/strings/imports so a commented import is not counted.
for(const from of files){
  const text=readFileSync(from,"utf8");
  const tokens=text.match(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_$][\w$]*|[^\s]/g)??[];
  for(let i=0;i<tokens.length;i++){
    if(tokens[i]!=="import")continue;
    const spec=[];for(i++;i<tokens.length&&tokens[i]!==";";i++)spec.push(tokens[i]);
    const path=spec.find(t=>t.startsWith('"')||t.startsWith("'"));assert.ok(path,`unrecognized import in ${from}`);
    const to=path.slice(1,-1);
    if(to.startsWith(".")){const resolved=normalize(join(dirname(from),to));assert.ok(set.has(resolved),`${from} -> ${resolved}`);edges.push({from,to:resolved});}
    else external.push({from,to});
  }
}
const unique=xs=>[...new Set(xs)];
const closure=roots=>{const visited=new Set(roots);const pending=[...roots];while(pending.length){const node=pending.pop();for(const e of edges.filter(e=>e.from===node)){if(!visited.has(e.to)){visited.add(e.to);pending.push(e.to);}}}return [...visited].sort();};
const routing={"domain-keyed":["contracts/baselines/DomainKeyedRegistry.sol"],"hierarchical-shared":["contracts/baselines/HierarchicalRouter.sol","contracts/baselines/SharedDomainRegistry.sol"],"care-v2":["contracts/care/RuntimeKernel.sol","contracts/care/ResolutionAuthority.sol"]};
const profiles=Object.entries(routing).map(([profile,roots])=>{const nodes=closure(roots);const local=edges.filter(e=>nodes.includes(e.from));return {profile,roots,nodes,localEdges:local,uniqueFiles:nodes.length,uniqueLocalImportEdges:unique(local.map(e=>`${e.from}->${e.to}`)).length};});
// Incoming reachability is a structural review candidate set, not actual files
// necessarily edited, redeployed, or behaviorally affected by a change.
const candidates=["contracts/care/ResolutionAuthority.sol","contracts/baselines/DomainRoutingTable.sol","contracts/case-studies/hermeneia/HermeneiaState.sol","contracts/case-studies/hermeneia/HermeneiaObservationHub.sol","contracts/case-studies/hermeneia/modules/Marketplace.sol","contracts/case-studies/uniswap/UniswapStudy.sol","contracts/care/ObservationHub.sol"].map(target=>({target,transitiveImporters:files.filter(file=>file!==target&&closure([file]).includes(target))}));
const sha256=Object.fromEntries(files.map(p=>[p,createHash("sha256").update(readFileSync(p)).digest("hex")]));
const root="results/revision-v2/architecture";mkdirSync(root,{recursive:true});const out=mkdtempSync(`${root}/source-coupling-`);
writeFileSync(`${out}/evaluation.json`,JSON.stringify({schema:"care-g7-source-v1",git:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),sha256,profiles,candidates,localEdges:edges,externalImports:external,limitations:["file-level import dependency only","shared source file may contain multiple contracts","dynamic addresses and runtime calls excluded","not a count of edited files or actual regression failures"]},null,2)+"\n");
console.log(`[G7] source coupling: ${out}/evaluation.json`);
