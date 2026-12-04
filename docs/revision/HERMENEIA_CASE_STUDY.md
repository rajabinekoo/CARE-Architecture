# G6a — Hermeneia-derived stateful application case study

**Status:** implementation and selected regression protocol prepared; completion requires Solidity compilation, TypeScript checking, and successful EVM tests. G6b (independent application subsystem) and the original upstream regression run remain open. No final empirical results are asserted by this document.

## 1. Source and experimental scope

Hermeneia is an existing author-developed NFT marketplace protocol, not an independently operated industrial deployment. The supplied archive `Hermeneia-Protocol-main.zip` identifies commit `5ccc86316bbb5cb053eb30378890692c1795398d` in its ZIP comment. SHA-256: `c8b039feaf54953b16528d642aeb5c9c15216f3d1f57dc9f24a97442c0609832`. `contracts/case-studies/hermeneia/PROVENANCE.json` records per-file source hashes, including the two upstream regression files. Archive identity is not a claim about a remotely verified Git history. Keep the original archive and upstream lockfile separately in the final reproducibility package.

The original factory, issuance, marketplace, collection, architectural link, EIP-712 and typed message libraries are adapted from the pinned source rather than replaced by synthetic arithmetic examples. The original source is AGPL-3.0; derived case-study code retains that license and its complete license text. CARE's existing MIT core is unchanged. The application experiment and combined derivative work should be distributed under applicable AGPL terms; do not present the entire combined artifact as MIT-only. The OpenZeppelin dependency is MIT licensed.

The adaptation targets the CARE evaluation compiler (Solidity 0.8.28, Cancun, optimizer 200); the upstream project uses 0.8.34 and OpenZeppelin `^5.6.1`. Pin OpenZeppelin 5.4.0 for this experiment and regenerate/commit the lockfile. ERC1155 authorization checks are spelled out using the 5.4.0 API. The marketplace guard uses an explicit namespaced storage slot shared by its V1/V2 code, avoiding accidental collision with entry-point storage. It is not a general cross-domain lock. This is a new research deployment, not an in-place migration of existing Hermeneia clones or storage. Upstream metadata, ERC1155 balances, approvals, signer and message semantics are preserved in the selected scenarios; global-policy management and observation failure handling are intentionally adapted.

## 2. Full six-role realization

| Role | Concrete realization | Owned responsibility |
| --- | --- | --- |
| RK | `HermeneiaKernel` extends CARE `RuntimeKernel` and common `HermeneiaPolicy` | Stable execution identity, domain registration, global signer/fee policy and OH link |
| RA | Three `ResolutionAuthority` instances | Local admission, bindings, reference counts and resolution per Factory, Issuance, Marketplace |
| EM | `HermeneiaFactory`, `HermeneiaMinting`, `HermeneiaMarketplace` / V2 | Workflow validation, signed requests, CREATE2 cloning, asset and payment orchestration |
| SS | `HermeneiaState` | Versioned implementation registry, collection/version registry and two independent consumed-nonce datasets |
| SA | `HermeneiaCollection` clones; ERC20 test currency for settlement | ERC1155 balances, approvals, metadata, ownership and direct token operations; ERC20 balances/allowances |
| OH | `HermeneiaObservationHub` | Generic observation event schema, producer authorization, observation destination and failure-injection configuration |

There are three independent local administrators; the global administrator controls activation and policy. The factory's implementation registration remains a global application operation, as in the source; it is not granted to the factory RA administrator merely because that actor binds the factory EM. OH has a separate administrative principal. SS operational writes originate only from the stable entry point. Global and domain administrators have no direct write permission on SS. All six roles remain present in the CARE realization; none are silently removed for gas savings.

The SS owns actual typed mappings and integrity checks: monotonic version numbering, registered collection/version relationship, duplicate registration and one-time nonce consumption. Mint and voucher nonce namespaces are independent and scoped by collection. The module checks the request and signature, then SS checks the state transition. The SS permits nonce consumption for compatible external collections (upstream real-inventory settlement supports external ERC1155); it does not purport to certify those collections. It does not own token balances or allowances.

Modules hold an immutable SS reference. In delegated execution, the module invokes external SS and SA with the entry point as immediate sender. The original caller is preserved for signature/redeemer/owner validation. This permits compatible EM replacement without rewriting SS records, changing service links or rotating token approvals. Immutable address differences across separate deployments mean raw module runtime bytecode can differ even with identical source/compiled template; compare code with immutable references normalized or use artifact hashes, not a false raw-bytecode equality claim.

## 3. Observation boundary (OH is not a library)

The original observation library emitted business events at the RK address and routed collection observations through RK. The adapted `HermeneiaObservation` library is only a forwarder: it reads the current OH address from the stable entry, and forwards the event. The normal `ObservationRecorded(eventType, emitter, data)` logs are emitted at the independent OH contract. It accepts actual entry-originated calls or registered collection-originated calls. The emitter is derived from `msg.sender`, not user input. The OH owns the producer policy and generic event envelope; producers retain the event-specific payload semantics. The registered collection set is read from SS (an explicit OH -> SS read dependency); no business dataset writes are authorized to OH. Collection's native ERC1155 events remain emitted by the service itself.

Delegated EM -> OH: the observed emitter is the stable RK. Direct SA -> OH: the observed emitter is the actual collection. Both read the same current observation destination, so changing OH does not require updating every existing service or adding every collection to a new manual allowlist. Collection/EM code still depends on the stable entry's observation link, and OH depends on SS for producer membership; distinguish physical call traces from logical business dependencies. In particular, do not claim a physically acyclic call graph.

Ordinary OH reverts do not abort business operations in this research profile; a `BusinessObservationFailure` event at the forwarding contract exposes the failure. No guarantee is claimed for arbitrary malicious targets, resource exhaustion or callbacks. This is an intentional change from the original's observation behavior, applied equally to all profiles. Neither the OH nor the SS is a sandbox for malicious admitted EMs: `delegatecall` grants the module the entry's authority.

## 4. Controlled comparison

Use the same application code, typed message format, policy mixin, SS implementation, collection and currency contracts, OH implementation, fee (250 bps), initial logical state and regression trace for three routing profiles:

- `HermeneiaFlat`: G5 domain-keyed entry and table in one contract.
- `HermeneiaHierarchical`: G5 dispatcher plus shared domain registry.
- `HermeneiaKernel`: G3 CARE RK plus three independent RAs.

All profiles retain SS, SA and OH to isolate the routing/ownership variable. These controls are not claims about every possible implementation of those architectures. Compare full concern co-location/ablation separately in G7/G9, keeping application obligations equivalent. An independent per-domain hierarchical implementation is routing-equivalent to CARE; do not claim novelty simply by naming it differently.

## 5. Ported business regression protocol

`test/HermeneiaCaseStudy.test.ts` exercises four scenarios for each profile (12 tests), using actual EIP-712 signatures, native token contracts and mined transactions. The cases are derived from named upstream tests in `test/Marketplace.BusinessScenarios.ts` and `test/CollectionFactory.Collection.ts`:

| ID | Upstream behavior / test family | Required oracle |
| --- | --- | --- |
| H01 | deterministic collection deployment, owner-only signed issuance, metadata freeze/unfreeze, direct burn | predicted clone address matches, SS version and nonce correct, invalid signature/expired request/unauthorized direct mutation rejected, mint balance 5 then 9, independent voucher/mint nonce namespaces, physical OH logs |
| H02 | paid lazy listing, real listing, seller redemption, zero-price distribution, metadata freeze | same initial and final token/currency amounts across profiles; 1000 payment split 975/25, 999 split 975/24; invalid caller/signature, missing funds/approval rejected; frozen real transfer succeeds and lazy mint blocked; pre-upgrade signed voucher accepted, old nonce cannot replay and approvals/other domain bindings unchanged |
| H03 | atomic payment failure during settlement | after successful validation, forced ERC20 transfer failure reverts the inner call in a mined outer harness transaction; NFT, SS nonce, allowance and logs unchanged; the identical signed voucher can succeed on retry |
| H04 | direct and delegated observations | unauthorized emitter rejected; independent OH destination replaced; direct and delegated events arrive at new physical OH, ordinary failure does not revert authorized business effects, no service relinking required |

H02's Marketplace V2 replaces the original fee multiplication with `Math.mulDiv` (same floor rounding for the tested valid range; avoids intermediate product overflow). The change is an actual compatible implementation evolution, not a change to the routing API or data owner. V2's marker is a test-observable version; it is not a code-integrity guarantee. Regression scope is intentionally bounded; full upstream parity, alternate token semantics, adversarial callback handling and migration compatibility are not established by these tests.

The same `test` body executes for each profile. Expected results are asserted independently, then final logical facts are compared across profiles. Event assertions check physical emitter addresses, event keys and selected exact payloads. Receipt gas is collected for selected successful operations only as engineering evidence, not as G9 lifecycle totals. The original upstream tests are not claimed to have run. Before manuscript submission, run the source project's suite separately with its own toolchain and retain the output; do not conflate source tests with the adapted suite. G6b remains necessary for the independent source/application requirement.

## 6. Reproduction

```sh
# New exact dependency in package.json; regenerate lockfile in the user's environment.
pnpm install --no-frozen-lockfile
pnpm run check
npx hardhat test nodejs test/HermeneiaCaseStudy.test.ts
```

Expected count is 12 tests (not an observed result until execution). Re-run the preceding 44 regression tests too; their definitions and historical results are not changed. The `after` hook records `results/revision-v2/case-studies/hermeneia-*/regression.json` only if all 12 scenarios have completed and their final facts agree, with per-file hashes, Git status and transaction receipts. Preserve the output directory and lockfile. Run clean-commit evidence collection again in G10. This package is not production-ready or a migration script.

## 7. Next evidence gates

- G6a: compiler and TS checks; all 12 app scenarios and 44 previous tests pass; review raw regression evidence. Run the original upstream suite separately when its own compiler/dependencies are available.
- G6b: select, pin, license and port a separate independent open-source subsystem with meaningful real workflows, not a second synthetic marketplace. Do not mark the entire G6 gate complete on the basis of Hermeneia alone.
- G7: predefine structural write sets, source changes, deployment/administrative scope and unrelated regressions; compare S01–S09. Include separate concern-ablation profiles for SS/OH and appropriate matched tasks (not merely counting boxes).
- G8: test incompatible activation, rollback and controlled SS/service migration with explicit availability, nonce and permission recovery. The existing clone-link API is retained but no migration procedure is yet exposed by these entry points.
- G9: full gas/lifecycle accounting under controlled workloads and equal application behavior; H01–H04 are application engineering checks only.
