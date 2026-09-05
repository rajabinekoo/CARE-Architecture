# CARE TLA+ Model

This directory contains the bounded TLA+ behavioral model used for machine-checked validation of selected CARE architectural invariants.

The model complements, but does not replace, the mathematical architectural model and the Solidity reference implementation. TLC checks the TLA+ state-transition model; it does **not** directly verify Solidity source code, EVM bytecode, gas behavior, or all possible deployment configurations.

## Model scope

`CARE.tla` models the following architectural behaviors:

- Runtime Kernel domain registration;
- Resolution Authority capability-to-module binding;
- administrator-only mutation of Shared Architectural State;
- domain-scoped execution resolution from RK to RA to EM;
- localized capability reconfiguration;
- Observation Hub success and explicitly handled failure;
- domain/authority registration conformance.

The bounded state space uses:

| Model set | Bound |
|---|---|
| Domains | `D1`, `D2` |
| Resolution Authorities | `RA1`, `RA2` |
| Capabilities | `C1`, `C2` |
| Execution Modules | `EM1`, `EM2`, `EM3` |
| Actors | `admin`, `user`, `attacker` |
| Shared-state keys | `K1`, `K2` |
| Shared-state values | `0..1` |

`RA1` declares `D1` and `RA2` declares `D2` through the model-level `AuthorityDomain` relation.

## Checked invariants

`CARE.cfg` enables seven invariants:

1. `TypeOK` — modeled variables remain within their declared finite sets and function ranges.
2. `AuthorizedArchitecturalWriters` — recorded domain, binding, and SS mutations originate only from the modeled administrator.
3. `LocalizedCapabilityReconfiguration` — a binding update changes only the selected RA/capability pair and leaves other bindings unchanged.
4. `ObservationFailureIsolation` — a handled OH failure does not change an already successful business result into failure.
5. `ExecutionTargetWasResolved` — every modeled successful execution target corresponds to the active domain → RA → capability → EM resolution chain.
6. `UniqueDomainScopedResolution` — the modeled domain-scoped resolution relation is single-valued for a domain/capability pair.
7. `RegisteredAuthorityMatchesDomain` — every registered Resolution Authority agrees with the domain it declares.

These properties are checked over the finite model above. Passing TLC means that no violation was found in the explored bounded state space; it is not a proof of unrestricted implementation correctness.

## Reproducing with TLA+ Toolbox

1. Open `CARE.tla` as a specification.
2. Create a TLC model.
3. Use either `Spec` as the temporal specification or `Init` / `Next` as the initial predicate and next-state relation.
4. Add the seven invariants listed above.
5. Run TLC with exhaustive model checking.

The checked-in `CARE.cfg` contains the same invariant set for command-line TLC usage.

If `tla2tools.jar` is available locally, a typical command is:

```bash
java -jar /path/to/tla2tools.jar -config CARE.cfg CARE.tla
```

Run the command from this `formal/` directory.

## Final checked run

The final checked run in `results/tlc-final.txt` completed without an invariant violation and reported:

```text
1,805,161 states generated
360,980 distinct states found
0 states left on queue
depth of complete state graph search = 12
```

The run used TLC 2.20 with breadth-first exhaustive model checking and eight workers. `0 states left on queue` indicates completion of the reachable-state exploration for this bounded model.

## Model-checking finding and implementation alignment

An earlier version of `RegisterDomain` allowed a privileged configuration in which `RA1`, whose declared domain is `D1`, could be registered under `D2`. TLC produced the counterexample:

```text
RegisterDomain("admin", "D2", "RA1")
```

which violated `RegisteredAuthorityMatchesDomain`.

The final model constrains registration with:

```tla
/\ AuthorityDomain(ra) = d
```

The Solidity reference implementation was aligned with this constraint by checking the authority's `domainId()` during Runtime Kernel registration, and an architectural-conformance regression test now rejects mismatched registrations.

The original counterexample is preserved in `results/domain-authority-mismatch-counterexample.txt`.

## Interpretation

The appropriate paper-level wording is:

> No violation of the seven evaluated invariants was found in the explored finite-state CARE model.

Do not interpret these artifacts as complete formal verification of the Solidity implementation, proof of EVM security, or proof of the CARE quality attributes.
