# G8 — Security and compatible evolution

Status: experiment protocol and executable tests; results must be taken from actual runs. No change to the G1–G7 production/reference contracts or historical results. The optional profile and migration fixture are not changes to the common CARE v2 behavioral contract.

## 1. Threat model and scope

CARE coordinates execution with `delegatecall`. Every resolved EM executes with the storage, address, external permissions and balance of the RK; its code is in the trusted computing base (TCB). Local RA administration is configuration authorization, not execution isolation. An approved module may overwrite RK state, call another domain, or misuse permissions granted to RK. SS and SA reject direct unauthorized writes, but cannot distinguish trusted delegated code from malicious delegated code solely by checking RK's address. The global administrator can install/replace a resolver, including replacing any integrity policy. OH producer authentication does not certify correctness of the submitted observation. Ordinary OH reverts are handled by the existing policy; arbitrary gas griefing, hostile return-data sizes and other denial-of-service conditions are not ruled out. No production security certification is implied.

| Threat / assumption | Evidence or limitation |
| --- | --- |
| Unauthorized registration and local binding | G3/G4/G5.1 and original Security tests |
| Unreviewed code admitted locally | C11 optional adapter blocks execution, not configuration writes |
| Wrong submitted hash or reviewer | Rejected by approval guard |
| Runtime bytes change at approved address | Fault injection with local Hardhat `hardhat_setCode`; compares same module and table addresses before/after, restores both in `finally` |
| Approved malicious EM | Negative security control: writes RK slot 0 even through integrity adapter |
| Malicious or compromised global administrator | Can replace adapter; explicit test, trusted root |
| Upgradeable proxy or mutable dependency | Runtime hash of proxy cannot pin target/dependencies; not supported as end-to-end code integrity |
| Arbitrary calldata / selectors | Capability labels are not a selector allowlist; no semantic proof |
| Business authorization, replay, reentrancy | Application-specific tests in G6; no general guarantee |

## 2. C11: optional integrity-enhanced resolution

`contracts/extensions/IntegrityResolutionAuthority.sol` implements the original `IResolutionAuthority`. It wraps an existing RA with fixed address/runtime hash and independently controlled exact-code approvals keyed by module address. The RA administrator can still admit/bind local modules. A distinct reviewer approves a module only when its deployed code is nonempty and its runtime hash equals the supplied expected value. The global administrator installs the adapter using the existing RK registration interface. Every resolution checks the original table's code hash, resolves through that table, and checks the chosen module's current code hash against the approved hash. Revocation blocks execution without deleting bindings. An unreviewed local binding can therefore temporarily disable a capability. A safe operational sequence is review code and dependencies off-chain, approve exact hash, then bind, verify, and keep the prior compatible approved binding available for recovery. No claim that hash approval ensures behavior. No contract-level selector restriction or proxy-target verification.

Measure the same `compute(40)` invocation with and without the adapter in the same deployment, same calldata and no OH, with a receipt for each. Report the adapter deployment, reviewer approval, global activation, additional approval/revocation, and recovery binding separately. This is a security-policy overhead comparison within CARE, not an architectural comparison with unprotected baselines. All costs are gas units. The optional adapter adds an extra resolution call and storage/code checks. A policy adapter may be applied to other architectures as well; no unique security benefit is claimed.

## 3. S06/S07/S10/S12: staged data-owner evolution

`contracts/test/G8Migration.sol` is a new bounded synthetic six-role fixture. It deliberately does not pretend to migrate the Hermeneia registry or the upstream Uniswap Pair. In G6 the application modules hold immutable references to their SS; migrating them would require replacing dependent EMs and validating all caller links, and Hermeneia's collection/OH links need application-specific handling. Uniswap reserves and LP balances cannot be copied to a new upstream Pair as if they were SS. These remain limitations and future application migration work.

Fixture: RK owns two current owner pointers and a temporary migration coordinator, RA owns routing, EM executes a credit workflow, independent SS owns a replay registry (nonce keys with value 1), independent SA owns per-user cumulative totals (account keys), and independent OH records successful routed results. Writes use the stable RK address; arbitrary users and direct admin writes to datasets are rejected. Both V1 and V2 expose the same logical read/write interface; V2 changes the physical layout to an enumerable record with scaled integer value (logical units ×100) and an imported flag. Logical totals are bounded to uint128; conversion has no rounding loss. This is a schema change rather than a behavioral or monetary redenomination. The SA fixture is a stateful service owner of account totals, not a financial token or production accounting system.

Migration protocol, applied independently to SS and SA:

1. Deploy a new V2 candidate referencing the current V1 owner, same RK writer and role. Candidate starts frozen and empty.
2. Global administrator starts one migration. Verify writer, role, source, schema and fresh candidate. Freeze old owner. All routed credit writes pause while any migration is pending; reads remain available. No concurrency claim beyond EVM transaction ordering. All operational EMs must honor the pause.
3. Copy a bounded batch of up to 100 enumerable records per transaction. Persist cursor, convert values, verify each imported value. Old source remains frozen. Inspect the complete dataset in the test oracle before activation.
4. Commit only when cursor and count equal the frozen source count. Switch one pointer and unfreeze the candidate in the same transaction. Old source remains frozen. Other owner, RK, RA, EM and OH remain unchanged.
5. Before commit, cancel and unfreeze old owner; partially copied candidate remains frozen and cannot be reused. After further live operations, start with a fresh candidate and copy the new snapshot. Interrupt and resume a subsequent migration from its saved cursor. Attempting to commit early or using a wrong-role candidate is rejected; tests observe the old owner, data and freeze state. Rejected calls in this fixture are simulated; successful migration phases are mined.
6. After commit, new writes go to V2; old nonces still reject replay. Do not restore the stale old data pointer after new writes. This fixture intentionally does not implement reverse/forward migration from V2; such recovery would require a separately defined transformation and validation protocol.

Check every enumerated key, including transformed raw values, counts, writer/role assumptions and unchanged links, plus actual subsequent routed credit and OH log. Measure abort path (candidate deployment, begin, partial copy, cancel) and successful migration path (new deployment, begin, each copy, finish). Post-cancellation live credit and post-commit credit are business operations, not migration costs. Failed simulations do not have mined gas receipts. No liveness guarantee if administrator disappears. No generic on-chain enumeration of arbitrary mappings, no cryptographic completeness proof of a hostile source/target, no guarantee under compromised privileged code. Trusted versions and a finite dataset are assumptions. No comparison against a fabricated migration for existing baselines: this is a constructive application-specific procedure, not proof CARE uniquely supports migration.

## 4. S11: compatible EM rollback after committed business transactions

Add three profile-matched tests per existing G6 application. Hermeneia: deploy/admit/bind V2, settle a valid signed voucher, capture NFT and currency balances, approvals, replay records, RK link, unrelated binding and OH, restore V1, compare all captured values, reject replay and settle a distinct valid voucher. Verify the active binding before and after restoring V1. Uniswap: execute a real V2 swap, capture reserves, LP state, token balances, allowances, registry, unrelated binding and OH, restore V1, compare committed state, execute another swap using an independent integer quote and verify upstream Pair code unchanged. Compare actual post-rollback state to committed state, not the pre-upgrade state. Before admitting V2, each application checks that a simulated unadmitted binding is rejected and the old binding remains active; this is not semantic validation of arbitrary admitted code. The earlier G6 mined failure tests distinguish atomic transaction failure from a committed transaction. No attempt to undo final transactions or roll back an incompatible data schema. Old versions must be independently reviewed for compatibility and known vulnerabilities before real use.

## 5. Evidence and acceptance gate

Run `pnpm run check`, then `npx hardhat test nodejs test/SecurityUpgrade.test.ts test/HermeneiaCaseStudy.test.ts test/UniswapCaseStudy.test.ts` (37 expected test cases: 6 new focused, 31 application including the existing G7 policy test). Run the full G7 regression list plus `test/SecurityUpgrade.test.ts` (92 expected tests). Existing case-study and architecture results remain in their own directories and new rollback cases do not change their scenario counts. JSON evidence in `results/revision-v2/security/` under `integrity-and-migration-*`, `hermeneia-rollback-*`, `uniswap-rollback-*` contains raw successful receipt hashes, costs, tested snapshots and source/configuration SHA-256. `hardhat_setCode` is local fault injection, not a mainnet attack technique; no RPC simulation is counted as a mined transaction. The gate requires successful compilation, type checking, 92 tests, and review of all three evidence reports. G9 uses controlled measurements from a pinned committed revision; these are pilot costs only.

| Requirement | Evidence |
| --- | --- |
| IR5 admission / IR12 trust | C11 optional profile; G3–G5.1 base configuration and negative security controls |
| IR6 data ownership / IR7 services | S06/S07 synthetic owner migration; G6 real application ownership |
| IR8 observation | Unchanged OH links, successful observed operations after migration and rollback |
| IR9–IR11 local configuration and administrative authorization | Existing G3–G7, plus S11 unauthorized restoration and C11 roles |
| IR13 compatible evolution | S06/S07/S10/S12 bounded staged migration, S11 matched application rollback |
| R2.5 / R2.6 | Explicit TCB and integrity limitations, actual committed-state restoration, migration/cancellation/recovery evidence |

Security and migration guarantees remain conditional and scoped to the checked scenarios. G8 does not update the base TLA+ state model; these extensions are evaluated separately. Do not present them as properties verified by the G4 TLC run.
