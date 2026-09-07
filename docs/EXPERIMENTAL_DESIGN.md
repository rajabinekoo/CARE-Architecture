# Experimental Design v2.1

## Purpose

This evaluation is designed around the architectural claims of CARE, not around a claim that CARE must outperform Diamond.

The empirical question is:

> What operational cost is introduced by explicit domain-scoped capability resolution and separated architectural concerns, and how does that cost behave under increasing workload, domain growth, and localized evolution?

The experiments deliberately distinguish between:
- a **Direct** lower bound;
- a **standards-oriented EIP-2535 Diamond** baseline;
- a **DiamondCore routing-only control**, used only to isolate selector-mapping mutation cost from EIP-2535 bookkeeping; and
- **CARE**.

`DiamondCore` must never be described as a complete EIP-2535 implementation.

---

## RQ1 — Runtime Cost

**Question:** What runtime cost does domain-scoped resolution introduce relative to the evaluated modular baselines?

One identical `BenchmarkWorkload` bytecode implementation is used:
1. directly;
2. as a Diamond facet;
3. as a CARE Execution Module.

Workload ladder:

- **W0** — trivial arithmetic;
- **W1** — one operational state write;
- **W2** — one external read-only service call;
- **W3** — one external state-changing call + one local state write + event;
- **W4** — ERC-20 transfer + ERC-721 transfer + business event.

Metrics:
- transaction `gasUsed`;
- SLOAD/SSTORE/CALL/STATICCALL/DELEGATECALL counts when tracing is supported;
- absolute CARE − Diamond gas delta;
- relative CARE/Diamond overhead.

Primary interpretation:
- absolute overhead is more informative than only percentage overhead;
- relative overhead should be interpreted as workload cost grows;
- the result is implementation- and EVM-specific, not universal.

---

## RQ2 — Architectural Growth

**Question:** How do routing cardinality and finer domain partitioning affect dispatch cost and one-time architectural setup cost?

### E2 — Routing cardinality

Routing tables containing 1, 10, 50, and 100 entries are evaluated for EIP-2535, DiamondCore, and CARE.

Metrics:
- dispatch gas at each routing-table cardinality;
- CARE − EIP-2535 runtime delta.

Interpretation:
- this experiment checks dispatch behavior within the tested cardinalities;
- it is not evidence of unrestricted architectural scalability.

### E3 — Domain growth with constant total capability count

The same 100 CARE capabilities are partitioned across:

- 1 domain × 100 capabilities
- 2 domains × 50 capabilities
- 5 domains × 20 capabilities
- 10 domains × 10 capabilities
- 20 domains × 5 capabilities

The total capability count remains exactly 100.

Metrics:
- CARE dispatch gas to a capability in the final domain;
- a constant 100-selector EIP-2535 reference dispatch;
- CARE domain-partitioning cost:
  - RA deployment;
  - RK domain registration;
  - capability binding.

Interpretation:
- dispatch behavior and partitioning/configuration cost are separate outcomes;
- Diamond does not possess CARE's domain abstraction, therefore the Diamond series is a constant-total-capability reference line, not a fake "domain" implementation.

---

## RQ3 — Localized Evolution

**Question:** What is the operational cost of replacing capability bindings, and how does it compare with a minimal routing update and the evaluated EIP-2535 reconfiguration path?

The benchmark replaces 1, 5, 10, or 25 routing entries in:

1. **EIP-2535 Diamond** — practical baseline with `DiamondCutFacet` and `DiamondLoupeFacet` installed, plus selector/facet bookkeeping;
2. **DiamondCore** — routing-only control with a selector-to-facet mapping;
3. **CARE RA** — domain-local capability-to-EM mapping.

All three use the same V1/V2 implementation bytecode.

Metrics:
- V2 deployment gas;
- reconfiguration gas;
- opcode counts;
- cost as replacement batch size increases.

Interpretation:
- CARE vs EIP-2535 reports practical implementation trade-offs;
- CARE vs DiamondCore is the more symmetric routing-mutation control;
- the difference between EIP-2535 and DiamondCore estimates the cost of standard management bookkeeping in this implementation.

Do **not** claim that CARE is intrinsically cheaper than all Diamond implementations.

---

## RQ4 — Independent Architectural Concerns

**Question:** What incremental runtime cost is introduced by explicit SS, SA, and OH participation in CARE?

Scenarios:

- **A0** — RK + RA + EM only;
- **A1** — A0 + EM read from SS;
- **A2** — A0 + EM use of SA;
- **A3** — EM uses SS and SA;
- **A4** — A3 + successful OH observation;
- **A5** — A3 + OH deliberately reverts and the failure is swallowed.

Important model constraint:

- SS and SA are independent architectural concerns.
- The SA does **not** obtain state from SS.
- EM may read SS and consume SA independently.

Metrics:
- transaction gas;
- incremental gas relative to A0/A3;
- opcode counts;
- success status for A5.

A5 is failure-injection evidence for this reference implementation only. It is not proof of general reliability or fault tolerance.

---

## Reproducibility rules

1. Solidity compiler: 0.8.28.
2. Optimizer: enabled, 200 runs.
3. EVM target: Cancun.
4. Primary gas values are transaction receipt `gasUsed`.
5. Deterministic gas is not treated as a stochastic sample.
6. Runtime workloads start from equivalent fresh state.
7. One identical business-logic contract is used across Direct/Diamond/CARE.
8. Every practical EIP-2535 measurement uses the same base stack with `DiamondCutFacet` and `DiamondLoupeFacet` installed before workload registration or reconfiguration.
9. Every practical EIP-2535 comparison is distinguished from the DiamondCore methodological control.
10. Raw records and environment metadata must be archived with the exact source revision.
