import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";

export async function writeSecurityEvidence(label: string, rows: unknown) {
  async function files(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true });
    return (await Promise.all(entries.map(e => e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))).flat();
  }
  const paths = [...await files("contracts"), ...await files("test"), "hardhat.config.ts", "package.json", "pnpm-lock.yaml", "docs/revision/SECURITY_AND_UPGRADE.md"].sort();
  const sha256 = Object.fromEntries(await Promise.all(paths.map(async p => [p, createHash("sha256").update(await readFile(p)).digest("hex")])));
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const root = "results/revision-v2/security";
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(`${root}/${label}-`);
  await writeFile(`${dir}/evaluation.json`, JSON.stringify({ schema: "care-g8-v1", label, git: { head: git(["rev-parse", "HEAD"]), status: git(["status", "--porcelain"]) }, sha256, rows }, (_, value) => typeof value === "bigint" ? value.toString() : value, 2) + "\n");
  console.log(`[G8] ${label}: ${dir}/evaluation.json`);
}
