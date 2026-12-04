# CARE Architecture — reproducible research artifact

CARE (Capability-Aware Resolution Architecture) is a responsibility-oriented architecture for modular and upgradeable smart contracts. The reference implementation separates domain-scoped resolution from execution and separates ownership of application state, services and observations.

This is a research artifact, not a production-ready or security-certified framework.

## Architecture

| Role | Responsibility |
| --- | --- |
| RK — Runtime Kernel | Stable entry point, global configuration and execution coordination |
| RA — Resolution Authority | Domain-specific admission, capability bindings and target resolution |
| EM — Execution Module | Application workflows executed by RK using `delegatecall` |
| SS — Shared Architectural State | Shared datasets and their access/integrity rules |
| SA — Shared Architectural Services | Reusable business operations and service-private state |
| OH — Observation Hub | Authorized producers and observation records |

A client supplies a domain, capability and payload. RK resolves the active RA, obtains an admitted target and executes its code. RA does not call the EM. A delegated EM is trusted code executing in RK's context, not an isolated sandbox. Domain-level admission is independent; the same module may be admitted in more than one authority.

## Evaluation profiles

| Profile | Purpose |
| --- | --- |
| `domain-keyed` | Dispatcher and shared domain-keyed table in one contract |
| `hierarchical-shared` | Dispatcher with a separate, shared domain-keyed registry |
| `care-v2` | RK with independently deployed RAs |
| `care-integrity` | Optional code-hash checking adapter; separately evaluated |
| Direct, EIP-2535 Diamond, DiamondCore | Legacy reference/control experiments, not matched domain-governance baselines |

The matched profiles have the same application modules and common governance semantics. Hermeneia is an author-developed application adaptation; Uniswap uses the published `@uniswap/v2-core@1.0.1` Factory and Pair as upstream services. Both applications retain independent SS and OH. The Uniswap wrapper does not replace the complete upstream router or observe direct Pair calls through its application OH.

## 1. Prerequisites

Use a Unix-like environment with Bash, Git, Python 3, Node.js, pnpm and Java. For the measured G10 run the versions were:

| Tool | Measured version |
| --- | --- |
| Node.js | 26.13.1 |
| pnpm | 12.26.0 |
| Java | OpenJDK 27.0.1.1 |
| Hardhat | 3.9.0 |
| Solidity | 0.8.28, Cancun compiler target, optimizer enabled (200 runs) |
| TypeScript / Viem | 6.0.3 / 2.52.2 |
| OpenZeppelin / Uniswap v2 core | 5.4.0 / 1.0.1 |

Obtain the TLC `tla2tools.jar` (the measured jar SHA-256 is in the evidence manifest). Use its real path in the commands below. The compiler target is not a claim that the simulated network uses the same hardfork. For exact reproduction, preserve the toolchain and the committed lockfile; do not run `npm install` or regenerate the lockfile. Install dependencies before G10, because the audit requires `node_modules/` to exist at entry.

```bash
git clone https://github.com/rajabinekoo/CARE-Architecture.git
cd CARE-Architecture
# Check out the actual revision commit or release containing G1–G10.
pnpm install --frozen-lockfile
pnpm run check
```

The measured source snapshot in the delivered G10 evidence is commit `c05fe41c08bdb82a17e84949477439dcd4f2a803`. Later documentation and plotting-only commits are not the measured commit. The original bundle remains the evidence of that run. Use the actual Git repository for a new G10 run; the extracted `source/` directory alone is not a Git checkout. Never amend the frozen input hashes just to bypass a mismatch.

## 2. Recommended: reproduce the complete revision (G10)

Commit all intentional changes. Move downloaded patches and external archives outside the repository. `git status --porcelain` must print nothing; generated results and `.venv` are ignored. Keep all previous result folders.

```bash
git status --porcelain
python3 scripts/run-g10-audit.py /opt/tla2tools.jar
```

To additionally verify the pinned original Hermeneia archive:

```bash
python3 scripts/run-g10-audit.py /opt/tla2tools.jar \
  --hermeneia-archive /absolute/path/Hermeneia-Protocol-main.zip
```

The runner verifies all 91 frozen G9 inputs, installs frozen dependencies, performs a clean build and type check, runs bounded TLC smoke/full checks, the 92-test regression suite, selected mutation tests, source dependency analysis, the 166-test performance suite (including 135 experimental fixtures), and G9 analysis. It checks provenance, arithmetic, frame conditions and result completeness. The final archive includes the exact selected reports, logs, source and manifest. It excludes `.env`, `.git` and `node_modules`.

On success, the runner prints the actual output location:

```text
[G10] PASS: results/revision-v2/audit/g10-.../manifest.json
[G10] SEND THIS ZIP: .../g10-evidence.zip
```

The manifest status must be `passed-local-reproduction`. A failed stage emits `INCOMPLETE`; inspect its manifest and log, correct the failure and rerun. Do not mix reports from different commits or failed runs. Locate archives using `find results/revision-v2/audit -name g10-evidence.zip -print`, then select the successful run explicitly (do not pick the newest file blindly).

## 3. Run selected experiments separately (development)

These commands are useful for diagnosis, but are not a substitute for the single-commit G10 bundle.

```bash
pnpm run check
bash scripts/run-formal-v2.sh /opt/tla2tools.jar smoke
bash scripts/run-formal-v2.sh /opt/tla2tools.jar full

pnpm exec hardhat test nodejs \
  test/Architecture.test.ts test/Security.test.ts test/CoreV2.test.ts \
  test/ModelConformance.test.ts test/MatchedBaselines.test.ts \
  test/BaselineDifferential.test.ts test/HermeneiaCaseStudy.test.ts \
  test/UniswapCaseStudy.test.ts test/ArchitecturalEvolution.test.ts \
  test/ConcernPlacement.test.ts test/SecurityUpgrade.test.ts

node scripts/run-g51-mutations.mjs
node scripts/g7-source-coupling.mjs
```

For G9 alone, use Bash, a clean committed source tree and a new analysis directory. Run the entire group and take the report paths from this invocation only:

```bash
set -euo pipefail
log=$(mktemp /tmp/care-g9.XXXXXX)
CARE_G9=1 pnpm exec hardhat test nodejs \
  test/LifecycleBenchmark.test.ts \
  test/HermeneiaCaseStudy.test.ts \
  test/UniswapCaseStudy.test.ts 2>&1 | tee "$log"
node scripts/g9-analyze.mjs \
  "$(awk '/^\[G9\] core:/{print $NF}' "$log")" \
  "$(awk '/^\[G9\] hermeneia:/{print $NF}' "$log")" \
  "$(awk '/^\[G9\] uniswap:/{print $NF}' "$log")" \
  "$(mktemp -d results/revision-v2/performance/analysis-XXXXXX)"
```

The G9 output must contain `166 passing`. The analysis directory contains `analysis.json` and `summary.csv`. If the analyzer rejects the run, do not edit the data or skip its checks.

## 4. Generate the revision figures (no blockchain rerun)

All new publication figures are generated from one successful G10 evidence ZIP. The generator verifies source/evidence SHA-256 digests and checks the selected analysis provenance. It does not choose reports by timestamp or glob across historical runs. It can run independently of Node, Hardhat and Java.

Install Graphviz (`dot` on PATH) with your system package manager, then create a Python environment:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install matplotlib==3.10.8
dot -V
python scripts/generate-revision-figures.py /absolute/path/g10-evidence.zip \
  --out results/revision-v2/figures
```

Use a new/empty output directory. The supplied figures were generated with Matplotlib 3.10.8 and Graphviz 2.42.4; rendering metadata/fonts can vary across platforms. The measured values are taken from the same manifest-selected dataset regardless of graphics engine. The generator produces:

- Vector PDF (LaTeX), editable SVG and 300-dpi PNG for each figure.
- Graphviz DOT sources for component and flow diagrams; the sequence-lane diagram uses Matplotlib.
- `FIGURES.md` and `figure-catalog.json` with stable asset IDs, source, caption and scope.
- `analysis.json`, `summary.csv`, `evidence-manifest.json`, and `SHA256SUMS` for provenance and verification.

Copy the selected PDF assets into the manuscript's figure directory. Figure IDs (`Axx`, `Exx`) are asset names, not manuscript numbering. For example:

```latex
\includegraphics[width=\linewidth]{figures/A02-matched-baselines.pdf}
```

Statistical figures use the median of three fresh fixtures; whiskers show the observed minimum and maximum, **not** confidence intervals. G7/G8 single-trace figures are identified separately. Lifecycle break-even is an analytic calculation, not a measurement of thousands of repeated upgrades. The exact final values are in the selected G10 analysis, not the earlier G9 pilot.

## 5. Output map

| Path under `results/revision-v2/` | Contents |
| --- | --- |
| `formal/{smoke,full}-*/` | TLC model/config snapshot, metadata, logs |
| `baselines/pilot-*/gas.json` | G5 engineering pilot (not final performance data) |
| `baseline-validation/differential-*/differential.json` | 3,180 matched profile-operation checks |
| `baseline-validation/mutation-*/mutations.json` | 12 selected source mutations, witnesses and logs |
| `case-studies/*/regression.json` | Hermeneia / Uniswap application scenarios |
| `architecture/*/evaluation.json` | Evolution, concern placement and source imports |
| `security/*/evaluation.json` | Integrity, migration and rollback checks |
| `performance/{core,hermeneia,uniswap}-*/measurements.json` | 135 final-run fixtures in three reports |
| `audit/g10-*/analysis/{analysis.json,summary.csv}` | Selected final statistics and lifecycle model |
| `audit/g10-*/manifest.json` | Run status, toolchain, selected paths and hashes |
| `audit/g10-*/g10-evidence.zip` | Successful run's portable evidence bundle |
| `figures/` | Generated revision figures and provenance catalog |

The successful supplied G10 run records 4,746 unique G9 transaction receipts, 45 statistical groups, 396 sensitivity conditions and 1,496 feasible lifecycle grid evaluations. Smoke TLC explored 162 distinct states; full TLC explored 34,992. These are bounded configuration-model results, not a proof of all Solidity behaviors.

## 6. Legacy reference evaluation

`run-evaluation.sh`, `test/AcademicEvaluation.test.ts`, `scripts/summarize.mjs` and `scripts/generate-paper-figures.py` are the earlier harness. They are retained for continuity and separate reference comparisons with Direct and selector-based controls; they are not the G10 matched lifecycle protocol. Do not mix their data into the G10 charts. To run the earlier harness without modifying the frozen lockfile:

```bash
pnpm exec hardhat test nodejs test/AcademicEvaluation.test.ts
node scripts/summarize.mjs
CARE_PAPER_DATA_DIR=results/revision-v2/paper-data \
CARE_FIGURES_DIR=results/revision-v2/legacy-figures \
  python scripts/generate-paper-figures.py
```

The earlier plotting script produces the original three reference figures (runtime workload, domain growth and evolution sensitivity). The optional `legacy-reference/` folder in the delivered figure archive was regenerated separately from the original submitted v1 CSVs, with provenance and those input CSVs included. It is not produced by the new G10 figure generator. The original submitted artifact and earlier results remain historical, not G10 reproduction outputs.

## 7. Specification and evidence

| Stage | Documentation |
| --- | --- |
| G1–G2 | [Architecture specification](docs/revision/ARCHITECTURE_SPECIFICATION.md), [Mathematical model](docs/revision/MATHEMATICAL_MODEL.md) |
| G3–G4 | [Core implementation](docs/revision/CORE_IMPLEMENTATION.md), [Formal conformance](docs/revision/FORMAL_CONFORMANCE.md) |
| G5–G5.1 | [Matched baselines](docs/revision/MATCHED_BASELINES.md), [Baseline validation](docs/revision/BASELINE_VALIDATION.md) |
| G6 | [Hermeneia](docs/revision/HERMENEIA_CASE_STUDY.md), [Uniswap](docs/revision/UNISWAP_CASE_STUDY.md) |
| G7 | [Architectural evaluation](docs/revision/ARCHITECTURAL_EVALUATION.md) |
| G8 | [Security and upgrade safety](docs/revision/SECURITY_AND_UPGRADE.md) |
| G9 | [Performance and lifecycle](docs/revision/PERFORMANCE_LIFECYCLE.md) |
| G10 | [Final evidence audit and verification matrix](docs/revision/FINAL_EVIDENCE_AUDIT.md), [Validation plan](docs/revision/VALIDATION_PLAN.md) |

The G10 protocol document contains historical audit notes. The successful run manifest, rather than those pre-run status notes, establishes the final reproduction result.

## Limitations and licensing

- Local reproduction is not independent external replication. Bounded TLC, model-derived tests and selected mutations do not establish universal security or complete model-to-EVM equivalence.
- `delegatecall` requires trusted modules; code-hash approval checks identity, not behavioral safety. The global administrator remains trusted. Ordinary OH errors are handled; resource exhaustion is not guaranteed harmless.
- Migration experiments use a limited enumerable fixture, not a generic arbitrary-storage migrator or a complete migration of Hermeneia or Uniswap.
- Hermeneia and Uniswap integration tests do not replace their standalone upstream test suites. Their existing licenses and provenance remain applicable. See [Hermeneia provenance](contracts/case-studies/hermeneia/PROVENANCE.json), its [AGPL license](contracts/case-studies/hermeneia/LICENSE), and the Uniswap case-study document (GPL upstream package).
- The reference CARE code is MIT-licensed; see [LICENSE](LICENSE). Do not apply a blanket MIT label to third-party code or imply publication/license clearance before checking distribution terms.

Use the citation metadata in [CITATION.cff](CITATION.cff), and cite the exact released artifact version/DOI when available. Do not cite this README as a new DOI or claim that the manuscript has been accepted.
