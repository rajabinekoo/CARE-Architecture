# Why v2 exists

The first evaluation harness was useful for establishing that CARE had a measurable runtime/evolution trade-off, but four reviewer-level validity risks remained.

## 1. Single representative workload
A single marketplace transaction cannot establish whether a measured overhead is architectural or workload-specific.

**v2 response:** W0–W4 workload ladder using the exact same `BenchmarkWorkload` bytecode across Direct, Diamond, and CARE.

## 2. Evolution asymmetry
A full EIP-2535 `diamondCut` maintains selector/facet bookkeeping that a CARE RA mapping does not need. Comparing only those two operations risks attributing all of the difference to CARE.

**v2 response:** retain EIP-2535 as the practical baseline, but add `DiamondCore` as a routing-only control. The paper can now separate:
- raw mapping-mutation cost;
- EIP-2535 management bookkeeping;
- CARE domain-local mapping cost.

## 3. Routing-table size is not domain growth
Varying one mapping from 1 to 100 entries does not evaluate CARE's core domain-scoped design.

**v2 response:** keep total capabilities fixed at 100 and distribute them across 1, 2, 5, 10, and 20 actual Resolution Authorities.

## 4. SS/SA only appeared in conceptual analysis
If SS and SA are architectural responsibilities, the empirical artifact should show what explicit participation costs.

**v2 response:** CARE-specific ablation:
- base RK+RA+EM;
- +SS read;
- +SA call;
- +SS+SA;
- +OH;
- forced OH failure.

SS and SA remain independent in code. No SA→SS dependency is introduced.

## What this does not solve

No benchmark can make a paper "automatically Q1". Publication quality still depends on:
- novelty positioning;
- fair claims;
- artifact availability;
- threats-to-validity discussion;
- clear research questions;
- journal fit;
- reviewer judgment.

The purpose of v2 is to remove avoidable experimental-design weaknesses.
