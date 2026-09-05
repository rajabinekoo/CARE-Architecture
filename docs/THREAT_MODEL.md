# CARE Threat Model

This document defines the security scope used to analyze the CARE reference implementation. It is intentionally narrower than a production smart-contract audit. The goal is to make trust assumptions, adversarial capabilities, controls, evidence, and residual risks explicit for the research artifact and paper.

## Security assets

The analysis treats the following as security-relevant assets:

- integrity of the Runtime Kernel (RK) configuration and execution path;
- integrity of domain-to-Resolution-Authority registration;
- integrity of capability-to-Execution-Module bindings inside each RA;
- integrity of Shared Architectural State (SS);
- integrity and authenticity of Observation Hub (OH) observations;
- separation between architectural domains during resolution;
- administrator authority and its configuration privileges;
- business execution integrity while registered EM code runs in RK context.

## Trust assumptions

### Trusted

- The configured administrator is trusted and is assumed not to be compromised.
- The deployed RK, RA, SS, and OH implementations are trusted as reference components.
- A Resolution Authority registered by the administrator is trusted to implement the intended resolution behavior for its declared domain.
- **Registered Execution Modules are part of the trusted computing base (TCB).** RK executes EM code with `delegatecall`, so registered EM bytecode executes in RK storage context.

### Untrusted or potentially adversarial

- ordinary callers and externally owned accounts;
- arbitrary external contracts reached by business logic;
- unregistered module contracts;
- unauthorized OH callers;
- malformed or adversarial calldata supplied by users.

The model does not assume that CARE prevents a trusted administrator from intentionally installing malicious components. Administrator compromise is treated as a residual governance/key-management risk outside the architectural controls evaluated here.

## Trust boundaries

1. **Caller → RK**: arbitrary external requests enter the execution coordinator.
2. **RK → RA**: RK delegates capability resolution to a configured, domain-specific authority.
3. **RK → EM via `delegatecall`**: this is the most security-sensitive boundary because EM code executes in RK storage context.
4. **EM → SS / SA / external contracts**: business modules may consume architectural state/services or arbitrary application dependencies.
5. **RK → OH**: observation is attempted after successful business execution and is wrapped in `try/catch` in the evaluated implementation.
6. **Administrator → configuration components**: privileged mutation of RK, RA, SS, and OH configuration.

## Threat matrix

| ID | Threat | Affected component | Attack vector | Existing control / evidence | Residual risk |
|---|---|---|---|---|---|
| T1 | Unauthorized domain registration | RK | non-admin calls `registerDomain` | `onlyAdministrator`; adversarial access-control test | Admin compromise remains out of scope |
| T2 | Unauthorized capability remapping | RA | non-admin calls `bind` / `bindBatch` | `onlyAdministrator`; adversarial access-control test | Malicious/compromised admin can still remap |
| T3 | Unauthorized architectural-state mutation | SS | caller or delegated EM calls SS mutator | SS mutators are admin-only; direct and delegated negative tests | Does not protect unrelated business state |
| T4 | Authority/domain mismatch | RK/RA | authority declared for D1 registered under D2 | runtime `domainId()` conformance check; regression test; TLA+ finding and corrected invariant | Trusted admin can still select a malicious RA that reports the expected domain |
| T5 | Cross-domain resolution confusion | RK/RA | capability resolved through wrong domain authority | explicit domain→RA lookup and RA-local binding; conformance/model checks | A registered EM can re-enter RK and deliberately invoke another registered domain |
| T6 | Reentrancy / nested execution | RK/EM | delegated EM externally calls RK again | no generic reentrancy guard in current artifact; adversarial test demonstrates nested execution | Business modules must be designed with reentrancy assumptions; blindly adding a global guard may break legitimate composition |
| T7 | Malicious registered EM corrupts RK storage | RK/EM | arbitrary `SSTORE` during `delegatecall` | explicitly documented TCB assumption; adversarial test demonstrates storage overwrite | High-impact residual risk inherent to trusting delegatecalled EM bytecode |
| T8 | Observation failure / DoS | RK/OH | OH reverts after business execution | `try/catch`; forced-failure test shows ordinary OH revert does not propagate | Gas-griefing or pathological external behavior is not proven harmless |
| T9 | Observation spoofing | OH | unauthorized caller invokes `record` or changes emitter config | `allowedEmitters`; admin-only configuration; adversarial test | An authorized emitter is trusted for observation authenticity |
| T10 | Administrator compromise | all configuration components | stolen/admin key or malicious administrator | none at CARE architecture level | Explicit residual governance/key-management risk |

## Scope boundaries

The tests and analysis do not claim:

- complete verification of Solidity or EVM semantics;
- immunity to all forms of reentrancy;
- safety of arbitrary registered EM bytecode;
- production-grade key management for the administrator;
- economic/game-theoretic security of business logic;
- complete denial-of-service resistance;
- audit-level coverage of every external dependency.

The intended paper-level interpretation is architectural security characterization supported by focused adversarial tests, not a production security certification.
