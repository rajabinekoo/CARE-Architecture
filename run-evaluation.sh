#!/usr/bin/env bash
set -euo pipefail

echo "[1/4] Installing dependencies (skip if node_modules already exists)"
if [ ! -d node_modules ]; then
  npm install
fi

echo "[2/4] Building contracts"
npx hardhat build

echo "[3/4] Running architectural conformance tests and v2.1 academic evaluation"
npx hardhat test nodejs

echo "[4/4] Generating paper-oriented summaries"
node scripts/summarize.mjs

echo
echo "Done."
echo "Please zip and send the entire results/ directory."
echo
echo "Key files:"
echo "  results/raw/benchmark-records.json"
echo "  results/raw/environment.json"
echo "  results/derived-comparisons.json"
echo "  results/summary.md"
echo "  results/paper-data/*.csv"
