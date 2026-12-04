set -o pipefail

G9_LOG=$(mktemp /tmp/care-g9.XXXXXX)

CARE_G9=1 npx hardhat test nodejs \
  test/LifecycleBenchmark.test.ts \
  test/HermeneiaCaseStudy.test.ts \
  test/UniswapCaseStudy.test.ts \
  2>&1 | tee "$G9_LOG"

node scripts/g9-analyze.mjs \
  "$(awk '/^\[G9\] core:/{print $NF}' "$G9_LOG")" \
  "$(awk '/^\[G9\] hermeneia:/{print $NF}' "$G9_LOG")" \
  "$(awk '/^\[G9\] uniswap:/{print $NF}' "$G9_LOG")" \
  results/revision-v2/performance/analysis-02