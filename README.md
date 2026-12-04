# CARE Architecture

**CARE (Capability-Aware Resolution Architecture)** is a research architecture for modular and upgradeable smart contract systems. It focuses on explicit architectural responsibility ownership and **domain-scoped capability resolution**, rather than treating modularity only as function-to-implementation dispatch.

This repository contains the Solidity reference implementation and the controlled empirical evaluation harness used to study CARE and compare its operational trade-offs with Direct execution and EIP-2535 Diamond.

> **Research artifact:** this repository is intended for architectural research, reproducible experiments, and academic evaluation. It is not a production-ready smart contract framework and has not been presented as a security-audited deployment stack.

## Second-revision engineering branch (core v2)

See [G3 implementation notes](docs/revision/CORE_IMPLEMENTATION.md) for the updated administrative API, targeted tests and pending verification gates. Local module admission is now required before binding. The published v1 results remain unchanged under `results/`; new preliminary runs write to `results/revision-v2/`. Do not interpret new core-v2 benchmark data as the final matched-baseline evaluation.

## Core Idea

CARE separates six architectural responsibilities:

| Component | Responsibility |
|---|---|
| **Runtime Kernel (RK)** | Execution coordination and request entry |
| **Resolution Authority (RA)** | Domain-scoped capability resolution |
| **Execution Module (EM)** | Business behavior execution |
| **Shared Architectural State (SS)** | Architectural state management |
| **Shared Architectural Services (SA)** | Reusable shared capability provision |
| **Observation Hub (OH)** | Architectural observation |

The central execution path is conceptually:

```text
Request
   |
   v
Runtime Kernel
   |
   v
Resolution Authority (domain)
   |
   v
Execution Module
```

Supporting architectural concerns such as shared state, shared services, and observation remain separately owned.

A key distinction in CARE is that **access does not imply ownership**. For example, an Execution Module may consume architectural information or shared services without owning their architectural responsibilities.

## Domain-Scoped Resolution

Instead of maintaining only a global function-selector-to-module mapping, CARE resolves a capability inside a defined architectural domain.

Conceptually:

```text
(domain, capability)
        |
        v
Resolution Authority
        |
        v
Execution Module
```

This allows multiple Resolution Authorities to manage independent capability spaces while the Runtime Kernel remains focused on execution coordination.

## Repository Purpose

The repository serves two related goals:

1. provide a compact Solidity reference implementation of the CARE architectural concepts;
2. provide a reproducible empirical harness for evaluating the operational cost and behavior of those concepts.

The benchmark is designed to reveal **trade-offs**, not to force CARE to outperform another architecture.

## Evaluation Baselines

### Direct

A lower-bound execution path without modular architectural dispatch.

### EIP-2535 Diamond

The practical modular baseline includes:

- `diamondCut` and `DiamondCut` change-history events;
- Add / Replace / Remove operations;
- selector and facet bookkeeping;
- `DiamondLoupeFacet` installed in every measured EIP-2535 stack;
- fallback-based `delegatecall`.

The benchmark installs the loupe before workload selectors are registered. This keeps runtime, routing-cardinality, domain-reference, and evolution measurements on the same practical Diamond feature set instead of testing loupe only in a separate conformance test.

### DiamondCore

`DiamondCore` is a deliberately minimal selector-to-facet routing control.

It is **not** an EIP-2535 implementation. Its purpose is to separate the cost of a simple routing-map update from the additional management and bookkeeping cost of a full Diamond implementation.

### CARE

The CARE reference path evaluates:

- Runtime Kernel dispatch;
- domain-scoped Resolution Authority lookup;
- Execution Module delegation;
- Shared Architectural State access;
- Shared Architectural Service calls;
- Observation Hub integration.

SS and SA are modeled as independent architectural concerns. SA does not depend on SS in the evaluation implementation.

## Experiments

The current evaluation suite contains five main experiment groups.

### E1 — Workload Ladder

The same benchmark business implementation is exercised through Direct, Diamond, and CARE paths.

| Workload | Description |
|---|---|
| **W0** | Minimal computation |
| **W1** | Operational state write |
| **W2** | External read |
| **W3** | External state-changing call, state write, and event |
| **W4** | Marketplace-style ERC-20 + ERC-721 workflow |

The goal is to measure how architectural dispatch overhead behaves as application work becomes more substantial.

### E2 — Routing Cardinality

Routing tables are evaluated with:

```text
1 / 10 / 50 / 100 entries
```

This experiment checks whether per-request dispatch cost changes as mapping cardinality grows within the evaluated range.

### E3 — Domain Growth

Exactly 100 total capabilities are distributed across different numbers of Resolution Authorities:

```text
1 × 100
2 × 50
5 × 20
10 × 10
20 × 5
```

This experiment separates **runtime dispatch cost** from the **one-time cost of creating finer domain partitions**.

### E4 — Evolution Sensitivity

Localized replacement is measured for:

```text
1 / 5 / 10 / 25 entries
```

across:

- EIP-2535 Diamond;
- DiamondCore;
- CARE Resolution Authority.

The DiamondCore control is important here because full EIP-2535 replacement performs additional selector/facet bookkeeping that a simple routing mapping does not.

### E5 — Architectural Concern Ablation

CARE-specific concerns are enabled incrementally:

```text
A0  RK + RA + EM
A1  + SS read
A2  + SA call
A3  + SS + SA
A4  + OH
A5  forced OH failure
```

The final case verifies the behavior of the reference implementation when observation fails. It is intended as a controlled failure-injection scenario, not as a general proof of fault tolerance.

## Measured Data

The harness records data used for the paper-level evaluation, including:

- transaction gas;
- routing and reconfiguration gas;
- domain configuration cost;
- opcode-level execution traces where supported;
- incremental cost of CARE architectural concerns.

The evaluation does **not** interpret gas as a complete measure of performance, scalability, reliability, or security.

## Requirements

- **Node.js 20+**
- **npm**
- a Unix-like shell for `run-evaluation.sh`

The experiments use Solidity `0.8.28` and a local Hardhat EVM environment.

## Clone

```bash
git clone https://github.com/rajabinekoo/CARE-Architecture.git
cd CARE-Architecture
```

## Run the Full Evaluation

```bash
chmod +x run-evaluation.sh
./run-evaluation.sh
```

The script installs dependencies when needed, builds the contracts, runs architectural conformance tests and benchmark experiments, and generates summarized outputs.

## Manual Execution

```bash
npm install
npx hardhat build
npx hardhat test nodejs
node scripts/summarize.mjs
```

A successful run should complete all conformance and evaluation tests and generate the result summaries.

## Result Files

The main generated artifacts are stored under `results/`.

Important outputs include:

```text
results/raw/benchmark-records.json
results/raw/benchmark-records.csv
results/raw/environment.json
results/derived-comparisons.json
results/summary.md

results/paper-data/workload-ladder.csv
results/paper-data/routing-cardinality.csv
results/paper-data/domain-growth.csv
results/paper-data/evolution-sensitivity.csv
results/paper-data/concern-ablation.csv
```

The `paper-data` files provide compact datasets intended for tables, figures, and reproducible analysis.


## Generate Paper Figures 6–8

The repository includes a small Python plotting script that reads the generated CSV files under `results/paper-data/` and produces the paper figures directly from the benchmark outputs. It intentionally generates only **Fig. 6, Fig. 7, and Fig. 8**.

The committed `.env` file contains non-secret plotting configuration:

```dotenv
CARE_PAPER_DATA_DIR=results/paper-data
CARE_FIGURES_DIR=results/figures
CARE_FIGURE_DPI=300
CARE_FIGURE_FORMATS=png,pdf
```

Create a Python virtual environment and install the plotting dependency:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-figures.txt
```

Make sure the evaluation outputs already exist. If needed, regenerate them first:

```bash
./run-evaluation.sh
```

Then generate the figures:

```bash
python scripts/generate-paper-figures.py
```

The script produces:

- **Fig. 6 — Runtime execution cost across the workload ladder.** It reads `workload-ladder.csv` and shows Direct, EIP-2535, DiamondCore, and CARE gas together with the absolute and relative CARE–EIP-2535 difference.
- **Fig. 7 — Runtime and one-time costs of CARE domain partitioning.** It reads `domain-growth.csv` and contrasts stable per-request dispatch cost with the increasing one-time cost of creating finer Resolution Authority partitions.
- **Fig. 8 — Reconfiguration gas across replacement cardinalities.** It reads `evolution-sensitivity.csv` and compares localized replacement cost for EIP-2535, DiamondCore, and CARE.

By default, both PNG and PDF versions are written to `results/figures/`. Change `CARE_FIGURE_FORMATS`, `CARE_FIGURE_DPI`, or the input/output directories in `.env` if another publication format is required.

## Repository Structure

At a high level:

```text
CARE-Architecture/
├── contracts/          Solidity implementations and evaluation contracts
├── test/               Conformance tests and controlled experiments
├── scripts/            Result processing, summarization, and paper-figure generation
├── docs/               Experimental design notes
├── formal/             TLA+ bounded model, TLC config, and formal results
├── results/            Generated raw and derived evaluation data
├── hardhat.config.ts
├── package.json
└── run-evaluation.sh
```

Generated build artifacts and local dependencies should not be committed unless explicitly required for an archival research release.

## Security Analysis

The repository also contains an explicit threat model and implementation-level adversarial security characterization:

- `docs/THREAT_MODEL.md`
- `docs/SECURITY_ANALYSIS.md`
- `test/Security.test.ts`

These artifacts document both enforced controls and residual risks, including the trusted-computing-base implications of `delegatecall` and the absence of generic reentrancy isolation in the current research implementation.

## Machine-Checked Formal Model

The repository also includes a bounded TLA+ behavioral model under [`formal/`](formal/). The model is checked with TLC against selected architectural invariants covering authorization, domain-scoped resolution, localized reconfiguration, valid execution targets, Observation Hub failure isolation, and domain/authority registration consistency.

The checked-in formal artifacts include the final successful TLC output and a preserved counterexample from an earlier model version that exposed a domain/authority conformance gap. The Solidity registration path and its regression tests were subsequently aligned with the strengthened model constraint. See [`formal/README.md`](formal/README.md) for bounds, invariants, reproduction steps, and interpretation limits.

## Interpretation

CARE does not claim that explicit architectural separation is free.

The evaluation is designed to answer questions such as:

- What runtime cost is introduced by domain-scoped capability resolution?
- Does that cost change as routing tables or architectural domains grow?
- How does localized reconfiguration compare with selector-based modular routing?
- What incremental cost is introduced by SS, SA, and OH?
- Which observed costs come from architectural routing, and which come from EIP-2535 bookkeeping?

A scientifically useful result may show that CARE introduces additional runtime gas while providing a different responsibility and evolution structure. The repository therefore reports both costs and benefits rather than selecting only favorable measurements.

## Scope and Limitations

This repository should not be used to claim:

- universal superiority of CARE over Diamond or Proxy architectures;
- complete formal verification of the Solidity implementation;
- production-grade security;
- universal runtime scalability;
- fault tolerance under arbitrary failures;
- lower gas cost for every workload.

The formal CARE model and the Solidity evaluation answer different questions. The formal model defines architectural structure and supports deductive reasoning about structural properties, while this repository measures selected operational effects of one EVM implementation.

## Academic Use

The repository is intended to support reproducibility of the CARE research and its quantitative evaluation.

If you build on this artifact, please preserve the distinction between:

1. architectural properties derived from the CARE model;
2. qualitative architectural implications;
3. empirical observations from this specific Solidity/EVM implementation.

Citation information for the associated CARE paper can be added here after publication.

## License

This project is licensed under the **MIT License**. See [LICENSE](LICENSE) for details.
