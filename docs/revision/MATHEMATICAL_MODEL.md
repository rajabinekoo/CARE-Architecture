# CARE v2 — Mathematical architecture model

Status: G2 design artifact. Companion to [Architecture Specification](ARCHITECTURE_SPECIFICATION.md) and [Validation Plan](VALIDATION_PLAN.md). This is a specification and a set of mathematical deductions, not a report of TLC runs or Solidity conformance. The submitted model and measurements remain unchanged.

## 1. Scope and modeling levels

The model describes responsibility ownership, configuration transitions, and the contract between resolution and execution. It does not specify the complete semantics of application code or the EVM. The base execution profile assumes that the kernel, authorities, admitted executable code and their administrators respect the specified interfaces and write boundaries. In particular, arbitrary delegated bytecode is not confined by this model. Section 9 defines the corresponding execution and trust boundary.

Use three distinct kinds of statements:

- **Definition / constraint (D):** a modeling choice or required property of a conforming architecture; not an empirical finding.
- **Proposition (P):** a deduction from specified definitions, transition rules and assumptions, with an explicit argument.
- **Verification obligation (V):** a property to be checked against the behavioral model, implementation or application; no successful verification is claimed here.

The full profile has six distinct logical role types. A physical implementation can co-locate role instances; the deployment mapping must then expose the loss of independent deployment or protection boundaries. Reduced profiles must identify omitted requirements. Throughout this document, the word independent is qualified by the object and operation under consideration.

## 2. Static vocabulary and responsibility ownership (D1)

Let `K, A, M, S, H, O` denote the sets of logical RK, RA, EM, SS, SA and OH instances. The sets are pairwise disjoint as *logical* roles. Let `E = K ⊎ A ⊎ M ⊎ S ⊎ H ⊎ O`. The system has one logical active kernel `k ∈ K`; replacing its physical realization is a migration, not an ordinary domain update. Let `D` be a set of stable functional domain identifiers, `C` a set of capability identifiers and `P` a set of principals. None contains the undefined marker `⊥`. Use `X ⇀ Y` for a partial function and `X → Y` for a total function. All finite executable bounds are chosen later, not imposed on the general mathematical model.

Define a set `Q` of concrete responsibility instances, typed by:

| Responsibility instance | Owner type |
| --- | --- |
| System coordination, active authority registry, global policy | RK |
| Local resolution and admission decisions of an authority | RA |
| Capability-specific workflow implementation | EM |
| Management of a shared dataset and its schema | SS |
| Provision of a reusable business service and management of its internal state | SA |
| Management of an observation interface/schema | OH |

`Owner : Q → E` is total for applicable responsibility instances and respects the table. For example, each RA owns its local configuration, even while inactive; the RK owns the choice of which RA is active. Two RAs declaring the same domain do not jointly own its active resolution decision: only the selected RA participates in system resolution. Two bindings using the same EM may refer to the same workflow implementation; their resolution decisions remain distinct. A responsibility instance is not a storage slot or a permission.

A physical realization defines `Realizes ⊆ E × Contracts` such that every applicable role instance has at least one realizing classifier. This is a relation, not necessarily a bijection. The full experimental realization uses distinct contracts for RK, RAs, SS, SA and OH. Ownership uniqueness is logical, not physical isolation.

## 3. Static domain and authorization parameters (D2)

- `DeclaredDomain : A → D`: immutable declared domain of each authority.
- `GlobalAdmin ∈ P`: direct administrator of RK.
- `DomainAdmin : A → P`: administrator of each authority.
- `ValidAuthority(a)`, `ValidModule(m)`: predicates for structurally valid deployed targets in the selected realization. In the initial EVM reference, validity includes nonzero address and deployed code; authority declaration/interface is also checked. This is not a proof of behavior.
- `Compatible(d,c,m)`: application-level predicate that module `m` satisfies the documented capability contract in domain `d`. The core does not automatically decide this predicate; it is a separate application obligation.

`DeclaredDomain` is not injective: successive authorities may declare the same domain. `DomainAdmin` is not required to be injective either. Independent administrators are a deployment choice; experiments claiming independent administration must use distinct principals. A global administrator has no implicit direct RA mutation privilege, unless also explicitly assigned that RA's administrator. Administrative replacement of an RA is nevertheless higher-level control over its domain.

## 4. Configuration state and well-formedness (D3)

Let configuration `σ = (R, J, B, G, L)` consist of:

| Symbol | Type | Meaning |
| --- | --- | --- |
| `R` | `D ⇀ A` | Active authority registry, owned by RK |
| `J` | subset of `A × M` | Local module admissions, owned by their RAs |
| `B` | `A × C ⇀ M` | Local capability bindings, owned by their RAs |
| `G` | application-defined configuration | Global RK policy including configured observation destination |
| `L` | application-defined configuration | Explicit SS/SA/OH permissions, links and configuration, owned by the relevant roles |

Write `R[d]`, `B[a,c]` for lookups, returning `⊥` when undefined. Let `J_a = {m ∈ M : (a,m) ∈ J}` and `B_a(c) = B[a,c]`. Configuration of inactive authorities remains in `J` and `B`. Define `WF(σ)` by the types above and the following constraints:

- **WF1 — Registration:** for each `d ∈ dom(R)`, `ValidAuthority(R[d])` and `DeclaredDomain(R[d]) = d`.
- **WF2 — Admission:** every `(a,m) ∈ J` has `ValidModule(m)`.
- **WF3 — Binding:** for each `(a,c) ∈ dom(B)`, `(a,B[a,c]) ∈ J`.
- **WF4 — Policy:** `G` and `L` satisfy the documented application/realization-specific configuration predicates. They do not duplicate ownership of `R`, `J` or `B`.

The base mathematical model treats target validity and authority declarations as stable during its configuration traces. Dynamic code changes, proxies and arbitrary external behavior require additional assumptions or checks. `Compatible` is deliberately not included in WF3: local admission must not be mistaken for automatic application compatibility. Define the stronger application condition `AppCompatible(σ)` separately: every active `(d,c)` resolved by `σ` satisfies `Compatible(d,c,Resolve_σ(d,c))`. It requires an external compatibility oracle or validation policy.

Initial state: `R = ∅`, `J = ∅`, `B = ∅`, and valid initial `G,L`. Deployment may instead initialize a preconfigured state satisfying WF; initialization must not bypass admission or authorization in the measured realization.

## 5. Resolution (D4)

Define `LocalResolve_σ(a,c) = B[a,c]` for admitted bindings, and `⊥` otherwise. Define the effective partial function:

```text
Resolve_σ : D × C ⇀ M
Resolve_σ(d,c) =
    B[R[d],c]    if d ∈ dom(R), (R[d],c) ∈ dom(B),
                    and (R[d], B[R[d],c]) ∈ J
    ⊥           otherwise
```

A request identifies `(d,c,payload)`; it does not select an arbitrary authority or module address. The RK chooses `R[d]`, the selected RA returns the local module, and RK transfers control to that returned target. A well-formed state makes the admission test in the definition redundant; the test makes the intended validity condition explicit. The reference contract may enforce it at update time rather than read time, subject to the trust assumptions. A local RA lookup may still succeed when that RA is inactive; only RK dispatch uses the active registry.

This supersedes the original `Domain : EM → RA` rule. The same module may be in both `J_a` and `J_b` without granting either authority control over the other. The new constraint is admission, not exclusive membership. Independent admission and binding are different transitions. No admission follows merely from sharing a code address or from a module self-reporting a domain.

## 6. Atomic configuration transitions (D5)

Write `σ --op(p,args)--> σ'` for a successful operation by immediate administrative principal `p`. Each row below specifies its preconditions and complete abstract write set; all unlisted fields and entries are unchanged. Rejected calls do not commit configuration writes (`σ'=σ`); EVM gas consumption, external transaction metadata and reverted logs are outside this equality. Successful idempotent operations, if allowed, may also leave configuration unchanged. Exact event and revert names are implementation details to be fixed in G3.

| Operation | Preconditions beyond well-typed arguments | Abstract effect |
| --- | --- | --- |
| `Activate(p,d,a)` | `p = GlobalAdmin`, valid authority, `DeclaredDomain(a)=d` | `R[d] := a` (register or replace) |
| `Deactivate(p,d)` | `p = GlobalAdmin`, active `R[d]` | remove `R[d]` |
| `Admit(p,a,m)` | `p = DomainAdmin(a)`, `ValidModule(m)` | add `(a,m)` to `J` |
| `Bind(p,a,c,m)` | `p = DomainAdmin(a)`, `(a,m) ∈ J` | `B[a,c] := m` |
| `BindBatch(p,a,entries)` | nonempty, no duplicate capabilities, each pair satisfies Bind guard; equal lengths if using parallel arrays | simultaneously apply listed `B[a,c]` updates |
| `Unbind(p,a,c)` | `p = DomainAdmin(a)`, `(a,c) ∈ dom(B)` | remove `B[a,c]` |
| `Revoke(p,a,m)` | `p = DomainAdmin(a)`, `(a,m) ∈ J`, no `c` with `B[a,c]=m` | remove `(a,m)` from `J` |
| `ConfigureGlobal(p,key,value)` | global policy authorizes `p` and update is valid | selected entries of `G` only |
| `ConfigureConcern(p,x,update)` | concern owner policy authorizes `p` and update is valid | selected entries of `L` for concern `x` only |

Here `c,d` must be valid non-sentinel identifiers in the realization. `BindBatch` has a single commit point; it is not a sequence of independently committed transactions. G3 will use the same guard for single and batch binding. For a binding count implementation, a derived quantity is `Count(a,m)=|{c∈C : B[a,c]=m}|`. A cached count must equal this quantity for all reachable states; rebind of the same target must not alter the count. Revocation checks zero count even on inactive RAs. Do not retain both a revoked binding and a runtime rejection as an alternative behavior.

Activation is an atomic pointer switch, not automatic state transfer. The base core permits structurally valid empty/partially populated RAs; an application requiring a complete set of capabilities validates it before activation. In this model, all RAs have already been constructed and have well-formed local configuration. Candidate preparation and business compatibility are preflight obligations, not implied by checking a `domainId()` interface. G3 should document this distinction. Domain deactivation, unbinding a missing capability, and revocation of a missing admission are specified to reject; admission of an already admitted module and binding of an identical target are allowed idempotent successes. These API choices refine the specification and do not change the architectural properties.

### 6.1 Write sets and authorization

The mutable addresses/entries in the abstract model are tagged by owner and kind: `reg(d)`, `admit(a,m)`, `bind(a,c)`, `global(key)`, `concern(x,key)`. Local metadata such as counts belongs to its RA; it may change only as a consequence of that RA's transition. Define `Δ(σ,σ')` as the set of changed abstract entries, using `⊥` to compare missing entries. For a local batch, `Δ ⊆ {bind(a,c): c is listed}`; metadata is separately recorded in the concrete representation. A denied operation has `Δ=∅`. An audit/event is not a configuration permission. Authorization must be tested with actual callers rather than inferred from the final state alone.

## 7. Derived propositions and proofs

The following statements concern the specified transition system, not all programs with a CARE-like interface.

### P1 — Preservation of well-formed configuration

**Claim.** Starting in a WF state, every successful core transition in §6 preserves WF; rejection preserves it as well. Assume stable static target validity, and that policy updates preserve their stated local predicates.

**Argument.** Activate changes one registry entry only after validating its domain and target; Deactivate removes an entry. Neither affects admission or binding. Admit adds a valid module pair. Bind and BindBatch add or replace mappings only with admitted targets; batch validity is checked for every entry. Unbind removes a mapping and cannot introduce an invalid one. Revoke removes only an admission with no referencing binding, preserving WF3. Global/concern updates leave the three routing fields unchanged and preserve WF4 by their guards. Rejection changes none of these fields. Thus each transition preserves WF; induction on trace length establishes the claim for every finite modeled trace. This is an inductive argument about the rules, not a proof that Solidity implements them.

### P2 — Valid and single-valued effective resolution

**Claim.** For any WF state and `(d,c)`, there is at most one result; if `Resolve_σ(d,c)=m≠⊥`, then there is exactly one active resolving RA `a=R[d]`, `DeclaredDomain(a)=d`, and `(a,m)∈J`.

**Argument.** R and B are partial functions, so the composition is single-valued by definition. WF1 and WF3 establish the remaining statements. This does not prove that `m` implements the intended application behavior. Admission in another authority cannot satisfy WF3 for `a`.

### P3 — Local reconfiguration and cross-domain resolution preservation

**Claim.** A successful local operation on authority `a` does not change `R`, any `J_b` or `B_b` with `b≠a`, or `G,L`. For every domain `d` with `R[d]≠a`, its effective resolution function is unchanged for all capabilities. If `a` is active, a successful binding update changes effective resolution only for its declared domain and the explicitly updated capabilities.

**Argument.** The write sets in §6 restrict all local operations to one authority. If `R[d]≠a`, either no active authority exists or the consulted authority's entire local configuration remains unchanged. If `R[d]=a`, single/batch binding and unbinding modify only the listed capabilities; admission and guarded revocation cannot change a pre-existing valid binding. An authority cannot be active under two distinct domain identifiers by WF1 and the functional declaration. Therefore the claim holds also when both authorities admit the same module. This is resolution locality, not business-state independence.

### P4 — Direct administrative noninterference

**Claim.** Let `p=DomainAdmin(a)` and `p≠DomainAdmin(b)` for distinct authorities `a,b`. A trace consisting only of direct local management calls made by `p` cannot change `J_b` or `B_b`. If also `p≠GlobalAdmin`, these local calls cannot change `R`; direct attempted activation/deactivation by `p` is rejected.

**Argument.** Every successful local write requires equality with the administrator of the target authority; attempts on `b` fail. Each successful call targets an authority administered by `p` and preserves all other authority-local entries. Activation/deactivation have a distinct global guard. Induction over these calls yields the claim. It does not cover powers held through additional delegated governance roles, arbitrary trusted EM execution or shared mutable external dependencies. A global administrator can alter effective resolution by replacing the active authority without directly editing its old binding map.

### P5 — Authority replacement locality

**Claim.** For `Activate(p,d,a_new)` or `Deactivate(p,d)`, all `J,B` entries are preserved, and all `Resolve(d_other,c)` with `d_other≠d` are unchanged. After deactivation, no capability resolves through RK for `d`. After replacement, resolution uses only `a_new` and its prepared bindings.

**Argument.** The only modified registry entry is `R[d]`. Substituting into §5 proves the claim. The old authority remains independently configurable but inactive unless reactivated. This is not proof of readiness, availability or safe migration of application data.

### P6 — Commutativity of independent local changes

**Claim.** For two valid local core operations `u` on authority `a` and `v` on authority `b≠a`, if both are enabled in the same WF state, executing `u;v` or `v;u` yields equal abstract configuration states.

**Argument.** Each operation's guard reads only immutable parameters and the local admissions/bindings of its own authority; its write set is confined to that authority. Neither changes the other's guard or effect. Hence the operations remain enabled and commute entrywise. This includes distinct authorities sharing module addresses. Equality excludes ordered events, gas, block metadata, application state, and external governance side effects. EVM transactions are serialized; the test obligation is both transaction orders, not literal simultaneous execution. A similar argument applies to two global activation operations targeting distinct domains with stable validity. No general commutativity is claimed for arbitrary upgrades, shared-state writes or overlapping local operations.

## 8. Data, services, observation and dependencies (D6)

Let `Data_s` be shared datasets owned by `s∈S`, and `Private_h` be service-private state owned by `h∈H`. Each dataset has a unique logical owner; dataset identities are disjoint even if their values are equal. Define application state `X=(X_shared,X_service)` separately from architectural configuration `σ`. Global policy lives in G, not in X merely because it is persistent. No workflow owns these datasets simply by calling them.

For dataset `z`, operation `op`, caller principal `p` and application context `ctx`, define `CanRead(p,z,op,ctx)` and `CanWrite(p,z,op,ctx)` from the dataset owner's policy. These are authorization predicates, not ownership functions. A write additionally satisfies the dataset's operation guard and integrity rules. Service operations likewise use `CanInvokeService(p,h,op,ctx)` and the service's own transition relation. Public, RK-only and mixed policies are permitted. Separate shared-data mutation from administrative configuration mutation. Authorization is evaluated using the actual immediate caller; an EM logically initiating a call under delegation is not its EVM caller address.

Define `Uses ⊆ M × H`, `Reads ⊆ (K ∪ M) × S`, and `Produces ⊆ (K ∪ A ∪ M ∪ H) × O` as logical potential relationships, subject to configured permissions for concrete execution. Neither a read, write, service use nor an emitted event changes `Owner`. OH ownership includes observation policy; authorized producer identity alone does not establish truth of its payload.

For the normal logical dependency relation `N`, require:

```text
N ⊆ (K×A) ∪ (K×M) ∪ (K×S) ∪ (M×S) ∪ (M×H)
     ∪ (K×O) ∪ (A×O) ∪ (M×O) ∪ (H×O)
```

Direct users of public SAs are external actors, not role-level edges. Management, relinking, callbacks and concrete EVM traces are separate relations. Application dependencies outside this base relation must be documented and the affected structural claim qualified. For example, SA→SS is not a normal dependency in the full base profile.

### P7 — Acyclic normal dependency graph

Assign ranks `rank(K)=0`, `rank(A)=rank(M)=1`, `rank(S)=rank(H)=2`, `rank(O)=3`. Every allowed edge strictly increases rank. A directed cycle would require rank to strictly increase and return to its starting value, a contradiction. Thus N is a DAG. This argument does not imply runtime acyclicity, memory isolation or absence of reentrancy. RA returns a target; RK, not RA, invokes the EM.

## 9. Execution and evolution obligations (D7 / V)

A dispatch frame records `(domain, capability, authority, target, immediateCaller, value, payload)`. Its authority and target are selected at the point of resolution from the then-current configuration. A successful dispatch must use the recorded target; nested frames resolve independently from the configuration at their own dispatch points. An execution need not still match the active mapping at its return point if an allowed nested operation changed that mapping. No implementation conformance is inferred merely from a saved target variable. For bounded checking, G4 must explicitly state whether management is allowed within nested frames; initial tests use independent management transactions plus nested execution with fixed configuration. In-transaction configuration mutations and arbitrary delegated writes are not established by that abstraction.

In the EVM profile the selected module is invoked with `delegatecall`: the frame retains immediate caller and value and uses RK's address/storage context. External calls by that delegated code use RK's address as immediate caller. A nested external call back to RK starts a new frame and may have RK as immediate caller; it is not automatically authorized as the original user. Plain routing does not restrict payload selectors; a selector-restricted profile adds a documented predicate and enforces it equally in relevant baselines.

A kernel integrity policy can require `Approved(address,codeHash)` at dispatch in addition to local admission. Its global approval update is a separate global authorization operation in the enhanced profile, with an explicit cost and administrative dependency. Code-hash validation is not behavioral validation, and proxies or onward delegation require further assumptions/checks. The base profile has no mandatory global approval for each local admission. In both profiles, approved malicious code is still a counterexample to unconditional storage/permission isolation under delegation.

**P8 — Conditional identity preservation.** If the physical RK and service/dataset identities stay unchanged, their access policy depends on the immediate caller RK, and compatible new module code uses the same external calls and permissions, replacing the local binding does not require updating those identity-based permissions. This follows from delegated call semantics and the local transition write set. It does not imply that a new module requiring additional privileges is already authorized, that data invariants hold automatically, or that migration to a new RK preserves signatures/allowances. Diamond delegation can have this same property.

Define an application invariant `I(X,σ)` and a task-specific expected postcondition `Post(X_before,X_after,σ_before,σ_after)`. A compatible upgrade should preserve the declared invariants and required data/permission postconditions. This is a **verification obligation**, not a consequence of P1–P8. The same applies to successful rollback to a compatible previous target and recovery from interrupted multi-transaction migration. Failed atomic management/activation calls have no committed configuration writes under EVM revert semantics. A rollback of a binding alone does not undo committed business state. Kernel migration, schema transformation and service relinking require explicit application protocols, progress states and recovery tests (S04, S07, S10–S12 in Validation Plan).

Observation operations have a configured failure policy: handled failure permits committed business success when a record attempt ordinarily reverts and the enclosing transaction completes; transaction-critical failure requires the enclosing operation to revert. Model the policy separately from observation ownership. Do not infer liveness under arbitrary out-of-gas, or claim factual authenticity of arbitrary reports. Direct SA invocation may observe without an EM frame.

## 10. Status of the original five structural properties

| Original ID | v2 interpretation | Mathematical status | Explicit boundary |
| --- | --- | --- | --- |
| DP1 | Unique responsibility-instance ownership | D1 typing/total-function constraint | No claim about development effort or physical isolation |
| DP2 | Domain-scoped centralized resolution | D4 plus P2, P3, P5 | No claim that a registry cannot realize the same behavior |
| DP3 | Independent shared-data ownership | D1/D6 ownership and authorization separation | No automatic state compatibility or migration |
| DP4 | Independent shared-service ownership | D1/D6 ownership separate from consumption | No automatic service independence from all external dependencies |
| DP5 | Structural observation separation | D1/D6 and policy in §9 | No universal failure isolation |

Retain these identifiers for manuscript traceability. P1, P3–P6 add transition-level deductions rather than relabeling ownership definitions as nontrivial theorems. P7 follows from the graph restriction and P8 from stated execution assumptions. None independently demonstrates lower gas, improved human productivity or universal security. Such effects must be measured or qualified in the later evaluation.

## 11. Implementation and behavioral-model correspondence (planned)

Keep the original `formal/CARE.tla` and its published run untouched until G4 introduces the explicitly versioned model. The following is the intended abstract-to-concrete mapping for G3/G4, not a statement that the methods already exist:

| Abstract element | Target interface / observation |
| --- | --- |
| R, DeclaredDomain | `RuntimeKernel.authorityOf(d)`, `IResolutionAuthority.domainId()` |
| Activate, Deactivate | RK registration/replacement and new domain deactivation operation |
| J | RA independent admission query and admit/revoke operations |
| B | `moduleOf(c)`, `bind`, `bindBatch`, new `unbind` operation |
| Count | Optional RA reference-count representation; compare to enumerated tracked capabilities |
| Resolve | RA `resolve(c)` plus active RK dispatch; distinguish absent local mapping and inactive domain |
| GlobalAdmin, DomainAdmin | Immediate caller, immutable administrative principals in base profile |
| G,L | Documented configuration and concern permission/link getters |
| X | Case-study shared datasets and private service state |
| Dispatch frame | Model-derived expected module, observed return data, caller/value/address probes; nested traces |
| Rejection | Reverted transaction and unchanged tracked configuration/business state as applicable |

TLA+ should distinguish accepted operations from rejected attempts and preserve sufficient pre-state/action metadata to check locality and authorization. Merely making an unauthorized action disabled does not test the Solidity rejection path. Candidate finite bounds include two domains, two authorities declaring one of those domains plus one for the other, at least two capabilities, reusable modules, distinct global and local principals, and user/attacker. At least one replacement authority is needed to exercise P5. Choose multiple practical bounded configurations and publish exact bounds; no target state count is a success criterion. Model nested frames separately or with explicit finite stack depth; never silently equate a single execution variable with arbitrary recursion. The test oracle must compare inactive RA state too, not only effective bindings.

## 12. Initial verification traceability

The following matrix plans evidence for all 13 requirements. `D` and `P` refer to the mathematical content here; `TLC`, `Test`, `Review` and `Application` refer to work still to be completed. A definition or deduction in this document is not a passed implementation test.

| IR | Model basis | Planned evidence / remaining assumptions |
| --- | --- | --- |
| IR1 | D1, DP1 | Review role/deployment mapping; no inference of physical uniqueness |
| IR2 | D1, D4, D6 | Review code ownership and dispatch traces; trusted interfaces |
| IR3 | D2, WF1, P1/P2 | TLC registration invariant; C03/C05 positive and negative tests |
| IR4 | D4, P2 | Type-level result; TLC and C02/C09 model-derived tests |
| IR5 | WF2/WF3, P1/P2 | TLC admission invariant; C02–C04; separate application compatibility tests |
| IR6 | D6 | TLC for selected authorization abstraction; C07 and case-study tests; policy-specific |
| IR7 | D1/D6, DP4 | Review and S04/S06, state and dependency comparisons |
| IR8 | D6/D7, DP5 | C08 tests; TLC for selected failure policy, not all observation semantics |
| IR9 | D5, P3/P6 | TLC transition/frame properties; C04/C09, S09 |
| IR10 | D2/D5, P4 | TLC action authorization, C01/C03/C07/C08; trusted administrative/execution boundary |
| IR11 | D2/D5, P4/P5/P6 | TLC replacement/deactivation; C01/C05 and S05/S09 |
| IR12 | D7, P8 | C06/C10/C11 execution identity, integrity and adversarial tests; TCB assumption |
| IR13 | D7, P8 (conditional) | Application postconditions and S04/S07/S10–S12; no general migration proof |

## 13. G2 handoff and design decisions

The model separates domain identifiers from authority identities, introduces partial effective resolution, independent admission, direct actor authorization and explicit frame/write-set rules. It supersedes the exclusive-domain model for the revision only. Core implementation is next: implement the specified management transitions and tests before optional integrity policies or case-study migration. In particular, reference counts (if used), duplicate-batch rejection, missing-entry behavior and activation preparation must match §6. The proof arguments are manual deductions; they have not been independently peer reviewed, mechanized or executed by TLC. No new measured results or manuscript edits are included. Record any later design adjustment here and update the affected tests, model and evidence matrix rather than silently changing the meaning of an invariant.
