# G6b — Independent upstream-core application: Uniswap v2

Status: implementation and test protocol; results must be produced by running the suite. This is a research integration of an independently developed open-source subsystem, not an upgrade of deployed Uniswap, a complete Uniswap port, or a claim that Uniswap endorses CARE.

## Provenance and reproducibility

- Upstream: https://github.com/Uniswap/v2-core (GPL-3.0). Public package: https://www.npmjs.com/package/@uniswap/v2-core, exact version `1.0.1`. Official artifact usage: https://developers.uniswap.org/docs/protocols/v2/guides/getting-started.
- Reference semantics: https://developers.uniswap.org/docs/protocols/v2/concepts/pools, https://developers.uniswap.org/docs/protocols/v2/concepts/swapping, https://developers.uniswap.org/docs/protocols/v2/concepts/architecture, https://developers.uniswap.org/docs/protocols/v2/concepts/pricing.
- Install with `pnpm install --no-frozen-lockfile`; retain the generated `pnpm-lock.yaml`. The study deploys Factory creation bytecode from the published package and uses its CREATE2-created Pair, not a local imitation. Both deployed runtime bytecodes are compared byte-for-byte via Keccak-256 against the packaged artifacts, on every fixture/pair. The upstream compiler is 0.5.16; the local wrappers and all matched routing profiles retain the repository's 0.8.28/Cancun/optimizer settings. The upstream artifacts are identical across profiles; their separate compiler version is not a treatment variable.
- The package version and reported license, artifact and selected source SHA-256, runtime hashes, Git status/commit, local source/configuration SHA-256, and receipt data are saved in `regression.json`. No upstream source is copied into the MIT wrappers; only narrow ABI declarations and independent workflow integration code are added. Keep upstream license and notices with any redistribution of its artifacts/source; do not relabel them MIT. The package lock is required for reproduction. No upstream commit identity is inferred from the package version; archive and lockfile hashes establish the selected source identity.
- The published package was selected before running the new experiments. The independent upstream core's own original test suite is not replaced by these integration tests. If upstream source tests are later run, use their original toolchain and report separately. The study is locally deployed, not a mainnet fork or production benchmark.

## Architecture and roles

| Role | Actual implementation / ownership |
| --- | --- |
| RK | RuntimeKernel; matched alternatives use DomainKeyedRegistry or HierarchicalRouter. Stable ERC20/LP allowance spender and routed execution identity. |
| RA | Three independently administered ResolutionAuthority instances in CARE (pools, liquidity, swap); matched alternatives use local admins and shared resolution ownership. |
| EM | UniswapPoolModule, UniswapLiquidityModule, UniswapSwapModule (V1/V2). Orchestrate upstream calls, validate deadline, amounts and slippage, transfer user inputs atomically. |
| SS | UniswapStudyState: canonical upstream factory reference and registered application-pool index, bidirectional token mapping, count, writer authorization. Shared by all EMs, not token custody, LP accounting or reserve storage. |
| SA | Actual published UniswapV2Factory and UniswapV2Pair bytecode; factory owns its canonical index, pair owns reserves, LP ERC20 state, fee-adjusted invariant, and native events. Test ERC20 assets implement the ordinary token interface. |
| OH | Existing standalone ObservationHub, independently administered; authorized routed entry records operation domain/capability/caller and hash of result. Native Pair events are preserved. No fake forwarding from unmodified upstream services. |

Pool registration creates a missing upstream pair or adopts an existing canonical pair. It is permissionless through the application; unauthorized direct writes to SS fail. Duplicate registration fails. This index scopes the routed application, not the upstream protocol's public authorization. The stable entry can route operations on multiple registered pairs; tests cover one pair per fresh fixture. The EM lock uses a common namespaced slot in the entry and protects the local workflows against nested wrapper invocation; it is not a sandbox or a claim about all external callbacks. Uniswap retains its own lock. Approved delegatecall code remains trusted.

## Controlled comparison and reference equations

All three profiles run the same application modules and test token implementations, published Factory/Pair artifacts, logical initial state, users, approvals, fee-off protocol setting, SS and OH policy, and identical operation amounts. Constructor immutables embed distinct deployment addresses in local modules; their complete runtime bytes therefore need not match. The upstream Factory/Pair runtime hash must match exactly, and local workload source and compiler settings are identical. We do not claim a control without SS or OH here. Keep this study's source/bytecode/gas results separate from Hermeneia and the synthetic workload.

For exact input `i`, input reserve `x`, output reserve `y`, the wrapper quote uses integer floor:

```
out = floor(997*i*y / (1000*x + 997*i))
```

The pair independently checks its invariant; the test oracle computes expected outputs and checks the adjusted inequality `(1000*x + 997*i)*(y-out) >= 1000*x*y` as well as reserve and user balance changes. Initial equal reserves of 1,000,000 each imply LP supply 1,000,000 and user shares 999,000 (the original pair locks 1,000 minimum shares). A 100,000 share redemption before fees gives 100,000 of each asset. V2 substitutes full-precision `Math.mulDiv` for multiply/divide; the inputs are already bounded to uint112 reserves and amounts so no overflow flaw in V1 is claimed. This is a compatible implementation change with identical integer semantics on the supported domain, not an economic change.

## Planned scenario matrix (three matched profiles each)

| ID | Test and evidence |
| --- | --- |
| U01 | Adopt an existing permissionlessly created canonical pair; verify both deployed upstream bytecodes, shared registry, duplicate and unauthorized direct registration rejection; mint and burn real LP shares, reserve/LP accounting, and routed OH result payload hashes. |
| U02 | Exact-input swaps in both directions before/after compatible swap EM replacement; independent quote and adjusted invariant, actual balances/reserves, slippage rejection, unauthorized administration rejection; preserve allowance spender, LP shares, pool registry and unrelated bindings. |
| U03 | Mine failures through G4CallHarness, first after token0 transfer but before token1 transfer completes, second after successful upstream mint but before accepting minimum shares. Require expected revert selector; compare pre/post balances, reserves, supply, allowances and registry count; require no persisted logs from business contracts or OH; retry successfully. |
| U04 | Replace independent OH without changing Pair; reject spoofing and unauthorized destination change; ordinary forced observation failure leaves valid swap intact; show upstream direct swap rejects missing input and then succeeds with prepaid input and native logs, not application OH logs. |

These are 12 new tests, expected full staged suite count 68 if all pass. Each scenario is repeated on each profile with logical result equality asserted in the after hook. Measured selected receipts are engineering evidence, not the final G9 benchmark. The tests do not prove all Uniswap behavior or all security properties. The upgrade experiment additionally compares simulated outputs for identical inputs and unchanged reserves on both versions. Actual transactions use a single direction before and the reverse direction after, each with its independently computed expectation; it is not a matched gas comparison of two swap directions.

## Scope and limitations

- Ordinary ERC20 tokens only; fee-on-transfer, rebasing, malicious tokens, native ETH/WETH, flash swap callbacks, multi-hop routing, permit workflows, price oracle usage/manipulation resistance and protocol-fee enablement are outside this integration's test scope. The original deployed pair still implements its own mechanisms, including native events, permissionless entry points and cumulative prices. No claim is made that the wrapper exposes every upstream feature.
- Direct upstream interactions can bypass SS registration, EM slippage/deadline validation and OH. The direct swap test deliberately demonstrates this boundary. In that test only, transfer and swap are separate transactions in an isolated deterministic local chain; do not use that pattern as a production trading workflow. Pair-native events remain independently observable. No change to upstream bytecode is required for application OH replacement.
- Liquidity inputs use token0/token1 ordering and exact reserve ratio for initialized pools, not the complete Uniswap router's automatic ratio optimization. The wrapper rejects already-present LP tokens at the pair before removal. Unsolicited token transfers and atypical balance/reserve mismatches are not evaluated. This is a scoped research application, not a production router.
- Study uses two independent code origins (Hermeneia-derived and actual Uniswap upstream core) but application wrappers and comparison controls remain author-designed. Generality beyond those cases remains an empirical question. The source-level change and lifecycle experiments in G7–G9 are still required.

## Running

```
pnpm install --no-frozen-lockfile
pnpm run check
npx hardhat test nodejs test/UniswapCaseStudy.test.ts
```

Then rerun the previous 56 staged tests plus the new file (or use the explicit staged command supplied with the patch). Preserve the lockfile and `results/revision-v2/case-studies/uniswap-*/regression.json`. A report is emitted only after all scenario bodies complete and cross-profile facts match. Runtime equivalence, compilation and execution are not claimed until the actual run succeeds. The test report should be audited before the G6b commit.
