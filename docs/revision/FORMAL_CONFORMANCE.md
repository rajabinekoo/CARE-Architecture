# G4 — Formal verification and model-to-implementation conformance

Status: sources and checks prepared; TLC and Hardhat execution pending. G3's compilation, type-checking and 15 targeted tests were confirmed by the author. No new Solidity production contracts, prior results, or manuscript changes are included here. `contracts/test/G4Probes.sol` contains test-only contracts.

## Method

1. `formal/v2/CARECoreV2.tla` is a bounded configuration model of G2, with a replacement authority, two independent local administrators, reusable admitted modules, batch operations and explicit rejected attempts. Its state projection and finite profiles are documented in `formal/v2/README.md`.
2. `test/model/CoreOracle.ts` independently implements the same abstract operation contract in TypeScript. It derives counts from bindings instead of copying Solidity's incremental counter algorithm. The oracle is not extracted mechanically from TLC traces and is not a verified translation of TLA+. It is a model-derived executable reference. A mismatch between either model and the specification requires review.
3. `test/ModelConformance.test.ts` deploys the actual contracts, performs the requested operation with the corresponding actor, checks success or the predicted custom error, then compares every tracked registry entry, admission, binding, local lookup and count (including inactive RAs) against the oracle. Execution requests compare decoded business results and mine successful calls. Denials in generated traces can be detected during gas estimation; mined rollback is checked separately. No unknown return value is treated as an address or ABI buffer without validation.
4. A fixed directed trace (32 operations) forces key branches, plus three deterministic xorshift32 traces of 100 operations each (seeds 1128354373, 20261204, 2654435769). Each starts from an empty configuration. Tests print accepted/rejected outcome counts and the operation prefix on failure. This is seeded stateful/property-oriented testing, not exhaustive EVM exploration. Failing prefixes can be replayed and minimized manually; automatic shrinking is not implemented. Both independent-update orders are also executed against fresh deployments (6 operations per order).
5. A test-only call harness makes the actual subcall revert within a mined transaction whose outer wrapper catches the error. A late rejected batch must roll back earlier binding/count changes and logs. A stateful nested EM writes a separate counter before and after the nested invocation; the failed inner invocation must roll back the preceding external write. A successful nested call observes RK as the immediate caller and execution address; a normal outer call preserves the external caller (C06). A separate nested test changes the inner binding, deactivates/reactivates the target domain and removes the target capability. It checks success/failure and the observed return value. These are bounded EVM experiments, not proof of arbitrary reentrancy safety.

## Operation-to-code mapping

| Model operation | Solidity method / observed state | Trace evidence |
| --- | --- | --- |
| Activate | RK `registerDomain`; `authorityOf` | directed + seeds; C03/C05 |
| Deactivate | RK `deactivateDomain`; retained inactive RA state | directed + seeds; C05/C10 |
| Admit | RA `admitModule`; `isAdmitted` | directed + seeds; C02/C03 |
| Revoke | RA `revokeModule`; `isAdmitted`, `bindingCount` | directed + seeds; C04 |
| Bind | RA `bind`; `moduleOf`, `resolve`, `bindingCount` | directed + seeds; C02/C04 |
| Batch | RA `bindBatch`; all tracked bindings and counts | directed + seeds; mined subcall rollback |
| Unbind | RA `unbind`; `moduleOf`, `resolve`, `bindingCount` | directed + seeds; C04 |
| Execute (oracle/EVM only) | RK `execute`; decoded result or error | directed + seeds; C06/C10 |

## Verification matrix — preliminary, update after execution

The matrix identifies evidence and its limits rather than representing all requirements as proven. Formal model rows refer to mathematical definitions/propositions and **configured, not yet executed** TLC checks; test rows distinguish the author's successful G3 tests from newly prepared G4 tests. IR5 includes application interface compatibility beyond admission; IR12 and IR13 require later experiments.

| Requirement | Mathematical/model status | Executable evidence | Residual limitation / later work |
| --- | --- | --- | --- |
| IR1 | D1/DP1: ownership definition | role-to-code review | physical co-location and ownership are not measured by TLC |
| IR2 | D1/D4/D6: role and resolution contract | architecture tests; C09 target/result | trusted RA/EM interfaces, not arbitrary bytecode |
| IR3 | WF1/P1/P2; `RegisteredAuthorityMatchesDomain` | C03/C05; C09 | trusted stable declarations |
| IR4 | D4/P2; single-valued by definition; `EffectiveResolutionIsAdmitted` | C02/C09 | no universal behavioral correctness |
| IR5 | WF2/WF3; `BindingRequiresLocalAdmission` | C02–C04; C09 | module code and application compatibility are separate obligations |
| IR6 | D6: access/ownership distinction | existing SS authorization tests, C10 external state probe | application state and migration in G6/G8 |
| IR7 | D1/D6/DP4: independent service responsibility | G3 identity probe; later S04/S06 | no blanket service independence |
| IR8 | D6/D7/DP5: observation ownership/policy | existing handled failure and emitter tests | v2 core excludes OH; direct-SA and other policies in later evaluation |
| IR9 | D5/P3/P6; `ConfigurationFrameViolation`, `CrossDomainResolutionChange`, `ReferenceCountsExact` | C04, C09 traces/commutation/mined batch | locality restricted to configuration, not arbitrary business state |
| IR10 | D2/D5/P4; `UnauthorizedConfigurationChange`, `RejectedConfigurationChange` | C01/C03; existing C07/C08; C09 | global/admin and delegated-code trust remains |
| IR11 | D2/D5/P4–P6; registration and frame checks | C01/C05; C09 | no automatic config migration or complete-candidate validation |
| IR12 | D7/P8 conditional identity; no EVM bytecode model | C06/C10 and adversarial TCB test | C11 integrity profile in G8; no storage isolation |
| IR13 | D7/P8 conditional preservation, verification obligation | C10 limited rollback probe | stateful upgrade, compatibility and recovery in G6/G8 |

## Reproduction gate

```sh
pnpm run check
npx hardhat test nodejs test/Architecture.test.ts test/Security.test.ts test/CoreV2.test.ts test/ModelConformance.test.ts
bash scripts/run-formal-v2.sh /path/to/tla2tools.jar smoke
bash scripts/run-formal-v2.sh /path/to/tla2tools.jar full
```

Keep the original logs and paste the summary lines and any failures before committing G4. Expected test count if all pass: 23 (15 existing + 8 new). The two formal profiles are separate runs. The current environment has no TLC jar or Hardhat dependencies; no claim of model-checking success, Solidity compilation, or test execution is made. Local checks performed: standalone strict TypeScript check of the pure oracle, TypeScript syntactic transpilation, and execution of the four directed/seeded traces on the pure oracle only. Those results are not Solidity or TLC evidence. The full project type check is a mandatory gate.

G4 completion requires successful tests, both TLC runs and inspection of the resulting evidence. Later G5–G10 supply the remaining comparison, integrity, application and lifecycle evidence. Do not copy planned outcomes into the manuscript or response letter.
