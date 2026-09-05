# CARE Security Analysis

This analysis complements the TLA+ machine-checked architectural validation with implementation-level adversarial tests. The two evidence layers answer different questions: TLC checks selected invariants in a bounded architectural model, while the tests here characterize concrete Solidity behavior and residual EVM-level risks.

## 1. Privileged configuration controls

RK domain registration, RA capability binding, and SS mutation are restricted to their configured administrator. Adversarial tests exercise these operations from a non-administrator account and require them to revert.

This control protects configuration from ordinary callers. It does not protect against administrator compromise, which remains a trusted-governance assumption.

## 2. Authority/domain conformance

The initial machine-checked model exposed a privileged misconfiguration in which an RA declared for one domain could be registered under another. The implementation now calls `domainId()` during registration and rejects mismatches. A Solidity regression test and the corrected TLA+ invariant cover the same architectural rule from two different evidence layers.

This check prevents accidental or inconsistent domain registration, but it does not prove that a malicious RA with the correct declared identifier behaves honestly. Registered RAs remain trusted configuration components.

## 3. Shared Architectural State write isolation

The reference SS contract makes architectural writes administrator-only. Because a delegated EM preserves the original caller as `msg.sender`, an ordinary user executing a malicious EM cannot impersonate the SS administrator. The existing negative test confirms that an EM attempting to call `SS.setUint` fails and leaves the architectural value unchanged.

This is an implementation-specific strengthening of the general CARE model. It does not imply that all business or application state is protected by SS.

## 4. Delegatecall and the registered-EM trusted computing base

CARE's RK uses `delegatecall` to preserve caller context and execute business behavior. This creates a critical trust boundary: registered EM bytecode runs in RK storage context.

The adversarial `MaliciousKernelStorageModule` writes directly to storage slot 0 while executing through RK. In the current storage layout this overwrites `RuntimeKernel.observationHub`. The corresponding test intentionally passes when the overwrite succeeds. The purpose is not to claim that the architecture prevents this behavior; it demonstrates why registered EMs must be considered part of the TCB.

Therefore the paper should state explicitly that CARE's structural responsibility separation does not sandbox malicious registered module bytecode. Potential production hardening such as audited/allowlisted modules, code-hash governance, restricted execution mechanisms, or alternative call boundaries is outside the evaluated artifact.

## 5. Reentrancy and nested cross-domain execution

The current RK does not contain a generic reentrancy guard. Because EM code executes by `delegatecall`, it can make an external call to `address(this)`, re-enter RK, and invoke another configured domain/capability. The adversarial `ReentrantExecutionModule` test demonstrates that a module reached through one domain can synchronously cause a second RK execution targeting another domain.

This behavior is not automatically classified as an exploit because nested capability composition may be intentional in some systems. It does mean that CARE, by itself, does not provide reentrancy isolation. Business modules and state transitions must therefore be designed under normal EVM reentrancy assumptions.

A global `nonReentrant` modifier is not added in this research artifact because it would change the composition semantics and could prevent legitimate nested capability calls. Any such hardening should be evaluated as a separate design choice rather than presented as an inherent CARE property.

## 6. Observation integrity and failure isolation

OH accepts observations only from explicitly authorized emitters, and emitter configuration is administrator-controlled. Adversarial tests reject unauthorized recording and unauthorized emitter configuration.

For availability, `RuntimeKernel.executeObserved` performs the business execution first and then invokes OH inside `try/catch`. The existing forced-failure test confirms that an ordinary OH revert is caught and does not revert a successfully completed business path in the evaluated implementation.

The safe claim is implementation-scoped: an injected OH revert did not propagate to the business execution path. This is not a general proof of non-interference under all gas or external-call conditions. In particular, gas-griefing remains a residual risk.

## 7. Domain-scoped resolution

RK first selects the RA registered for the requested domain; the selected RA then resolves the capability inside its own mapping. Existing conformance tests show that the same capability identifier can resolve to different EMs in different domains, and TLA+ checks the corresponding bounded domain-scoped resolution properties.

The architecture therefore prevents accidental global selector sharing at the resolution layer. However, deliberate nested calls from a trusted registered EM can request a different domain through RK, as shown by the reentrancy test. Domain-scoped resolution is therefore a routing/ownership property, not an isolation sandbox.

## 8. Security interpretation for the paper

The implementation evidence supports the following scoped conclusions:

- unauthorized callers cannot directly mutate the evaluated RK/RA/SS/OH configuration surfaces;
- the corrected implementation enforces authority/domain registration consistency;
- delegated EM calls cannot mutate SS through its administrator-only public API when initiated by an ordinary caller;
- ordinary OH reverts are explicitly isolated after successful business execution;
- registered EM bytecode is part of the TCB because `delegatecall` permits RK storage mutation;
- CARE does not inherently prevent reentrancy or nested cross-domain execution;
- administrator compromise remains outside the protection offered by the evaluated architecture.

These findings should be presented as threat-model-driven security analysis of the reference implementation, not as a security audit or universal proof of CARE security.
