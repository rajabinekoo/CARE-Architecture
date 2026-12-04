# G5 — Matched domain-routing baselines

Status: implementation and test protocol; no measured values asserted here. G5 is accepted only after the compiler, type checker, all old conformance/security tests and the six new tests pass. The final performance study is G9; the small G5 pilot is engineering evidence and must not be used as a replacement for that study.

## 1. Why three routing topologies?

Reviewer 1 asks whether a domain-keyed mapping is sufficient. Reviewer 2 (comments 1 and 7) asks for technical novelty and functionally equivalent hierarchical routing. A domain namespace alone is not a CARE contribution. A hierarchical dispatcher with an independently owned resolver per domain already realizes the CARE RK/RA routing subset; we do not give that identical design a second name and claim a performance advantage over it.

The comparison isolates three mechanisms:

```
F: client -> DomainKeyedRegistry [all domain tables] -> delegatecall module
H: client -> HierarchicalRouter -> SharedDomainRegistry [all domain tables]
                                <- resolved address -> delegatecall module
C: client -> RuntimeKernel -> selected ResolutionAuthority [one domain]
                            <- resolved address -> delegatecall module
```

F and H use the same Solidity `DomainRoutingTable` implementation. H separates coordination from resolution but has one physical resolution owner for all domains. C uses the unchanged G3 `RuntimeKernel` and `ResolutionAuthority`. C is both CARE's routing subset and the matched per-domain hierarchical routing control. There is no separate duplicate result. The application case study will test the remaining SS/SA/OH responsibilities with comparable application semantics, not attribute their value to the routing topology.

## 2. Functional equivalence and residual asymmetries

| Feature | F: flat registry | H: shared-table hierarchy | C: per-domain hierarchy (CARE routing) |
| --- | --- | --- | --- |
| Same capability identifier in different domains | yes | yes | yes |
| Stable payable execution address, delegatecall sender/value | yes | yes | yes |
| Global administrator enables/disables domains | yes | yes, at shared registry | yes, at RK |
| Independent local administrators | yes, stored per domain | yes, stored per domain | yes, immutable per RA |
| Global administrator cannot directly edit another principal's bindings | yes | yes | yes |
| Local module admission and safe revocation | yes | yes | yes |
| Single bind/rebind, unbind, atomic batch, duplicate rejection | yes | yes | yes |
| Reference counts, idempotent bind/admission, validation of deployed code | yes | yes | yes |
| Inactive configuration retained and locally editable | yes | yes | yes |
| Inspect local table and effective execution | yes | yes | yes |
| Optional observed execution, same OH, handled revert | yes | yes | yes |
| Stage a replacement authority and switch to it by changing one pointer | not native | not native | yes |
| Replace one domain's resolver implementation independently of others | not native | not native | yes |
| Logical administrative authority change by replacing the resolver | not native | not native | yes |

F and H keep one table per domain; reactivation requires the same administrator and retains that table. They deliberately do not model replacement authorities or changing resolution policy. Do not compare an ordinary rebind in F/H against an authority replacement in C as if they were the same task. For resolver evolution in G7, describe the actual changed artifacts, or evaluate an extended versioned comparator if a matched migration is feasible. A centralized registry can implement versioned tables, per-domain policies and delegated administrators; their absence in these minimal profiles is not an impossibility result. The C hierarchy may also be composed outside CARE.

The comparable authorization claim is **direct administrative access**, not isolation against malicious delegatecall targets or compromised governance. All profiles trust their admitted code. The flat table shares the delegatecall storage context; in H and C the resolution tables live at external contracts but approved EM code can still misuse entry-point permissions and storage. No profile enforces per-capability selectors or cryptographic code-integrity approval in G5. Security profiles are evaluated separately in G8. The centralized comparators expose `resolve(domain,capability)` (inactive domains rejected); `moduleOf` remains available for inactive tables. CARE RA resolves its own inactive bindings even though RK cannot dispatch them.

Differences that affect gas are reported, not hidden: F/H use a domain argument and domain-indexed storage lookup for local operations; C uses the RA destination as domain identity. F/H use stored local administrator addresses, C uses an immutable per contract. F/H emit a domain ID explicitly in local events (otherwise one emitter could not identify the domain); C's emitter is the RA and existing event schema is retained. Registration stores different metadata. These are intrinsic realization choices, not identical bytecode or identical ABI calldata. F and H share the table code; all profiles use the same execution semantics and workloads. We do not add EIP-2535 loupe or cut bookkeeping artificially to the matched baselines. Direct, DiamondCore and EIP-2535 remain the historical lower-bound/routing/standard comparators and retain their distinct meanings.

## 3. Common test trace

`test/MatchedBaselines.test.ts` uses the same fixed actors (global, A, B, user, outsider), two domain IDs, three capability IDs, the same actual ComputeModuleV1 and V2 implementations, and the same call payload in each profile. It uses six tests: one common trace and one mined rollback trace per profile. No changes to the previously verified CARE core, formal specifications or previous benchmark results.

The common trace checks activation/authorization, unbound resolution, independent admission, invalid code, invalid capability, two capabilities sharing a module, identical capability IDs across domains, unauthorized edits, malformed batches, in-use revocation, one-binding and two-binding replacements, unchanged unrelated domain state, reference counts, idempotent binding, local revocation, deactivation/reactivation, inactive table edits, stable delegated caller/address/value, actual external service caller, common observation policy and nested calls after reconfiguration. Rejected operations in the main trace are simulations; they are not counted as mined transactions. A separate G4CallHarness transaction deliberately fails on a later batch element after the first element is changed, checks the custom error, checks no emitted logs and compares all tracked table entries and counts against the initial state.

The test oracle is fixed before data collection: both domains initially compute 41 for input 40; upgrading A's first binding produces 42 in A while B and A's other binding still produce 41. Counts, admissions, permissions and snapshots are checked separately. Nested invocation uses the active target; observation failure is handled under the same policy. This is bounded evidence, not comprehensive equivalence or EVM security verification.

## 4. Gas pilot protocol

Run `pnpm run check` and then:

```sh
npx hardhat test nodejs test/Architecture.test.ts test/Security.test.ts test/CoreV2.test.ts test/ModelConformance.test.ts test/MatchedBaselines.test.ts
```

Expected count: 29 tests (23 existing + 6 new). The standalone G5 suite should report 6 passing. A successful G5 suite writes a fresh `results/revision-v2/baselines/pilot-*/gas.json` with raw receipt gas, transaction hashes, operation/phase labels, compiler settings, source hashes and a summary. Verify the test command exit status as well as file existence. Git status may be dirty while testing a patch; the hash list identifies selected inputs. Keep the output with the final artifact; the existing results ignore rule means it is not automatically committed.

Setup is the sum of deployment of entry/registry/RAs, initial domain registrations, V1 deployment, initial admissions and initial bindings. V2 deployment and admission are individually measured in upgrade-preparation. Both single and two-binding replacements are measured with V2 already admitted and the same two bindings pointing to V1 before each replacement; the restoration between them is separately labeled reset. They are alternative scenarios, not one lifecycle; do not sum both and double-count preparation. End-to-end upgrade totals must add necessary deployment/admission and optional cleanup according to scenario. Execution is measured by mined transactions, not estimated gas. Observation setup, nested/probe execution and rejection tests are excluded from the pilot cost summary (observation transactions themselves are separately recorded). No comparisons based on wall-clock timing, significance tests, or assumed gas prices. Deployment bytecode, event schemas, calldata zero-byte counts and storage warm/cold effects may affect gas. G9 will freeze scales and scenario cost accounting, add workload ladders and domain/capability growth, and record final complete results including observation setup where used.

## 5. Interpretation and next gate

These controls let us quantify the effect of using a domain key and adding an external registry call separately from placing a resolver in an independent deployment boundary. If the flat or shared registry is cheaper, report it. Independent administration, stable execution identity and zero unintended updates may be equal across profiles. These are not unique CARE advantages simply because CARE names them. Test the scope of resolver-policy changes and the independent lifecycle of SS, SA and OH in the stateful case study. No claim of superiority follows from a G5 pass.

Traceability: Reviewer 1 (domain-keyed registry); Reviewer 2.1 (novelty), 2.7 (equivalent baselines), 2.8 (cross-domain independence). G6 adds the Hermeneia-derived application and independent pinned study, G7/G8 add evolution and security metrics, G9 supplies full performance and lifecycle evidence. Do not edit the manuscript until evidence is ready.
