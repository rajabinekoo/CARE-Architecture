# G10 — Final evidence audit and reproducibility gate

**Status:** Historical evidence audit completed on the supplied results and reconstructed source; final single-commit local reproduction is still required. This is not a release certification, a new performance claim, or a completed response to the reviewers.

## 1. Audited inputs and provenance

- Historical archive: `revision-v2(1).zip` (SHA-256 `e744d7160987683745091821e4c35cd8b8012e7b1a5530c4c2708e03dbf4f218`), containing 84 JSON files, including repeated runs and preliminary reports. Select reports explicitly; do not aggregate repeats of the regression suite as independent experiments.
- Final G9 historical measured head: `15d18b4cb3e731518592d6042113eaee6d158549`, clean work tree in all three reports. Exact frozen input hashes are in `G9_FROZEN_INPUTS.json` (91 entries).
- Reconstructed source: original `CARE-Architecture-1.0.0.zip` plus all delivered G1–G9 patches, including the G3/G7 type fixes and G9 gas-limit correction. 90/91 G9 input hashes match the reconstructed files. The only difference is the local regenerated `pnpm-lock.yaml`, unavailable in the reconstruction. Do not copy the old lockfile over the user's actual measured lockfile. The runner requires all 91 original input hashes to match before starting.
- Historical G4 formal source and both configurations match the reconstructed bytes; TLC log and metadata record successful bounded exploration (smoke: 23,491 generated, 162 distinct, depth 9; full: 17,670,961 generated, 34,992 distinct, depth 12; both queues empty). TLC 2.19 was reported. This is a finite model result, not a bytecode proof. The final rerun records its own jar/version and counts; do not require identical generated-state or depth statistics across tool versions or exploration orders.
- Original Hermeneia archive SHA-256 and all 20 listed upstream files were independently matched to `contracts/case-studies/hermeneia/PROVENANCE.json`. This verifies the supplied snapshot, not remote Git history or full functional parity. The adapted application maintains physically separate SS and OH. The independent Uniswap study uses the published core package; its direct native execution remains outside application OH.

### Historical report selection (relative to `results/revision-v2/`)

| Evidence | Selected report |
| --- | --- |
| G4 bounded model | `formal/smoke-QJuI4hwq/tlc.txt`, `formal/full-qtzQbWo6/tlc.txt` |
| G5 pilot | `baselines/pilot-wMQ4fp/gas.json` |
| G5.1 differential | `baseline-validation/differential-D1LNKL/differential.json` |
| G5.1 selected faults | `baseline-validation/mutation-pfJcKj/mutations.json` |
| G6 regression | `case-studies/hermeneia-2Sps2f/regression.json`, `case-studies/uniswap-qQmRdx/regression.json` |
| G7 routing/placement | `architecture/routing-evolution-vm9QQu/evaluation.json`, `architecture/concern-placement-O7EALx/evaluation.json` |
| G7 source imports | `architecture/source-coupling-RHNdg0/evaluation.json` |
| G7 applications | `architecture/hermeneia-evolution-XnCfQU/evaluation.json`, `architecture/uniswap-evolution-vxuYk5/evaluation.json` |
| G8 integrity and migration | `security/integrity-and-migration-RqTLMU/evaluation.json` |
| G8 applications | `security/hermeneia-rollback-O6DZ5L/evaluation.json`, `security/uniswap-rollback-w5BTbX/evaluation.json` |
| G9 final | `performance/core-pobYUv/measurements.json`, `performance/hermeneia-BsOM6z/measurements.json`, `performance/uniswap-Ne8WrC/measurements.json`, `performance/analysis-02/{analysis.json,summary.csv}` |

These are historical, not a single-commit set. Some older report hashes and work-tree status differ from the final source, as expected from later code/test/dependency additions. Keep the originals and the failed G9 run; do not relabel them as newly reproduced evidence.

The offline checks in `scripts/run-g10-audit.py` were exercised on this selection: 15 differential traces (3,180 profile-operation checks), 12 selected mutants killed, 24 matched application scenario checks, 42 snapshot deltas, 72 receipt-cost groups (173 receipt references, not necessarily distinct across groups), 135 G9 fixtures and 4,746 distinct G9 receipt hashes. All selected checks passed. G9 was reanalyzed using the original analyzer: the CSV was byte-identical and the JSON was equal except input path strings. An independent Python implementation checked 850 statistical summaries including calldata diagnostics, 396 sensitivity conditions and 1,496 feasible scenario totals. The 1,496 figure excludes infeasible combinations; 1,980 is the unconstrained Cartesian maximum, not the observed count. The prior 480 refers to gas summaries only, not the combined count. No EVM replay or external receipt authentication is implied by these file checks.

## 2. Implementation requirement verification matrix

Evidence types: **D** = definition/structural constraint; **P** = manual derivation under specified assumptions; **F** = bounded TLC configuration-model evidence; **T** = implementation test; **A** = measured application/evolution evidence; **N** = negative control or limitation. The formal model does not cover every role. All rows describe scoped evidence, not universal proofs.

| IR | Requirement | Model/argument | Executable and measured evidence | Scope / limit |
| --- | --- | --- | --- | --- |
| IR1 | Identifiable responsibility owners | D1/DP1 (D) | G6 H01–H04/U01–U04; G7 role-owner mapping (A) | Logical ownership vs physical instances; several instances per role are allowed. |
| IR2 | RK coordination, RA resolution, EM application behavior | D1–D4/DP2 (D) | `RuntimeKernel`, `ResolutionAuthority`; C02/C06/C10; G6 role deployments (T/A) | Delegated code remains trusted; capability label is not a selector sandbox. |
| IR3 | Active RA declares its registered domain | WF1/P1/P2 (P/F) | `RegisteredAuthorityMatchesDomain`; C03/C05/C09 (T) | Valid interface/immutable declaration assumptions; malicious alternate RA not proved. |
| IR4 | Partial single-valued effective resolution | D4/P2 (D/P/F) | `EffectiveResolutionIsAdmitted`, C02/C09; G5.1 traces (T) | Single-valued by type; actual target behavior is outside the definition. |
| IR5 | Local admission and compatible selected capability | WF2/WF3/P1/P2 (P/F) | `BindingRequiresLocalAdmission`, `ReferenceCountsExact`; C02–C04/C09; H02/U02 (T/A) | Admission consistency enforced; semantic/interface compatibility validated for tested tasks only. Same module may be admitted independently to multiple RAs. |
| IR6 | Data owner, read and write policies separate | D1/D6/DP3 (D) | C07, H01/H03, U01/U03, G7 SS control, G8 SS migration (T/A) | G4 model excludes dataset state; no isolation from arbitrary trusted delegated code. |
| IR7 | Independently owned SA lifecycle | D1/D6/DP4 (D) | G6 Collection and Uniswap services; G7 SA control; G8 S06 migration fixture (A/T) | Actual G6 services are not fully migrated; dependencies remain. |
| IR8 | Explicit observation ownership and failure policy | D6/D7/DP5 (D) | C08, H03/H04, U03/U04, G7 S08 (T/A) | Ordinary handled revert tested; not arbitrary exhaustion/callback isolation; direct unmodified Uniswap only has native logs. No new TLC proof of OH. |
| IR9 | Local rebind affects intended capability/local metadata | D5/P3/P6 (P/F) | G4 frame assertions, C04/C09; G5.1 differential and mutants; G7 S01/S03-local-replacement/S09 (T/A) | Net observed snapshot delta, not opcode write trace; same logical locality in matched baselines. |
| IR10 | Authorized configuration mutation | D2/D5/P4 (P/F) | Unauthorized/rejected transition assertions; C01/C03/C07/C08/C09; G8 C11 (T/N) | Direct call permissions under trusted governance/EM; not protection from malicious approved code. |
| IR11 | Distinct global activation/local administration and defined replacement scope | D2/D5/P4/P5/P6 (P/F) | C01/C05/C09; G7 S05 policy adapter and S09 orders (T/A) | Replacement is pointer switch; old configuration remains, readiness is external. Native adapter not a matched-cost task. |
| IR12 | Explicit delegated identity and trust boundary | D7/P8 (conditional P) | C06/C10, G8 C11 code drift and trust-boundary counterexamples (T/N) | Code approval is not proof of safe behavior; trusted global root may replace the policy. |
| IR13 | Compatible evolution preserves declared invariants/identity permissions | D7/P8 (conditional P) | H02/U02, G7 S04/S08, G8 S06/S07/S10–S12, G9 migration fixture (T/A) | Tested compatible versions and bounded transformations only; rollback does not undo committed transactions. |

P7 (acyclicity) follows from the restricted normal logical dependency relation and its rank assignment. Do not infer acyclicity of runtime calls, callbacks, management, or all physical contract dependencies. G7 file-level import analysis is separate. The G6 Hermeneia observation implementation includes a documented OH-to-SS read; preserve this actual edge when reconciling the normal dependency profile in the manuscript. The model's general restrictions and any permitted application-specific extensions must be stated rather than pretending all realized edges are identical to the minimal DAG. For the documented read-only extension alone, define N_ext as a subset of the base allowed edge set union (O × S), and assign ranks K=0, A=M=1, H=2, O=3, S=4. Each allowed edge strictly increases rank, including O→S, so this extended normal relation is also acyclic. This is a manual rank argument, not a TLC or runtime-call property; it does not authorize OH writes or cover additional unmodeled dependencies.

The original validation plan uses S03 for identifier reuse; G7 reports also use `S03-local-replacement` for a distinct replacement task. Retain the literal report label and cite C02/G5 for identifier reuse, not an ambiguous single S03 name.

## 3. Reviewer traceability (working matrix)

This matrix uses the request labels in `VALIDATION_PLAN.md`, not a verbatim copy of the reviewer letter. Check against the original editorial message before writing the point-by-point response; the full letter was not available during this audit.

| Request | Evidence / manuscript action | Required qualification |
| --- | --- | --- |
| R1 EM/domain correspondence | G2 local admission relation, G3 source, G4 C02–C04 and IR5 | No exclusive global EM membership; capability compatibility remains an application obligation. |
| R1 simpler domain-keyed registry | G5 common contract, G5.1 differential/mutation; G7 locality and G9 cost | Both controls realize domain-scoped logical routing. CARE separates resolver ownership/lifecycle; not a claim that domain-keying itself is novel. |
| R1 proof status | G2 P1–P8, G4 formal scope and IR matrix | Distinguish definitions, conditional/manual derivations and finite model checking. |
| R1 presentation/references | Inspect final rendered sequence listing, cross-references, terminology and relevance of suggested literature | Pending final manuscript; cite only relevant sources. |
| R2.1 novelty | G5 profiles; G7 S05, physical ownership; G9 trade-offs | A hierarchical router with one independently deployed RA per domain is routing-equivalent to CARE; distinguish full responsibility architecture. |
| R2.2 engineering quality | G7 S01–S09, source-import graph, role placement, real app changes | Measured proxies, not development hours/productivity; report equal outcomes and overhead. |
| R2.3 model/implementation | G4 bounded model and C09/C10, G5.1 differential traces | Not mechanical refinement proof or EVM model; nested execution is tested separately at depth two. |
| R2.4 lifecycle costs | G9 setup, stage gas, complete upgrade/recovery, sensitivity, migration and integrity costs | Stage costs differ with application state; no throughput claim or unconditional break-even. |
| R2.5 delegatecall/authentication | C01–C10 and G8 C11, optional hash policy, negative controls | Reviewer/global/domain trust; codehash verification is not a sandbox. |
| R2.6 stateful upgrades | G6 H02/U02; G8 schema, interrupted migration, compatible rollback; G9 bounded scaling | Schema migration uses independent fixture, not original deployed protocol state. |
| R2.7 equivalent hierarchy | G5 feature matrix and G5.1 selected faults; G6 common application logic; G9 matched comparisons | S05 is native-only; don't price unsupported features as infinite or zero. |
| R2.8 cross-domain independence | G4 C05/C09/C10 and P3/P6, G7 both serialized orders and live policy replacement | Config locality ≠ arbitrary business-state or execution isolation. |
| R2.9 existing applications | G6 Hermeneia-derived and pinned Uniswap upstream-core integration; G7–G9 | Author-developed first case, independent upstream code second; wrapper is author-designed, not independent external deployment. |
| R2.10 verification matrix | IR1–IR13 above, G2/G4 traceability | Mark formal exclusions and tested-only obligations; don't mark all IRs formally proved. |
| Editor reporting/data | Final evidence bundle, release manifest and manuscript/response review | Zenodo version/DOI, rendered manuscript, and final response remain pending. |

## 4. Claims to retain, qualify, or reject

| Claim | Disposition |
| --- | --- |
| All modeled reachable configurations satisfy the five invariants for the stated bounds | Retain with model/config/queue/count details, and distinguish transition assertions. |
| Matched configurations have local updates in tested scenarios | Retain for all three profiles; no exclusive CARE benefit. |
| CARE supports independently replaceable domain resolution policies through an explicit interface | Retain G7 native extension; no claim that competing designs cannot add one. |
| CARE always has lower gas or lower maintenance effort | Reject. Setup grows faster in the tested multi-domain profiles; some update costs lower, routine execution premium vs flat. Metrics are proxies. |
| Resolution gas independent of all system sizes | Qualify: observed constant in tested 1–512 bindings and selected W0 transactions; not a universal bound on arbitrary resolvers. |
| Shared-state and service evolution always preserve application data | Reject universally; retain scoped migration and compatible upgrades only. |
| SS/OH separation ensures protection from malicious delegated modules | Reject; keep both roles independent and show explicit TCB. |
| Independent Uniswap case is a complete CARE migration of Uniswap | Reject: actual published core integrated via a bounded wrapper. |
| Break-even is guaranteed | Reject: conditional algebraic sensitivity; report all/no/upper/lower feasible thresholds and observed stage costs. |

## 5. Final local reproduction (one command)

Apply and commit only G10 documentation and audit script before running. The original measured source and lock must remain unchanged. The runner refuses a dirty work tree, compares the 91 frozen hashes, installs with the frozen lock, cleans generated build/cache files, checks TypeScript and Solidity, records actual installed versions and verifies Hardhat build-info compiler input (format reference: https://hardhat.org/docs/reference/artifacts), reruns smoke/full TLC, 92 ordinary regressions, 12 selected mutation controls, source coupling, 166 G9 tests and analyzes the three newly emitted measurement reports. It does not choose by filename order or favorable gas. It requires the same clean Git head for every fresh JSON and records the actual source digests, model snapshots, logs, analyzer results and artifact SHA-256s. A successful run uses the new G10 commit; the historical G9 measured head is recorded separately and all 91 historical measured inputs must match.

```bash
python3 scripts/run-g10-audit.py /opt/tla2tools.jar
# Optional provenance verification against the original author-supplied snapshot:
# python3 scripts/run-g10-audit.py /opt/tla2tools.jar --hermeneia-archive /absolute/path/Hermeneia-Protocol-main.zip
```

Python 3 standard library only; existing Node/pnpm/Java/Hardhat toolchain required. No contract or existing test changed. The script leaves old outputs unchanged; on failure it writes `failed-or-incomplete` and a log, not a fabricated complete report. If the pinned toolchain cannot install/build or a test fails, preserve that run and resolve the failure before asserting a final gate pass. The fresh output ends with `[G10] SEND THIS ZIP: .../g10-evidence.zip`. Send that ZIP rather than guessing which report is newest. It includes a manifest, exact source/config snapshots (including actual lockfile), selected run evidence, logs and analysis. `.env`, `.git`, dependencies, and transient TLC `states/` are excluded. Review before public distribution: the original repository includes a tracked `.env`, and derived Hermeneia AGPL and upstream Uniswap GPL obligations must be respected. The private audit ZIP is not itself a finalized public release.

Standalone upstream Hermeneia suite was not run here. In a separate extracted original snapshot, with its own locked dependencies and compiler, run `pnpm install --frozen-lockfile`, `pnpm exec hardhat build`, and `pnpm exec hardhat test mocha`, recording exact tool versions, exit status, and logs outside the source tree. No remote deployment or credentials are required for local tests. If the suite cannot run, report that explicitly; do not equate G6 adapted regressions with full upstream parity. The independent upstream Uniswap standalone suite is also outside the integrated regression scope.

## 6. Gate acceptance and remaining publication work

A complete engineering gate needs a successful `passed-local-reproduction` manifest, verification of its ZIP against source and hashes, and a documented decision about the separate upstream suite. The offline checks in this audit are not a new EVM execution. The original reviewer letter and final rendered manuscript are required for final traceability. After reproduction, freeze the selected evidence, reconcile the normal dependency graph with the application-specific OH read edge, produce publication tables/figures from the selected reports, update all manuscript definitions and sequence listings, review license distribution, publish a versioned artifact and record its actual DOI, and prepare the response letter. Do not claim acceptance or a new Zenodo version before those steps occur.
