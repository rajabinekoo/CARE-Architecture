import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import type { Address, Hash, Hex } from "viem";
import type { ChangeReceipt } from "./architectureEvidence.js";

export type G9Receipt = { hash: Hash; gas: string; from: Address; to: Address | null; created: Address | null;
  block: string; timestamp: string; input: Hex; zeroBytes: number; nonzeroBytes: number };
export type Phase = { name: string; receipts: G9Receipt[] };
export type G9Row = { family: string; profile: string; cell: string; repeat: number; phases: Phase[];
  facts: Record<string, unknown> };
export function receiptRow(r: ChangeReceipt, input: Hex, block: bigint, timestamp: bigint): G9Receipt {
  assert.equal(r.status, "success");
  const bytes = Buffer.from(input.slice(2), "hex");
  const zeroBytes = bytes.reduce((n, b) => n + Number(b === 0), 0);
  return { hash: r.transactionHash, gas: r.gasUsed.toString(), from: r.from, to: r.to ?? null,
    created: r.contractAddress ?? null, block: String(block), timestamp: String(timestamp), input,
    zeroBytes, nonzeroBytes: bytes.length - zeroBytes };
}
// All transactions in a phase, including fixture funding and internal CREATE gas
// (already charged in its parent receipt). No receipt counted twice per run.
export function phaseRecorder(height: () => Promise<bigint>, block: (n: bigint) => Promise<G9Receipt[]>) {
  const phases: Phase[] = [];
  async function phase<T>(name: string, action: () => Promise<T>): Promise<T> {
    assert.ok(!phases.some(p => p.name === name), `duplicate phase ${name}`);
    const start = await height();
    const result = await action();
    const end = await height();
    const receipts: G9Receipt[] = [];
    for (let n = start + 1n; n <= end; n++) receipts.push(...await block(n));
    assert.ok(receipts.length > 0, `empty phase ${name}`);
    phases.push({ name, receipts });
    return result;
  }
  return { phase, phases };
}
export async function writeG9(label: string, rows: G9Row[]) {
  assert.ok(rows.length > 0);
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  async function files(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true });
    return (await Promise.all(entries.map(e => e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))).flat();
  }
  const paths = [...await files("contracts"), ...await files("test"), "package.json", "pnpm-lock.yaml", "hardhat.config.ts", "tsconfig.json", "scripts/g9-analyze.mjs", "docs/revision/PERFORMANCE_LIFECYCLE.md"].sort();
  const sha256 = Object.fromEntries(await Promise.all(paths.map(async p => [p, createHash("sha256").update(await readFile(p)).digest("hex")])));
  const root = "results/revision-v2/performance";
  await mkdir(root, { recursive: true });
  const out = await mkdtemp(`${root}/${label}-`);
  await writeFile(`${out}/measurements.json`, JSON.stringify({ schema: "care-g9-v1", label, git: { head: git("rev-parse", "HEAD"), status: git("status", "--porcelain") }, node: process.version,
    compiler: "0.8.28", optimizerRuns: 200, evmVersion: "cancun", sha256, rows }, (_, v) => typeof v === "bigint" ? v.toString() : v, 2) + "\n");
  console.log(`[G9] ${label}: ${rows.length} independent fixtures; ${out}/measurements.json`);
}
