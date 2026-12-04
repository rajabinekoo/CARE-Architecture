# G3 — Core implementation v2

Status: implementation and test sources prepared; execution gate pending. This change does not revise the manuscript, the published formal model, or any submitted numerical result.

## Management API

| Abstract transition | Solidity interface | Direct administrator |
| --- | --- | --- |
| Activate / replace | `RuntimeKernel.registerDomain(d, ra)` | RK |
| Deactivate | `RuntimeKernel.deactivateDomain(d)` | RK |
| Admit | `ResolutionAuthority.admitModule(em)` | RA |
| Bind / rebind | `ResolutionAuthority.bind(c, em)` | RA |
| Batch bind | `ResolutionAuthority.bindBatch(c[], em[])` | RA |
| Unbind | `ResolutionAuthority.unbind(c)` | RA |
| Revoke | `ResolutionAuthority.revokeModule(em)` | RA |

`isAdmitted(em)` exposes J; `moduleOf(c)` exposes B; `bindingCount(em)` exposes the derived count. Each binding update maintains the old and new counts. Same-target binding and repeated admission are idempotent and do not emit a new mutation event. Unbinding emits `CapabilityBound(c, old, address(0))`. Revocation fails while the count is nonzero, including in an inactive authority. Registering an authority checks its deployed code and domain declaration; completeness and behavioral compatibility of a candidate are preflight application obligations. Deactivation changes only RK's domain pointer; old admissions and bindings remain. No automatic transfer of configuration occurs. Only the local RA administrator can modify its local configuration, even if it is inactive. The global administrator may replace its pointer but has no automatic direct RA write permission.

The full v2 profile uses independent principals. Base-profile trust assumptions remain: administrative approval is not proof of safe behavior; delegated modules and active authorities are trusted; target code and authority declarations are assumed stable in the configuration model. `resolve` relies on the binding/admission invariant maintained by RA's mutators; it does not add another admission SLOAD on every dispatch. The RK's routing and delegatecall path is unchanged. Capability IDs do not authorize a particular function selector. A separately evaluated integrity policy, selector policy, global application policies, stateful SS/SA and service migration remain later work.

Batch binding rejects duplicates in arbitrary input order. The initial reference implementation uses pairwise checking in calldata (quadratic comparison count, no additional persistent scratch state); this is suitable for the existing small controlled batches but is not a claim of scalable arbitrarily large atomic batches. Record the cost during G9 and match duplicate semantics in comparison baselines. All batch writes and emitted logs revert if any entry fails. Splitting a large change across transactions is not equivalent to a single atomic batch.

## Test gate

Run in the repository with dependencies installed (Node supported by the pinned Hardhat version):

```bash
npm install
npm run check
npx hardhat test nodejs test/Architecture.test.ts test/Security.test.ts test/CoreV2.test.ts
```

The new `CoreV2.test.ts` contains six targeted test cases covering C01–C06. Existing architecture and adversarial tests are migrated to explicit admission; the malicious delegated-module tests are deliberately retained. C07–C08 have existing partial coverage; expanded application policies, nested model-derived traces (C09–C10) and the optional integrity profile (C11) are not claimed as completed. Negative calls assert rejection and check tracked configuration; the full generated transaction trace and mined-failure coverage belong to G4. Execution identity probes are test-only and use calls through the kernel, not direct module invocations. No TLA+ v2 model or proof of arbitrary bytecode correctness is included here.

## Preliminary benchmark compatibility

Existing E1–E5 call sites explicitly admit before binding. E2 records admission separately; E3 includes admission in partition costs; E4 records new module admission separately from replacement and exposes their sum in the preliminary summaries. E1/E5 are dispatch comparisons, not complete setup cost measurements. Revocation, policy verification and full lifecycle accounting are deferred. The old baselines are not yet feature-matched and must not be used to claim management-cost superiority. New runs write to `results/revision-v2/`; original `results/` and `formal/` evidence stays intact. The preliminary figures can be generated with explicit paths:

```bash
./run-evaluation.sh
CARE_PAPER_DATA_DIR=results/revision-v2/paper-data CARE_FIGURES_DIR=results/revision-v2/figures python scripts/generate-paper-figures.py
```

The G3 implementation is a change to the reference artifact, not an in-place migration of existing deployed v1 contracts. The original code and measurements remain reproducible from the submitted version/tag. No numeric results are supplied by this patch. G3 is accepted only after successful compilation, type-checking and execution of the targeted suite. Any failures must be resolved before proceeding to G4.
