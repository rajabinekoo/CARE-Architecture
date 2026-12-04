# G5.1 — Baseline validation and experimental fairness

Status: protocol and tests; results must be generated from the commands below. This gate extends G5 without changing the production contracts, formal models, or prior measurements. It responds particularly to Reviewer 1's domain-keyed registry concern and Reviewer 2 comments 1, 7, 8 and 10. The G5 gas pilot is not a final benchmark.

## 1. Research question and comparison boundary

The three profiles are author-built experimental controls, not independent published implementations or claims about all possible router designs. The comparison asks what changes when (F) coordination and resolution coexist in one domain-keyed registry, (H) coordination is separated from one shared resolution table, and (C) each resolution domain owns an independent deployable authority. All use delegatecall at a stable entry address. F and H share `DomainRoutingTable`; C uses the unchanged G3 RK/RA. The independent-resolver hierarchical design is already C's routing topology, not a fourth, weaker competitor. A central registry can be extended with versioned tables, per-domain policies and other features. No impossibility, universal efficiency, or exclusive novelty is implied.

Compare matched **logical behavior**, not equal ABI, events or bytecode for the routers. The common behavioral contract is deliberately narrower than all of CARE: provision two domains with fixed distinct local managers, then operate on those tables. F/H initialize their table and administrator together; C deploys an RA independently and activates it. Local configuration of inactive *provisioned* tables is shared; pre-registration editing, swapping RA implementations and changing local administrators by RA replacement are not part of this contract. The direct administration policy assumes admitted module code is trusted, not sandboxed. The test is not a proof of implementation equivalence for all EVM inputs.

## 2. Differential protocol (frozen before final measurements)

`test/model/MatchedRoutingOracle.ts` defines state using domain-indexed logical tables, fixed administrator, active flag, admitted modules, and capability-to-module bindings. Counts are **derived from bindings**, not implemented using the contracts' incremental counters. The oracle never reads contracts. This is separate from the G4 CARE-specific oracle; it does not encode physical RA identity or replacement in the common semantics. Each test fixture provisions two domains, deploys the same ComputeModuleV1/V2 implementations and uses input 40. An adapter translates each abstract operation into the profile's public ABI. There is one common test trace per seed, not a separate selection of successful operations for each profile.

- 36 directed operations exercise positive and negative witnesses; four fixed seeds (1128354373, 20261204, 2654435769, 12648430), each with 256 generated operations. Xorshift32 generator is fixed. Each trace starts from a fresh logical state and newly deployed contracts. Total planned operations: 1,060 per profile, 3,180 profile-operation checks, 15 test cases. Setup is excluded from that count.
- Direct authorization, local admission, single and atomic batch binding, duplicate rejection, unbind, safe revocation, activation/deactivation, same capability across domains, execution and inactive local configuration are represented. Two real modules and three capabilities allow multiple bindings and reference-count changes.
- Each operation is simulated with its actor. Decode custom errors by ABI (include bubbled resolver errors); compare success/rejection and error **name** to the oracle. For accepted executions, decode and compare returned compute value. Accepted operations are subsequently mined and successful receipt status is required. Rejections are simulations, not claimed mined failures. G5's separate mined late-batch-failure tests check rollback and logs in all profiles; G5 also checks invalid inputs, context, nested execution and observation policy. G5.1 complements, not replaces, those tests.
- Inspect both domains after **each** operation (including rejections), including activation, administrator, correct registered RA when applicable, admissions, binding targets and actual reference counts. Normalize addresses to logical module/actor identifiers. Assert equality with the expected snapshot; independently compare the three profiles' full snapshot-sequence hashes, trace hashes and outcome counts at the end of each trace. Save actual deployed workload runtime-bytecode hashes (SHA-256 of hex representation) and require equality per trace across profiles.
- Report trace, observed outcomes, accepted transaction hashes, decoded compute values and per-step normalized snapshot hashes. The evidence file includes source and configuration hashes and Git metadata. No gas comparison is made from these variable-length traces. Do not mix model-generated operation counts with the earlier G4 counts or count simulation and transaction twice.

| Common behavior | Evidence |
| --- | --- |
| Fixed independent local administration, global activation | G5 common trace; G5.1 oracle, outcome + snapshot |
| Admission, rebind, unbind, revoke, counts | G5 common trace; G5.1 outcome + snapshot |
| Shared capability namespace across domains, unrelated state preservation | G5 common trace; G5.1 whole-state comparison |
| Batch failure atomicity, including emitted logs | G5 mined late-batch test; G5.1 rejected simulation + snapshot |
| Stable execution context, value, service caller | G3/G5 context tests (not inferred from compute trace) |
| Nested execution and handled observation | G4/G5 nested/observation tests (not inferred from compute trace) |
| Independent resolver replacement | G3/G4 CARE-only; G7 explicit evolution comparison, not common G5.1 behavior |

## 3. Selected source mutation experiment

`scripts/run-g51-mutations.mjs` mutates the **actual Solidity source** in isolated temporary workspaces, not an alternative simulator or hand-coded fake failure. The original source, tests and dependency installation are not rewritten; the installed dependencies are symlinked into the copies (Linux/macOS-style environment). The script requires exactly one match for each source fragment, builds each fresh copy and runs the same unmodified directed G5.1 trace on all three profiles. No random trace, source rewrite, assertion change or mutant-specific test input is selected after observing outcomes. Run a pristine control first; require all three profiles to pass. Each mutant is applied independently (not cumulatively), and the logs and source hashes are retained. The test marker is emitted only on a concrete mismatch of an asserted result/outcome/state, not on a generic exception. All unaffected profiles must pass.

| Fault | FH variant in shared table (affects both F and H) | C variant in RA |
| --- | --- | --- |
| 01 | Bypass local administrator check | Bypass local administrator check |
| 02 | Bind without admission | Bind without admission |
| 03 | Write into another domain's table | Write under another capability key in same RA |
| 04 | Omit increment of reference count | Omit increment of reference count |
| 05 | Permit revocation of in-use module | Permit revocation of in-use module |
| 06 | Resolve wrong capability key | Resolve wrong capability key |

12 distinct source mutants (18 affected profile instances, because six share the F/H source). Mutant 03 targets a real tracked key in the directed fixture to ensure a detectable change; the two variants do not assert identical physical failure modes. These faults are selected for architectural relevance and have concrete distinguishing inputs in the directed trace. The campaign is intentionally small, not a general automated mutation framework or estimate of real vulnerability prevalence.

Classification:
- **Killed:** compilation succeeds; test process exits nonzero; explicit conformance-mismatch marker for each expected affected profile; all unaffected profiles pass.
- **Survived:** compilation succeeds and every profile passes the directed test.
- **Unresolved:** source mismatch, compilation, timeout, infrastructure, unexpected failure, partial detection or missing marker; never count these as detected. The script aborts if the clean control fails. When any mutant is unresolved, do not report a percentage as if it were a valid score. Retain all failures and fix experimental tooling before rerunning.

With all selected mutants resolved, report killed / 12 × 100% as the **selected-fault mutation score**, plus per-mutant witnesses and unaffected profile status. It is not a general test-coverage percentage. A passing mutation gate requires all 12 killed; a survivor calls for analysis and an explicitly documented protocol amendment, not silent removal of a difficult mutant. Do not run mutation builds against the active working tree. Verify the original input hashes are unchanged after the campaign.

## 4. Experimental fairness protocol for G6–G9

Freeze the task definitions and inputs before final evaluation. The unit of comparison is an equivalent externally observable task (e.g. replace k existing bindings, or execute the same purchase workflow), not identical numbers of contract calls or gas instructions. For each task record input fixture, starting logical state, authorization policy, workload ABI, expected outputs, target changes, unrelated-state expectations and failure behavior. A task without an equivalent baseline implementation must be marked not applicable or evaluated with a disclosed additional implementation; never assign arbitrary zero or infinite cost to a missing feature. For resolver policy changes, a shared registry with an added version/policy mechanism may be an appropriate stronger comparator. Describe actual implementation effort and residual differences, not universal limitations of centralized architectures.

| Control | Required evidence or procedure |
| --- | --- |
| Workload behavior | Same payload, input values, business semantics and expected state; common runtime bytecode hash for matched routing workloads; disclose where application variants cannot share bytecode |
| Compilation | Pinned dependency lock, Solidity 0.8.28, optimizer enabled/200 runs, Cancun target for current configuration; recheck actual settings on final run |
| Execution environment | Same Hardhat/EVM version, network settings, transaction ordering and mining; record versions and source commit |
| Permissions | Equivalent global/local principals, admission, validation and observation policies for common tasks; record trust assumptions |
| Initial state | Equal logical configuration and state, number of active domains, capabilities per domain, previous bindings, admitted modules; fresh or explicitly restored state before alternatives |
| Update semantics | Same binding cardinality and target availability, duplicate handling, authorization, reversion and logging semantics. Record native event schema differences |
| Timing and warm/cold storage | Separate transactions for comparable calls; record storage transition class, calldata and batch sizes. Do not combine cached/warm and cold scenarios as identical |
| Gas | Successful mined receipt gasUsed; report failed transactions separately with clearly stated measurement policy; distinguish setup, code deployment, admission, update, cleanup, observation configuration, migration |
| Repeatability | Repeat controlled fixtures with identical settings; compare expected deterministic gas and disclose differences (e.g. address/calldata zero bytes). Report actual sample count and range if applicable, no invented uncertainty or significance |
| Trace | Preserve raw receipts, transaction hashes, source/configuration hashes, workload bytecode hashes and trace collection method; do not infer missing opcode traces |
| Evolution | Predeclare change tasks and metrics: changed artifacts, redeployments, configuration writes, authority participation, permission changes, unaffected-state regressions; count actual changes and distinguish shared-service business dependencies |
| Lifecycle | Include actual necessary setup, module deployment/admission, reconfiguration, migration and execution costs with explicit frequency assumptions. Compare only like-for-like workloads and configurations; use sensitivity analysis |

Inherent physical differences remain: stored versus immutable domain manager, event schemas, external calls, domain key calldata, registry storage shape, and code deployment size. These may influence gas and cannot be individually attributed to an abstract role separation without a further control. Report F/H/C as a controlled set of realizations rather than a mathematically pure single-variable ablation. The G5.1 differential and mutation results validate specified behavior, not optimization quality. Retain Direct/DiamondCore/EIP-2535 as distinct reference comparisons; do not imply that minimal mapping replacement is equivalent to all EIP-2535 management/introspection work. The case study must control business semantics and disclose provenance and licensing. Separate findings of equality from advantages and disadvantages. A negative result for CARE is a valid result.

## 5. Reproduction and gate

From the CARE repository root with installed pinned dependencies:

```sh
pnpm run check
npx hardhat test nodejs test/Architecture.test.ts test/Security.test.ts test/CoreV2.test.ts test/ModelConformance.test.ts test/MatchedBaselines.test.ts test/BaselineDifferential.test.ts
node scripts/run-g51-mutations.mjs
```

Expected *test count* 44 (29 existing + 15 new), not a claim that the tests already passed. Normal G5.1 run produces `results/revision-v2/baseline-validation/differential-*/differential.json` only if all traces complete and their hashes/outcomes match. `CARE_G51_MODE=mutation` intentionally runs just the three directed cases and suppresses differential evidence; the mutation script sets it internally. Mutation output `results/revision-v2/baseline-validation/mutation-*/mutations.json` and per-build/test logs are generated even on failure. Confirm exit codes, clean control, 12 resolved kills, unchanged sources, and correct counts before accepting G5.1. The existing ignore rule excludes these outputs from automatic Git commits; archive them for Zenodo. Keep the final evidence with its source hashes. A successful G5.1 gate does not imply completion of the final architectural, security or lifecycle experiments. Do not revise manuscript claims until actual results have been inspected.
