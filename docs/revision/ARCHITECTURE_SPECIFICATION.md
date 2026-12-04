# CARE Architecture Specification v2.0

Status: engineering specification for the second manuscript revision, proposed design baseline.
Scope: architecture and reference-realization requirements; not a report of completed v2 implementation or experiments.

This document is the design authority for the revision. The mathematical model, TLA+ model, Solidity realization, experiments, and later manuscript must agree with it. Changes to this specification require an explicit design decision and corresponding updates to affected verification obligations. Preserve the submitted artifact and its results unchanged.

## 1. Purpose and design motivation

CARE (Responsibility-Oriented Architecture for Domain-Scoped Resolution in Modular and Upgradeable Smart Contracts) separates the responsibilities that determine how a modular smart-contract system operates and evolves.

The original design addresses a practical problem: a single upgradeable dispatch contract can grow into a large shared decision space. Independent functional teams may need to coordinate capability identifiers, routing changes, governance decisions, state layout, and shared services. A stable execution address alone does not define who owns those decisions. CARE preserves a stable system entry point while distributing resolution ownership by functional domain and separating the lifecycles of execution behavior, shared data, reusable services, and observation.

CARE is inspired by the separation of concerns and domain decomposition used in software architecture, including microservices and domain-driven design. This is a design analogy, not a claim that EVM contracts are independent processes or that CARE provides microservice-style memory isolation. Similarly, CARE builds on established upgrade and delegation mechanisms; it does not claim to invent delegatecall, registries, namespaces, or authorization.

Design objectives:

- Keep the system-level coordinator stable and avoid moving domain-specific dispatch tables and business workflows into it.
- Allow separate teams to evolve their domain capabilities and resolution policies under explicitly scoped administration.
- Allow different domains to use the same capability identifier without a global identifier collision.
- Preserve the identity through which execution modules access persistent services and shared data when a module is replaced.
- Make changes to behavior, data, services, resolution policy, and observation independently identifiable and measurable.
- Make legitimate cross-domain dependencies, shared execution trust, and operational costs explicit rather than claiming their absence.

The scientific contribution to evaluate is the combination of these responsibilities and their evolution boundaries. The expected benefit is a hypothesis, not a demonstrated superiority over every alternative architecture.

## 2. Terms and architecture scope

A **system** has one logical active Runtime Kernel (RK). A migration can temporarily involve a source RK and a candidate RK; they do not represent two simultaneously authoritative kernels for the same configuration. A **domain** is a functional responsibility scope with a stable identifier, not the address of a resolver. A **capability** is an application operation or a documented group of entry points in a domain. A **binding** selects the active Execution Module (EM) for a capability. A **role instance** owns a particular architectural responsibility. A **classifier** or deployed contract implements one or more role instances; it is not itself the definition of a role.

Logical roles and physical contracts are distinct. A full reference realization will make all six roles explicit, with physically distinct RK, RAs, SS, SA and OH in the application study. Multiple EMs, SS instances and SA instances are allowed. Co-location of logical roles is permissible only where their ownership rules remain identifiable; it may reduce independent deployment or protection boundaries. A reduced realization can omit unused concerns, and must state which requirements/properties are not applicable or no longer satisfied. It must not be presented as evidence for full separation merely because it uses the CARE name.

### 2.1 Roles

| Role | Owns | Does not own by virtue of the role |
| --- | --- | --- |
| Runtime Kernel (RK) | Stable entry point, global coordination, active authority registry, system-level policy/configuration, execution identity | Domain-local capability bindings or application workflows |
| Resolution Authority (RA) | Domain-local admission, capability binding and resolution policy; local change authorization | Business execution or the active authority of another domain |
| Execution Module (EM) | Capability-specific application behavior, request validation, workflow orchestration, calls to SS/SA and observation | Resolution ownership; ownership of shared datasets or a service merely because it uses them |
| Shared Architectural State (SS) | Shared persistent datasets, their data structures, schema and read/write/integrity rules | Workflow orchestration or independently owned service-specific state |
| Shared Architectural Service (SA) | A reusable business service and its internal algorithms and service-specific state | Domain dispatch or the lifecycle of shared datasets owned by SS |
| Observation Hub (OH) | Architectural observation schema, recording/aggregation interface and observation policy | Business execution, resolution decisions, or primary ownership of application state |

A responsibility is assigned at the level of a concrete decision, dataset, service or observation concern. For example, each RA owns its own resolution decisions; each SS owns its own dataset. Unique ownership does not imply only one instance of a role throughout the system.

## 3. Domain resolution and authority hierarchy

Define the following conceptual state. The later formal model will supply precise types and transition predicates.

- `AuthorityOf[d]`: the currently active RA for domain `d`, or absent.
- `DeclaredDomain[ra]`: the domain for which an RA is constructed. One RA declares one domain; successive RAs may declare the same domain.
- `DomainAdmin[ra]`: the administrative principal of that RA (possibly a governance contract or multisig).
- `Admitted[ra, em]`: independently recorded approval for a module implementation within that RA's scope.
- `Binding[ra, c]`: the current module for capability `c`, or absent.

The request path is:

```mermaid
sequenceDiagram
    participant U as Caller
    participant K as Runtime Kernel
    participant R as Domain Resolution Authority
    participant M as Execution Module
    participant S as Shared State
    participant A as Shared Service
    participant O as Observation Hub
    U->>K: execute(domain, capability, payload)
    K->>K: Apply configured global policy
    K->>R: resolve(capability)
    R-->>K: admitted active module
    K->>M: Execute in configured context
    opt Shared data needed
        M->>S: Authorized data operation
        S-->>M: Result
    end
    opt Shared service needed
        M->>A: Authorized service operation
        A-->>M: Result
    end
    M-->>K: Result
    opt Configured observation
        K->>O: Record observation
    end
    K-->>U: Result
```

The diagram is a normal execution example. EMs and SAs may also submit observations according to the configured policy. Management operations and direct service entry points are separate paths.

### 3.1 Global and domain administration

Global governance controls which authority is active for each domain, global configuration and execution-wide policies. Local governance controls admissions and bindings of its own RA. Developers prepare module code; approval/activation is the responsibility of the authorized domain administrator, not an arbitrary developer or caller.

| Operation | Direct authority in the full v2 profile |
| --- | --- |
| Register, replace or deactivate a domain | RK administrator |
| Change global policy / configured OH | RK administrator or explicitly delegated governance principal |
| Admit, bind, rebind, unbind or revoke a module in one RA | That RA's administrator |
| Mutate a shared dataset | Principals authorized by its SS policy |
| Execute a service operation | Principals authorized by that SA's policy |
| Configure OH and authorize emitters | OH administrator or explicitly delegated governance principal |
| Invoke a public capability | Caller satisfying application/runtime policy |

Independent principals will be used in the domain-administration tests. For example, the global administrator is not automatically authorized to mutate an RA's mappings directly; it can exercise its higher-level authority by replacing or deactivating the RA. An implementation may explicitly assign the same principal to multiple roles, but such a deployment cannot demonstrate independent administrators. The reference profile initially retains fixed RA administrators; rotating governance keys can be realized via replacement or a governance contract and is not required as a separate core feature.

### 3.2 Admission and binding

The manuscript's original exclusive membership rule is replaced by **domain-scoped admission**. One implementation may be independently accepted in multiple RAs; this is intentional code reuse, not implicit cross-domain authorization. An admitted module need not be active. A binding is valid only if its target was admitted by that same RA. Admission is a separate state from binding; a successful binding alone is not evidence of prior admission.

Required reference behavior:

1. An RA administrator explicitly admits a valid deployed module (nonzero address with code). Admission records approval, not proof of correct bytecode behavior.
2. The same RA's administrator can bind an admitted module to a valid capability and replace its binding. Binding a module admitted only in a different RA must fail.
3. Batch updates are atomic. Invalid input or an unapproved target must not leave partial updates. Reject duplicate capabilities in a batch, or define deterministic duplicate semantics; v2 will reject duplicates.
4. Unbinding removes the active mapping. A revocation must not leave any active binding targeting the revoked module: v2 will reject revocation until dependent bindings have been removed or replaced. Tests must cover multiple capabilities using one module.
5. Resolving an unbound capability fails; a disabled or unregistered domain cannot execute through RK. Registering an authority whose declared domain does not match the registration key fails.
6. Replacing an RA switches only the active reference for that domain. Its new admissions and bindings must be prepared and checked before activation. Neither old nor new authority state is silently copied. The old RA may still exist and be administered but is not used by RK while inactive.

These requirements define observable behavior, not an obligatory Solidity data structure. The initial implementation may use mappings and an active-binding reference count per admitted module. Existing v1 call sites that bind directly will be updated explicitly; the original benchmark artifact will remain frozen.

The v2 reference profile treats a capability identifier as a routing label, not a security principal. The forwarded calldata is a separate input. If a capability is intended to restrict callable entry points, the realization must explicitly enforce its allowed selector or ABI policy, including unexpected selectors and fallback behavior. The evaluation will distinguish plain module routing from a matched selector-restricted profile; it will never claim that a capability ID alone prevents invocation of another public entry point on the same module.

## 4. Execution identity and trust

The architecture specifies coordination and execution responsibilities without requiring a particular virtual machine. The chosen **EVM reference realization** uses `delegatecall` as its normal execution mechanism. This preserves the caller and value for the delegated execution and executes in RK's address and storage context. When EM code makes an external call to SS or SA, that contract sees RK as the immediate caller. As a result, compatible module replacement under the same RK address need not rotate permissions that refer to RK. Direct user-to-service calls follow the service's own rules. A nested external call back into RK is a new call frame; its immediate caller can be RK rather than the original user. Never use `tx.origin` as a substitute for application authorization.

Stable identity is conditional on keeping RK and relevant service identities stable, and is shared with Diamond-style delegation. It does not imply that changing RK preserves allowances, signatures, or permissions. It also does not imply independent storage contexts for different EMs.

### 4.1 Trust profiles

- **Base profile:** RK, active RAs, admitted active EM code and the relevant administrative principals are trusted for execution integrity. RA administrators are independent for direct management operations, but trusted within the shared RK execution context. A malicious admitted EM can write RK storage or use permissions granted to RK, including access to another concern. Domain administration isolation is not a security sandbox.
- **Integrity-enhanced profile:** evaluate an optional global approval policy for exact module address/code-hash pairs, enforced at the execution boundary, in addition to local RA admission. The global policy may restrict which modules can be activated/executed, and therefore introduces an additional approval dependency. Measure its costs separately. If a target is a proxy or delegates onward, its own runtime code hash does not establish the integrity of the ultimate implementation; restrict such targets in the experiment or separately verify their dependencies. Code-hash verification cannot prove safe business logic or protect RK from an already approved malicious EM.

The base and enhanced profiles must be compared separately with equally configured baselines. Do not equate admission with global code review, require a global approval for every domain update in the base profile, or change the execution identity to `call` merely to make a security claim. Namespaced storage and explicit storage-layout conventions reduce accidental collisions; they do not constrain arbitrary SSTORE instructions. Application-level access control and reentrancy handling remain necessary.

## 5. Data ownership, service ownership and observation

### 5.1 Data categories

| Category | Logical owner | Examples |
| --- | --- | --- |
| Global governance/runtime configuration | RK | Domain registry, global pause or policy, signer, fee configuration, observation destination |
| Shared application datasets | SS | Shared order/collection registries, replay/nonce records, shared application records |
| Service-specific business state | SA | Token balances, allowances, metadata, service-private accounting |
| Transient workflow data | EM / execution frame | Request validation, intermediary results and orchestration context |

SS may be one or more independently owned dataset contracts. It owns the data structure and mutation rules, not just a generic key-value interface. A shared datum does not automatically belong to SS merely because another contract can read it; the distinction is which concern owns its lifecycle. The existing admin-only key-value SS is a valid narrow policy instance, not the entire v2 SS definition. The stateful study will add a dataset with explicitly authorized RK-originated mutations and independently checked integrity rules. Administrative changes and operational writes are distinct permissions. EMs must not become owners merely because they invoke an authorized write.

Global policy may be exposed through a documented context or trusted RK storage/interface in the EVM realization. Callers must not be able to forge authoritative policy values through arbitrary calldata. RK must not absorb shared application datasets merely for convenience in the full profile. An optimized realization may co-locate data with RK using an explicit storage namespace; its reduced migration and isolation properties must be reported.

### 5.2 Service access and migration

An SA provides independently useful behavior, potentially with private state. A service may be public, RK-only, or mixed (different access rules for different functions). ERC-20/ERC-1155 services can illustrate this distinction. EMs may orchestrate these services without owning their state. The core full profile does not make SA depend on SS for its internal state; if an application introduces such a dependency it must document it and qualify the independence property. No claim is made that arbitrary cross-service dependencies are impossible.

A service that depends on a kernel identity or observation destination must declare that dependency and a controlled mechanism for updating it when needed. A configured address may be stored locally or resolved through an authorized indirection. Neither choice makes change propagation vanish: count every required write, authorization update and transaction. Hermeneia's `ArchitecturalLink.changeRuntimeKernel` is a concrete example of controlled relinking; it is not a proof of complete kernel migration.

### 5.3 Observation

OH owns the observation concern independently of the producer. RK, RA, EM and SA can emit according to policy, including a direct SA invocation that does not pass through EM. A service may maintain a mutable OH reference or use a trusted forwarding/lookup interface. Changing the observation destination must follow a documented authorization and relinking policy. Authenticated emitters do not imply that their reports are factually correct. Use an explicit failure policy per observation operation: handled failure, transaction-critical failure, or another documented policy. The reference v1 handled-revert behavior remains one test case; the application case study can use a transaction-critical policy. Ordinary revert handling is not a proof of liveness under arbitrary gas exhaustion.

## 6. Dependency model and evolution

Separate the normal responsibility-level dependency graph from management operations and from actual EVM call traces. In the full base profile, normal paths are RK -> RA, RK -> EM, RK/EM -> SS where needed, EM -> SA, and RK/RA/EM/SA -> OH. The base graph is acyclic at the logical role level; ordinary callers may also reach public SAs. A physically co-located OH forwarding interface does not by itself create a logical business dependency on RK coordination. Administrative relinking, external callbacks and nested execution require separately modeled transitions. Do not infer the absence of reentrancy from a static DAG.

Define locality by the changed object and the operation's permitted write set. A local capability rebind may modify its RA's binding and associated local administrative metadata, not other domains' active bindings. An authority replacement may change its one registry entry. A business invocation may intentionally change shared application state or consume a shared service. Such effects must be specified by the application, not classified as unintended merely because another domain observes them. Shared data, global configuration, and malicious trusted code can create wider effects. The cross-domain independence claim is therefore scoped to resolution and authorized configuration changes under the stated trust assumptions.

### 6.1 Upgrade and migration contracts

A compatible module upgrade keeps the capability contract (documented inputs, outputs, intended behavior/invariants and shared-service/state interfaces) usable by existing workflows. Deploy/admit the new code, validate its declared compatibility in the application, and activate it by a local binding update. Verify pre-existing data, relevant authorizations, and unrelated capabilities before and after the change.

Distinguish these operations:

- **Binding rollback:** restore a previous compatible target. This alone does not reverse committed business transactions or data migrations.
- **Atomic failed activation:** a reverted management transaction leaves its prior configuration unchanged.
- **Interrupted multi-transaction migration:** use a documented prepare, migrate, validate, promote or abort/recover procedure. Track completed work and avoid serving an incoherent mixture of old and new state. Exact mechanisms belong to the application or its governance policy.
- **State schema evolution:** explicitly define version, compatibility rules, transformation and recovery conditions. SS independence permits a stable data boundary but does not automatically solve schema migration.
- **Kernel migration:** a separate, higher-impact operation. Check service links, registry and policy transfer, replay records, permissions/allowances, signatures bound to the old verifying contract, observation routing and remaining dependencies before promotion. Preserve data or document why it cannot be preserved. Never infer full recovery from a successful link update alone.

The initial study will implement one meaningful backward-compatible stateful EM upgrade and one rejected incompatible activation, then a controlled rollback/recovery scenario. A kernel/service relinking experiment and a schema-change scenario will make the wider migration boundary visible. A full governance or generic storage migration framework is not a mandatory CARE core mechanism.

## 7. Requirements and verification obligations

Keep the original IR identifiers for traceability. The following are v2 interpretations, not a claim that the original ten requirements have already been satisfied. Added requirements supplement, rather than silently overwrite, the previous model.

| ID | v2 requirement | Planned evidence |
| --- | --- | --- |
| IR1 | Every applicable responsibility instance has an identifiable owner. | Role/deployment mapping and dependency review |
| IR2 | RK coordinates; RA owns the domain's resolution decision; EM owns application behavior. | Structural checks, source inspection, execution traces |
| IR3 | Active RA declares the domain under which it is registered. | Mathematical constraint, TLC, rejection/activation tests |
| IR4 | Active resolution is a partial, single-valued mapping from domain and capability. | Type/definition, TLC consistency, model-derived tests |
| IR5 | Resolved EM is admitted by the resolving RA and implements the selected capability contract. | Admission invariant and authorization/negative tests; application interface tests; semantic correctness is not implied by admission |
| IR6 | Data ownership, read access and write authorization are distinct. | Formal access relation, denied/authorized data operations, stateful upgrade tests |
| IR7 | SA owns its service and its lifecycle independently from consuming EMs. | Deployment/dependency analysis and service/EM evolution scenarios |
| IR8 | Observation ownership and failure policy are explicit. | Structural review, emitter authorization, failure injection |
| IR9 | Local rebind affects the intended capability and associated local metadata only. | Transition property, randomized reconfiguration and cross-domain state comparisons |
| IR10 | Configuration mutation is authorized by the appropriate principal. | Formal actor/role relation, TLC, adversarial role tests |
| IR11 | Global authority activation and local administration are distinguishable; domain replacement/deactivation has a defined scope. | Model transitions, separate signer tests, replacement/locality regression |
| IR12 | Execution context, module admission and its trust boundary are explicit. | Caller/address/value traces, code-integrity experiments, malicious trusted module counterexample |
| IR13 | Compatible local evolution preserves declared application invariants and required identity-based permissions. | Stateful migration, rejected upgrade and recovery tests against equivalent baselines |

The formal model must separate definitions/constraints from derived propositions and temporal/transition properties. A partial mapping being single-valued follows from its type; it is not a substantive implementation-security theorem. TLC checks a finite abstract model only. An explicit correspondence between modeled actions and Solidity operations, including their failure behavior, must be specified. Testing establishes evidence for selected traces and conditions, not full EVM equivalence. The final verification matrix must label each obligation as established by definition/proof, checked in the bounded model, tested in code, assessed by inspection, or dependent on an assumption. More than one label can apply; no blanket claim of complete verification.

## 8. Evaluation commitments

Before collecting v2 measurements, freeze the scenario definitions, baseline implementations, feature equivalence, test oracle, measurement units, compiler/tool settings, seeds, and inclusion/exclusion rules. Keep raw results and scripts. No expected result is an acceptance threshold; null or adverse outcomes must also be reported.

The evaluation will distinguish:

- Direct execution and the original EIP-2535/Diamond and DiamondCore controls (retain their precise roles).
- A centralized domain-keyed registry with independent domain-admin authorization, same functional operations and delegation identity.
- A hierarchical domain router with equivalent authorization, admission and update capabilities. If it realizes the same role boundaries as CARE, report that equivalence rather than manufacture a distinction.
- Full CARE and matched integrity-enhanced variants. Match relevant selector checks, events, validation, data/service behavior and observation policy wherever comparing costs. Report any remaining asymmetry.

Primary architectural questions: (1) scope of local and global changes, (2) state/identity/permission preservation under evolution, (3) independent resolution administration, (4) dependency and change propagation. Performance and lifecycle gas are operational trade-offs, not substitutes for these outcomes. Maintainability claims must be limited to structural and experimental proxies unless human maintenance effort is actually measured.

### 8.1 Case-study plan

Use Hermeneia as the main stateful application case study. Preserve its original snapshot and compare a traceable, multi-domain full CARE realization against functionally matched alternatives. Candidate scopes: collection management, issuance and marketplace settlement. Preserve actual business semantics: signed mint authorizations and vouchers, replay protection, ERC-1155 ownership and ERC-20 payment, fees, service permissions, and direct service operations. Move explicitly selected shared datasets (e.g., replay records) to SS in the full realization, document changes, retain SA-owned balances/allowances, and make OH explicit. Use the existing implementation as input rather than inventing a toy application. Derive regression oracles from its existing workflows and tests. Evaluate the original optimized realization separately when useful. Add an independent open-source subsystem for external applicability evidence after selecting and pinning a suitable source and license; do not claim independent industrial deployment for Hermeneia.

Hermeneia is AGPL-3.0 while the submitted CARE artifact is MIT. Keep reused/derived code with its license and notices in a separately identifiable case-study project or artifact; review obligations and dependency licenses before publishing. Do not silently relabel Hermeneia code as MIT. No Hermeneia source is copied into CARE in this phase.

## 9. Source audit: submitted artifact versus v2 decisions

| Source inspected | What is present | What the revision must clarify or extend |
| --- | --- | --- |
| CARE `contracts/care/RuntimeKernel.sol` | Independent administrator parameter; domain registration verifies RA domain; domain lookup; delegatecall; optional handled observation | Explicit deactivation, governance/context profile, tests with independent administrators; document shared execution trust |
| CARE `contracts/care/ResolutionAuthority.sol` | Declared immutable domain/admin, address/code checks, single/batch binding, resolve | Explicit admission, unbind/revoke semantics and local administration tests |
| CARE `contracts/care/SharedArchitecturalState.sol` | Admin-only mutation of key/value and tier data | Retain the narrow scenario; add shared application dataset and authorized operational mutation scenario |
| CARE `contracts/care/ObservationHub.sol`, `contracts/care/services/FeeService.sol` | Standalone observation with emitter policy and stateless fee calculation | Evaluate stateful service and direct observation path, destination changes and failure policies |
| CARE `formal/CARE.tla` | One admin actor, authority-local bindings and selected execution/observation state | Extend actor and admission semantics, replacement/deactivation, snapshots and bounded trace correspondence |
| CARE `test/Architecture.test.ts`, `test/Security.test.ts` | Existing tests for same capability in two domains, authorization, observation, delegated-code trust and nested calls | Preserve and adapt valid scenarios, expand to multiple actors and model-derived tests; distinguish limitations from prevented behaviors |
| CARE `test/AcademicEvaluation.test.ts`, `docs/EXPERIMENTAL_DESIGN.md` | Controlled workload ladder, routing and domain growth, evolution and concern ablation | Retain valid experiments, add matched baselines and architectural change metrics |
| Manuscript `article-body.tex` (Domains and Resolution, IR5, Invocation Constraints) | Exclusive EM membership, single logical SS/OH, static dependency graph | Replace exclusive membership with admission, refine shared datasets and graph scope, classify propositions correctly |
| Hermeneia `contracts/RuntimeKernel.sol`, `contracts/ResolutionAuthority.sol` | Domain lookup, delegated execution and separate admin parameters | Concrete precedent, not a substitute for full v2 admission/authority verification |
| Hermeneia `contracts/libraries/RuntimeKernelStorageLib.sol`, `contracts/modules/Marketplace.sol` | Global configuration, replay/registry data and delegated workflow logic using persistent services | Separate governance state from shared datasets in full profile; preserve business semantics and EIP-712/nonce properties |
| Hermeneia `contracts/services/Collection.sol`, `contracts/ArchitecturalLink.sol`, `contracts/libraries/ObservationHub.sol` | Stateful service with direct and RK-originated operations, mutable RK link, observation forwarding | Evaluate stable identity, explicit OH and controlled service relinking; quantify effects |
| Hermeneia `scripts/admin/prepare-runtime-kernel-migration.ts`, `promote-runtime-kernel.ts`, `RuntimeKernel.migrateCollections` | Preparation, relinking and promotion workflow | Assess completeness, replay/signature/allowance implications, interrupted migration and recovery; not an already proven full migration |

Inputs preserved for reproducibility (SHA-256 of supplied ZIP files; these are snapshot identifiers, not Git commit IDs):

- `CARE-Architecture-1.0.0.zip`: `39b4387e36b4f5f8942f7a39c5a3c27fbc5ee0a709b730bcd876d36071c2a37a`
- `Hermeneia-Protocol-main.zip`: `c8b039feaf54953b16528d642aeb5c9c15216f3d1f57dc9f24a97442c0609832`
- `CARE0.zip`: `b5231c6a29949527ca491327fd5d1355f2c5329b8a19589d25d4289c3e25164f`

The CARE archive label is 1.0.0, while its internal package.json reports 2.1.0. Preserve both identifiers; distinguish research-artifact versions from package versions in the revision. The v2 designation here refers to the architecture specification/revision, not an asserted new package release.

## 10. Phase gate

Phase 1 delivers this design specification and the companion revision validation plan. The next phase is the mathematical model: define Domains separately from Authorities, partial active registrations, admission and binding relations, actor permissions, allowed changes, and conditions of independence. Then implement the agreed reference transitions and align TLA+ and executable tests. Review changes in dependency order. Do not modify the manuscript, claim new gas results, or publish a new Zenodo version at this gate. No Solidity or TLC execution has been performed as part of this phase.
