import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import type { Address, Hash } from "viem";
import { normalizeAddress as addr } from "./helpers.js";

export type Snapshot = Record<string, string | boolean>;
export type ChangeReceipt = { transactionHash: Hash; gasUsed: bigint; status: string; to: Address | null; from: Address; contractAddress?: Address | null | undefined };
export function delta(before: Snapshot, after: Snapshot, expected: Snapshot) {
  assert.deepEqual(Object.keys(before).sort(), Object.keys(after).sort(), "fixed snapshot universe");
  const changed = Object.keys(before).filter(k => before[k] !== after[k]).sort();
  assert.deepEqual(changed, Object.keys(expected).sort(), "unexpected/missing configuration writes (net observable delta)");
  for (const [k,v] of Object.entries(expected)) assert.equal(after[k],v,k);
  return { before, after, expected, changed, unchanged: Object.keys(before).length-changed.length, unexpected: 0 };
}
export function changeCosts(receipts: ChangeReceipt[]) {
  assert.ok(receipts.every(r => r.status === "success"));
  return { transactions: receipts.length, observedSigners: [...new Set(receipts.map(r=>addr(r.from)))].sort(),
    transactionTargets: [...new Set(receipts.flatMap(r=>r.to?[addr(r.to)]:[]))].sort(),
    deployments: receipts.flatMap(r=>r.contractAddress?[addr(r.contractAddress)]:[]),
    gas: receipts.reduce((sum,r)=>sum+r.gasUsed,0n).toString(), receipts: receipts.map(r=>({hash:r.transactionHash,from:addr(r.from),to:r.to?addr(r.to):null,created:r.contractAddress?addr(r.contractAddress):null,gas:r.gasUsed.toString()})) };
}
export async function writeEvidence(label:string, data:unknown) {
  async function files(dir:string):Promise<string[]> {
    const children=await readdir(dir,{withFileTypes:true});
    return (await Promise.all(children.map(c=>c.isDirectory()?files(`${dir}/${c.name}`):[`${dir}/${c.name}`]))).flat();
  }
  const paths=[...await files("contracts"),...await files("test"),"hardhat.config.ts","package.json","pnpm-lock.yaml","docs/revision/ARCHITECTURAL_EVALUATION.md"].sort();
  const sha256=Object.fromEntries(await Promise.all(paths.map(async p=>[p,createHash("sha256").update(await readFile(p)).digest("hex")])));
  const git=(args:string[])=>execFileSync("git",args,{encoding:"utf8"}).trim();
  const root="results/revision-v2/architecture"; await mkdir(root,{recursive:true});
  const out=await mkdtemp(`${root}/${label}-`);
  await writeFile(`${out}/evaluation.json`,JSON.stringify({schema:"care-g7-v1",label,git:{head:git(["rev-parse","HEAD"]),status:git(["status","--porcelain"])},sha256,data},null,2)+"\n");
  console.log(`[G7] ${label}: ${out}/evaluation.json`);
}
