# CARE v2 — Revision validation plan

Status: planned work, not completed experimental evidence. Companion to [Architecture Specification](ARCHITECTURE_SPECIFICATION.md).

Keep the original submitted source, measurements and model-checking output unchanged. Record the exact commit, compiler and EVM configuration, dependency lockfiles, commands, seeds and data for every new run. Do not mix v1 measurements with v2 measurements without labeling the version and profile.

## 1. Implementation and model gates

| Gate | Deliverable | Acceptance condition |
| --- | --- | --- |
| G1 | Architecture specification | Every role, ownership boundary, trust assumption and evolution operation is defined. |
| G2 | Mathematical model | Explicit domain/RA separation, partial bindings, admission and authorization; each claimed property classified as definition, proposition or transition property. No claim exceeds the specified assumptions. |
| G3 | CARE Solidity v2 | Registration/replacement/deactivation, independent admission and binding, revocation semantics; all supported operations have positive and negative tests; existing valid behavior preserved or explicitly versioned. |
| G4 | TLA+ and conformance | Model actions mapped to executable calls; checked invariants and finite bounds documented; no unexplained model counterexamples or test mismatches; nested calls and failed operations separately covered. |
| G5 | Matched baselines | Functional equivalence table and identical relevant features for cost comparisons; exact source and tests recorded. |
| G5.1 | Baseline validation and fairness | Shared-contract differential traces pass for all three profiles, 12 selected source mutants are detected with unaffected controls passing, and the final experimental fairness protocol is recorded before evaluation. |
| G6 | Application case studies | Hermeneia-derived stateful workflows and a pinned independent subsystem; business regression oracles pass; provenance and license recorded. |
| G7 | Architectural evolution evaluation | Predefined scenarios and metrics collected for applicable architectures with reproducible commands. |
| G8 | Security and migration evaluation | Trust assumptions, positive/negative controls, state preservation, compatible rollback and failed migration recovery assessed; residual limitations reported. |
| G9 | Performance and lifecycle evaluation | Relevant benchmark suites rerun for final profiles; raw observations, formulas, uncertainty and sensitivity assumptions documented. |
| G10 | Evidence audit | Every reviewer request mapped to precise evidence or a justified limitation; verification matrix complete; no unsupported claims. |

Only after G10 should the manuscript and response letter be finalized. A gate is not passed because this plan exists.

## 2. Initial test obligations for the next implementation

- C01: distinct global, domain-A and domain-B administrators; user and attacker accounts; reject unauthorized operations and verify unchanged state.
- C02: same capability ID in two domains may return different results; the same module may be admitted independently to both. Admission in A never implies admission in B.
- C03: reject incorrect RA/domain registration, invalid module and unadmitted target; inspect state before and after each rejection.
- C04: atomically bind a batch, reject malformed or duplicate entries and preserve old mappings; enforce unbind/revocation constraints for modules with multiple active bindings.
- C05: replace/deactivate A's authority; B's active authority, admissions and bindings remain unchanged; old A is inactive through RK.
- C06: execute with a stable RK identity, expected sender/value semantics, correct payload and result; distinguish nested external caller context. Exercise selector restriction separately if enabled.
- C07: compare allowed and rejected shared-data writes; prove by tests that ordinary unauthorized callers cannot mutate protected state through the documented interfaces, not that arbitrary delegated code is safe.
- C08: record from authorized EM/RK and direct SA paths; exercise emitter rejection, handled failure and transaction-critical failure according to the policy.
- C09: generate reproducible stateful traces of admission, registration, binding, replacement, deactivation, execution and failed operations. Compare the abstract oracle with Solidity state after each transaction; store seeds and minimize any failing trace.
- C10: run nested-call traces and compare expected application state effects separately from routing locality; retain adversarial registered-module cases as demonstrations of trust limitations.
- C11: compare base versus integrity-enhanced profiles; reject a target absent from the global approval policy and test code-integrity assumptions; measure added setup, approval and execution overhead. Do not treat approval as proof of behavior.

## 3. Case-study scenario catalogue

The Hermeneia snapshot is an existing author-developed application, not an independent deployment study. Use pinned business behavior and tests as an oracle before refactoring. Run comparable scenarios from equivalent initial state. Record target changes and expected write sets before each experiment.

| Scenario | Primary operation | Required observations |
| --- | --- | --- |
| S01 | Add a capability | Existing operations unchanged; code/configuration and authority scope |
| S02 | Add a domain | Existing identifiers and results unchanged; incremental setup cost |
| S03 | Reuse capability identifier across domains | Correct independent resolution; identifier handling in baselines |
| S04 | Replace a stateful issuance/marketplace EM | Existing records, balances, permissions and replay semantics preserved |
| S05 | Replace resolution policy/RA for one domain | Other domain configuration and execution unaffected under trust assumptions |
| S06 | Evolve a service | Interface, state, links and affected callers documented |
| S07 | Evolve a shared-data schema | Version compatibility, expected transformed data and recovery requirements |
| S08 | Change observation destination | Direct and delegated observations; required reference/permission updates |
| S09 | Interleave updates from distinct administrators | Execute both transaction orders; compare untouched mappings, authorization and regression outcomes |
| S10 | Reject an incompatible or failed activation | Prior binding and declared business state preserved; atomicity |
| S11 | Restore compatible prior module | Distinguish binding rollback from reversal of committed data changes |
| S12 | Interrupt and recover multi-transaction relinking/migration | Track progress, service availability policy, permissions, replay state and final validation |

Use a meaningful subset in the independent open-source study where its real workflows support the scenario; do not invent operations just to force the same count. Exact workload and measurement protocol will be frozen before data collection.

## 4. Measurement definitions to refine before experiments

| Metric | Measurement rule |
| --- | --- |
| Change set | Unique source files and distinct logical responsibilities modified for one specified change; report generated code separately. |
| Deployment scope | Unique deployed contracts added/replaced; distinguish new implementation from replacement of a persistent owner. |
| Configuration write set | Unique named configuration entries changed; report expected and unexpected entries separately, including metadata. |
| Administrative scope | Distinct independent authorization principals whose approval is required; report required transactions separately. |
| Permission churn | Unique pre-existing permissions or links that must change to complete the operation. |
| Dependency coupling | Directed logical role and contract dependency edges, categorized by type; compare both levels and disclose co-location. |
| Unintended configuration changes | Count of changed entries outside the predefined allowed write set. Report denominator if using a rate; no division by zero. |
| Regression impact | Unexpected outcomes among a fixed set of unrelated pre/post business regression checks; report count and tested denominator. |
| State preservation | Number of specified postconditions satisfied / evaluated, plus explicit failures; intentional state transformations use their own oracle. |
| Recovery | Whether a defined compatible configuration and application invariants are restored after each injected failure; record required operations and residual effects. |
| Gas | Receipt gasUsed per transaction; sum of all required setup/update/migration transactions; keep gas separate from monetary price. |

These are architectural/evolution proxies, not direct measurements of developer time, long-term productivity or security of all applications. Do not compare unequal task definitions or count architectural labels alone as evidence of improvement.

## 5. Lifecycle calculation

For each equivalent profile and workload, calculate setup cost plus the sum of invocation, upgrade, governance/approval and required migration costs. Count costs once, not both in setup and in upgrade. Include deployment of replacement code when relevant to the defined scenario. For a fixed workload and replacement size, use the measured difference in per-invocation and per-upgrade costs to derive the break-even boundary; include setup differences and handle zero/negative upgrade savings or execution premium explicitly. Vary workload mix, domain count, batch size and event frequency. If using a monetary model, state gas-price assumptions; measured gas by itself is not a forecast of fees.

## 6. Reviewer traceability

| Request | Primary evidence |
| --- | --- |
| R1: EM/domain conformance | G2–G4; C02–C04; revised admission definition and IR5 mapping |
| R1: simpler domain-keyed registry | G5, G7, G9; matched domain and authority scopes |
| R1: proof status | G2, G4; explicit assumptions and proposition derivations |
| R1: presentation/references | Final manuscript audit, inspect rendered sequence listing, assess suggested sources for actual relevance |
| R2.1: novelty | G2, G5, G7; comparison of actual mechanisms and change scope |
| R2.2: architecture quality | G6–G7; S01–S09 and structural metrics |
| R2.3: model/code correspondence | G3–G4; C09–C10 and action-to-code matrix |
| R2.4: lifecycle cost | G9; scenario-derived lifecycle and break-even analysis |
| R2.5: delegated security | G8–G9; C10–C11 and explicit trust boundary |
| R2.6: stateful upgrade | G6, G8; S04, S07, S10–S12 |
| R2.7: baseline equivalence | G5, G9; feature parity and documented asymmetries |
| R2.8: cross-domain independence | G4, G7; C05, C09–C10; S03, S05, S09 |
| R2.9: real-world evaluation | G6–G7; Hermeneia-derived and independent pinned study |
| R2.10: verification matrix | G2–G4, G10; all IR1–IR13 classified by evidence and limitations |
| Editor: reporting and availability | G10; revised artifact and versioned Zenodo record, accurate point-by-point response |

## 7. Immediate next action

Derive a mathematical model from the specification (G2). Freeze the model's domains, roles, permissions, states, transitions and scope of claims before changing contracts. In G3, implement only the agreed core transitions first; optional integrity and application-specific migration policies remain distinct. Update formal and executable checks together when their common contract changes.

### G6 staged application gate

G6a introduces the Hermeneia-derived full six-role realization and the matched routing controls, with selected business regression tests. See [Hermeneia case study](HERMENEIA_CASE_STUDY.md). SS and OH are physical independent contracts; the stateful profiles keep both for fair routing comparisons. The original upstream suite, G6a execution evidence and G6b independent pinned subsystem remain explicit requirements; the G6 gate is not closed solely by G6a.

G6b adds an independent pinned Uniswap v2 upstream-core integration; see [Uniswap case study](UNISWAP_CASE_STUDY.md). It deploys published Factory/Pair bytecode and compares runtime hashes rather than replacing the upstream implementation. All matched profiles retain independent SS and OH, with explicit native direct-call observation boundaries. U01–U04 cover liquidity, swaps, compatible workflow upgrades, atomic failure and observation. The gate requires actual successful execution and evidence audit; the upstream test suite remains separately scoped.

### G7 — measured architectural evolution

See [architectural evaluation protocol](ARCHITECTURAL_EVALUATION.md). Matched S01/S02/S03/S09 routing changes and S04/S08 application changes record exact net observed configuration deltas and actual transaction/deployment scope. A native S05 policy adapter demonstrates independently replaceable resolution on a live Uniswap pool; this is not a matched-cost comparison with profiles that lack the extension point. Separate synthetic one-role-at-a-time placement controls preserve authorization and workload semantics; the full application studies retain all six roles. Source-import coupling is a distinct, limited metric. S06/S07/S10–S12 security/migration tasks remain G8 work. Execution and evidence review are required before the gate is closed.

### G8 — security and upgrade safety

See [security and upgrade protocol](SECURITY_AND_UPGRADE.md). C11 adds an optional exact-runtime-code approval adapter with separate reviewer, measured overhead, changed-code fault injection and an approved-malicious-code control. S06/S07/S10/S12 use a bounded, separate staged data-owner migration fixture; S11 verifies compatible EM rollback after committed transactions in both G6 case studies for all three matched profiles. No generic migration or security proof is claimed. G8 requires the successful check, complete regression suite and evidence review. Original application owner migration and upstream standalone suites remain separately scoped.

### G9 — final controlled performance and lifecycle measurements

See [performance and lifecycle protocol](PERFORMANCE_LIFECYCLE.md). Predeclared fresh fixtures measure matched routing scale, batch cardinality, stateful workload stages, complete application setup/upgrade/recovery and bounded migration scaling. The optional integrity policy and migration fixture are reported separately. Receipt-derived medians/ranges and exact integer break-even sensitivity retain all samples and distinguish measured paths from hypothetical workloads. Run on a clean committed source, retain all three raw reports and the analysis; successful execution and evidence audit are required. No historical results are modified.

### G10 — final evidence audit

See [final evidence audit](FINAL_EVIDENCE_AUDIT.md) and [frozen G9 inputs](G9_FROZEN_INPUTS.json). The offline audit of historical reports is distinct from a single-commit reproduction. `python3 scripts/run-g10-audit.py /path/to/tla2tools.jar` requires the original measured source and actual lockfile, captures fresh formal/regression/mutation/evolution/performance evidence, independently checks selected payloads and sensitivity arithmetic, and packages selected evidence with exact source snapshots. A successful manifest is required before finalizing manuscript claims; upstream standalone tests, rendered manuscript review and publication/license/DOI checks remain explicit separate obligations.
