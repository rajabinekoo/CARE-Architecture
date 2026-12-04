#!/usr/bin/env bash
set -euo pipefail

echo "[1/4] Installing dependencies (skip if node_modules already exists)"
if [ ! -d node_modules ]; then
  npm install
fi

echo "[2/4] Building contracts"
npx hardhat build

echo "[3/4] Running architectural conformance tests and preliminary core-v2 evaluation"
npx hardhat test nodejs

echo "[4/4] Generating paper-oriented summaries"
node scripts/summarize.mjs

echo
echo "Done."
echo "Please zip and send the results/revision-v2/ directory."
echo
echo "Key files:"
echo "  results/revision-v2/raw/benchmark-records.json"
echo "  results/revision-v2/raw/environment.json"
echo "  results/revision-v2/derived-comparisons.json"
echo "  results/revision-v2/summary.md"
echo "  results/revision-v2/paper-data/*.csv"
