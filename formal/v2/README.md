# G4: bounded configuration model v2

This model implements the D3–D5 configuration projection of `docs/revision/MATHEMATICAL_MODEL.md`. The original `formal/CARE.tla`, configuration and submitted logs are preserved. The new model is **not** a verification of Solidity bytecode, business semantics or all possible EVM behavior.

## Run

Use a local official `tla2tools.jar` (record its version and hash; TLC 2.20 is the original experiment's version). From the repository root:

```sh
bash scripts/run-formal-v2.sh /path/to/tla2tools.jar smoke
bash scripts/run-formal-v2.sh /path/to/tla2tools.jar full
```

Set `TLC_WORKERS` to adjust the worker count (default 4). Each run stores source, config, metadata, TLC log and work files in a unique directory under `results/revision-v2/formal/`. The script requires a completed error-free exploration and an empty queue. Preserve logs, even failures; do not report state counts until the runs finish. Deadlock checking is disabled because rejected and idempotent requests are modeled as stuttering transitions; there is no progress/liveness claim. No state constraints or symmetry reductions are applied.

| Bound | Smoke | Full |
| --- | --- | --- |
| Domains | 2 | 2 |
| Authorities | A1/A1B declare D1; A2 declares D2 | same |
| Capabilities | 1 | 2 |
| Modules | 1 | 2 |
| Principals | global, adminA, adminB, user, attacker | same |
| Batch length | 0–2 (including invalid empty/duplicate lists) | same |

All authorities and module implementations already exist. Valid code addresses and immutable declarations are assumptions; malformed identifiers, addresses, length mismatches and invalid bytecode are covered separately by G3 tests. Both RAs of D1 have the same local admin in this profile. Local configuration is retained even when an RA is inactive. The registry starts empty. No arbitrary delegatecall storage mutation, module compatibility oracle, SS/SA state or OH behavior is included in this projection. The original model and its results address a narrower, different observation/state abstraction; they are not results for this model.

## State and actions

`registry` (R), `admission` (J), `binding` (B) and independently maintained `counts` are state variables inside one record. `Operations` enumerates all combinations of modeled principals and arguments. `Allowed` decides acceptance; `Step` computes the next configuration. Rejection produces the same state. `SetBinding` maintains cached counts incrementally, and `SetBatch` applies the whole valid batch atomically. The model deliberately has no per-operation history in the persistent state vector. The full profile has a theoretical 34,992 well-formed configurations (18 possible local configurations per RA and 6 valid registries); this is a combinatorial expectation, **not an observed TLC count**. Smoke has 162 such configurations (3 per RA and 6 registries). A discrepancy must be investigated, not suppressed.

The five configured state invariants check type, declared domain, binding admission, cached reference counts and effective-resolution admission. The last condition is a consequence of registration and binding consistency; it is not an independent theorem about execution. `Apply` uses TLC `Assert` on candidate transitions to check unauthorized and rejected changes, frame conditions and unaffected-domain resolution preservation, including transitions with no state change. These assertions check model transitions, not arbitrary Solidity calls. Authorization and rejection guards are intentional definitions; the independent executable oracle and EVM tests give evidence of their implementation, including acceptance as well as rejection.

The P6 commutativity proof assumes disjoint local write sets, no shared configuration dependency and valid operations. G4 tests both orders on fresh deployments; no claim that arbitrary application effects commute. Nested calls are evaluated in C10 on the EVM at depth two (outer + inner), including current binding, identity and rollback. Reentrant code can have other behavior and is part of the trusted computing base. This configuration model does not model an EVM stack or permit asynchronous reconfiguration inside a transaction. Observations and shared-data policies will be assessed further in the stateful case study; C07/C08 retain the existing tested base policies.
