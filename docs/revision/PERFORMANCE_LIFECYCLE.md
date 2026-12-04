# G9 — Performance and lifecycle evaluation protocol

## Scope and predeclared design

This gate measures the three G5/G5.1 matched routing realizations (`domain-keyed`, `hierarchical-shared`, `care-v2`); G6 applications retain independent SS, SA and OH in every profile. Standard CARE and the optional G8 integrity adapter are separate profiles. The old submitted measurements are not overwritten. The existing `AcademicEvaluation.test.ts` remains a separate reference experiment (Direct, DiamondCore and EIP-2535); it is not evidence that these references have all matched governance semantics. G9 does not equate unrelated upgrade tasks, and it does not claim optimality of the compared implementations.

Every predeclared cell has three independently deployed fixtures; profile order rotates by repetition. The measured chain is local Hardhat EDR (L1), with the pinned lockfile, Solidity 0.8.28, optimizer 200, Cancun. Use the same committed source and clean tree for all three reports. Use sequential automining; the recorder checks one transaction per measured block. No network fees, elapsed wall time, TPS or statistical significance are inferred from gas. Three replicates assess repeatability/range, not population variance. Report all replicates and median/min/max. If a fixture fails, do not report the incomplete run as final; retain logs and amend the protocol explicitly before retrying.

### Routing and lifecycle

Nine cells (domains D, capabilities per domain C, updated bindings in one target domain B):

| D | C | B |
|---:|---:|---:|
|1|1|1|
|1|8|1|
|1|32|1|
|4|8|1|
|16|8|1|
|16|32|1|
|4|8|4|
|4|8|8|
|4|32|32|

81 standard fixtures (9 × 3 × 3); an additional three guarded fixtures at D4/C8/B1. Two local administrators alternate across domains, distinct from global admin; namespace and logical initial configuration equal. Each domain admits the identical `ComputeModuleV1`, initially binds all C capabilities in one batch, and verifies reference counts. Choose the last domain and first B capabilities, not a favorable result after the fact. Measure one V1 execution, fresh V2 deployment, local admission, optional independent code approval, one bind (B=1) or atomic batch (B>1), V2 execution, restore prior bindings, revoke V2 admission, and optional revoke code approval. Verify each binding and count after replacement and functional return values before/after/restore. Compare bytecode hashes across all fixtures. Setup includes all RA deployments (and guard deployments/approvals for the guarded profile), activation, module deployment/admission and bindings. No observation setup in this pure routing series. The guarded profile is not included in the F/H/C standard comparison; its separate paired difference quantifies the policy cost. Domain growth here varies total table cardinality as specified; the older E3 controls total capability count separately. Batch size 32 is bounded, not a claim about maximal supported gas or asymptotic measurements.

### Workload ladder

Nine more fixtures (3 profiles × 3 repeats) with identical `BenchmarkWorkload` runtime bytecode, separate read service, counter service and OH. W0 compute; W0 observed; W1 fresh zero-to-nonzero write; W1 existing nonzero-to-nonzero write; W2 external read; W3 first counter write with local state update and event; W3 subsequent counter write; W0 with deliberate ordinary OH failure. The W3 local slot was initialized by W1, so only the counter's first write is zero-to-nonzero. Check return values before submitting the same operation (eth_call does not persist writes), counter state and matching module hashes. Each is a separate transaction: no assumed cross-transaction warmth. OH setup and failure configuration are distinct from execution. This ladder does not include W4; the two actual applications supply the end-to-end workloads.

### Application lifecycle

Nine fresh Hermeneia fixtures and nine fresh Uniswap fixtures. Existing G6/G8 regression tests still run unchanged by default, while the new dedicated G9 cases are opt-in. The application setup phase includes contracts, activation/admission/binding, state/observation setup, collection/pool initialization (including internal CREATE/CREATE2 in parent receipts), initial mint/liquidity and funding/approvals. This is a fixed ready-to-execute fixture, not a universal protocol deployment cost. It includes test token minting and user transactions; no double counting internal calls. Execute three matched operations at successive logical states: V1, V2, restored V1. Hermeneia uses three paid lazy settlements of two units/1000 currency units each, 250 bps, unique signed nonces, and verifies balances, replay and OH. Uniswap uses three exact-input 10000-unit swaps in the same direction from initial reserves 1e6 each; independently checks the formula, reserve/balance change, native upstream bytecode and OH. Each measured swap fixes time since last Pair update to 300 seconds to control TWAP storage transition. V1 and V2 phases have different starting states; never attribute their absolute gas difference to a code optimization. Module replacement is between the same logical functions and does not change SS/SA/OH. Capture inputs because actual addresses, signatures, timestamp bytes and zero/nonzero calldata counts can differ across fixtures. Identical logical inputs are not identical byte strings for address-bound signatures. Use raw receipt gas; diagnostic calldata component 4*zero + 16*nonzero is not a correction, and creation has other intrinsic/initcode costs. Application module immutables legitimately differ between deployments; G6 source/provenance, state checks and shared contract types establish workload matching, rather than equal full runtime bytes across different embedded addresses.

### Migration scale (separate G8 fixture)

24 fresh fixtures, three repeats for eight bounded cells: SS (records,batch) (1,1), (16,16), (64,16), (128,16), (128,64); SA (2,2), (8,8), (16,8). SS keys are unique nonces for one user; SA keys use distinct funded Hardhat accounts. Setup and seed all records; measure destination deployment, begin/freeze, each copy batch, commit/switch, post-migration credit. Verify cursor, record values/existence, unchanged other owner, old frozen, stable RK and new credit. Migration cost includes only destination deployment, begin, copy and commit, not fixture setup or post-migration workload. This uses the separately scoped G8 enumerable fixture; it is not migration of ERC1155, Uniswap reserves or arbitrary mappings. G8 abort/recovery evidence remains separate (not inferred from successful migrations). G7 OH and native RA policy replacement costs also remain separate measured tasks, not automatically charged to every lifecycle. Do not assign these costs to baseline profiles that were not given equivalent migration implementations.

Protocol amendment (after the first G9 run): all migration copy transactions use an explicit gas limit of 16,777,216, equal to the observed Hardhat L1 per-transaction cap. In the first run the automatic gas handler requested 18,662,064 for SS-N128-B64 in all three repetitions; the provider rejected those requests before mining. No gasUsed was measured for those rejected requests. Preserve the failed-run log, keep all eight predeclared migration cells and the network configuration unchanged, and rerun all three reports from the same new clean commit. The explicit limit applies uniformly to all migration copy cells; record it in the fixture facts. Measure receipt gasUsed only. If a copy cannot complete within this limit, retain that failure rather than increasing the cap or silently dropping the cell.

Total G9 measured fixtures = 117 core (84 routing + 9 ladder + 24 migration) + 9 Hermeneia + 9 Uniswap = 135. Ordinary G1–G8 regression tests remain additional evidence, not counted as new G9 measurements.

## Ledger and sensitivity analysis

For each measured phase capture all sequential mined receipts, hash, gasUsed, block, timestamp, sender, transaction target, created address and input bytes; record source/config/lock hashes and Git commit. All records must succeed; failed-transaction and recovery semantics are evaluated in G4–G8, not mixed into ordinary successful cost samples. Sum receipts exactly once per run. Record all three aggregate samples (not sum of separately selected medians):

- S = setup, including initial code and all configuration;
- E1, E2 = observed V1 and V2 execution stage costs;
- U = new code deployment + admission + binding (+ reviewer approval for guarded profile);
- R = restoration + revoke replacement admission (+ revoke replacement approval for guarded profile);
- M = actual migration cost for its separate fixture only.

Measured path = sum of its unique phases. The hypothetical lifecycle sensitivity is `L = S + N1*E1 + N2*E2 + u*U + r*R` (add a separately justified M only for a matching migration scenario). Counts are nonnegative, `u >= r`, `u >= 1` if N2>0. For a fixed fixture and operation mix, use median measured coefficients; the break-even boundary CARE vs baseline is `ΔS + N1 ΔE1 + N2 ΔE2 + u ΔU + r ΔR <= 0`. Handle negative, zero and positive ΔU separately; intersect with feasible integer u. Grid: (N1,N2)=(0,0),(100,0),(0,100),(500,500),(5000,5000),(50000,50000); r=0,1,10; u=0,1,10,100,1000 when feasible. Report no/all/upper/lower boundary rather than a misleading negative or infinite break-even. This is a sensitivity model, not repeated execution of thousands of swaps or a forecast: fixed stage costs and fresh implementation per modeled upgrade are assumptions; actual evolving state, module reuse, admissions, refunds, funding and workload mix can change costs. The application fixture has finite funds; large frequencies are an abstract scenario, not claims the exact test fixture can run them without further funding. Do not extrapolate migration gas beyond tested sizes or infer throughput.

## Reproduction

1. Apply patch; `pnpm run check` and ordinary regression suite (92 tests for the G1–G8 gate).
2. Commit G9 source, then verify `git status --porcelain` is empty. Preserve `pnpm-lock.yaml` from G6. Use installed locked dependencies. The analyzer rejects dirty source and mixed commits/hashes.
3. Run `CARE_G9=1 npx hardhat test nodejs test/LifecycleBenchmark.test.ts test/HermeneiaCaseStudy.test.ts test/UniswapCaseStudy.test.ts`. Expected 135 additional G9 tests plus 31 case-study regression tests (166 passing total if all complete). Core, Hermeneia, Uniswap each emit an explicit unique directory under `results/revision-v2/performance/`. G7/G8 hooks may also write their usual reports; do not sum them into G9.
4. Use the three exact paths printed by this invocation (no selecting favorable/latest reports): `node scripts/g9-analyze.mjs CORE.json HERMENEIA.json UNISWAP.json results/revision-v2/performance/analysis-<unique-name>`.
5. Keep all raw measurements plus analysis.json/summary.csv and terminal log. `results/revision-v2` is ignored, so archive it separately; don't overwrite submitted results. In G10 rerun on final frozen source if it changes.

A successful G9 gate requires actual successful check, regression and benchmark execution, all expected fixtures, matching hashes/inputs and independent review of raw totals. No measurements are prepopulated. The analyzer verifies the recorded protocol matrix and arithmetic; it cannot independently authenticate RPC receipts from an offline JSON file. The report's compiler fields describe the pinned configuration, not an independent build-info audit; G10 should verify build artifacts and dependency integrity. The prior Direct/Diamond reference workloads can be regenerated separately with `npx hardhat test nodejs test/AcademicEvaluation.test.ts` (potentially expensive); preserve the original comparison and do not mix it into matched lifecycle analysis.
