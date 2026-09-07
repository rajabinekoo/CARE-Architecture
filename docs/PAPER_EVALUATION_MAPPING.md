# Paper Evaluation Mapping v2.1

The paper should not reproduce the thesis evaluation chapter. Use only the empirical story needed for the article.

## Section 4 — Experimental Method

### 4.1 Research Questions
- RQ1 — Runtime Cost
- RQ2 — Architectural Growth
  - E2 routing cardinality
  - E3 domain growth with constant total capability count
- RQ3 — Localized Evolution
- RQ4 — Independent Architectural Concerns

### 4.2 Implementations
Briefly describe:
- Direct lower bound
- EIP-2535 Diamond
- DiamondCore routing control
- CARE reference implementation

Do not include Solidity listings. Link the repository/artifact instead.

### 4.3 Controlled workloads
Use one compact table for W0–W4.

### 4.4 Metrics and environment
Gas + opcode counts. State that deterministic gas is not subjected to fake repeated-sample statistics.

## Section 5 — Results

Recommended figures/tables generated from `results/paper-data/`:

1. **Figure 1 — Workload ladder**
   - x: W0–W4
   - y: gas
   - Direct / EIP-2535 / CARE
   - DiamondCore may be shown in an appendix or thin control line.

2. **Figure 2 — Absolute CARE − Diamond runtime delta**
   - x: W0–W4
   - y: absolute gas delta
   - This is the key test of a near-constant architectural premium.

3. **Figure 3 — Architectural growth / domain partitioning**
   - x: CARE domain count
   - y: dispatch gas
   - CARE + constant 100-selector Diamond reference
   - Report domain-partitioning cost separately.

4. **Figure 4 — Localized evolution**
   - x: number of replaced entries (1, 5, 10, 25)
   - y: reconfiguration gas
   - EIP-2535 / DiamondCore / CARE

5. **Table 1 — CARE concern ablation**
   - A0–A5 gas and opcode counts.

## Claims that are supportable if the data confirms them

- CARE pays a measurable runtime premium for explicit domain-scoped resolution.
- The absolute premium can be characterized across workloads rather than from one application.
- Domain partitioning can be evaluated independently from routing-table cardinality.
- Evolution cost can be separated into routing mutation and EIP-2535 management bookkeeping through the control baseline.
- SS, SA, and OH have individually measurable implementation costs in CARE.
- OH failure can be contained in the evaluated implementation path.

## Claims to avoid

- CARE is universally cheaper/faster than Diamond.
- CARE proves scalability.
- CARE proves reliability or security.
- Diamond is inefficient because its standards-compliant management path performs more bookkeeping.
- One local EVM experiment establishes production throughput or latency.
