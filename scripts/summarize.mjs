import { mkdir, readFile, writeFile } from "node:fs/promises";

const RESULTS_DIR = "results/revision-v2";

const raw = JSON.parse(
  await readFile(`${RESULTS_DIR}/raw/benchmark-records.json`, "utf8"),
);

const gas = (r) => BigInt(r.gasUsed);

function pctDelta(value, baseline) {
  if (value === null || baseline === null || baseline === 0n) return null;
  const scaled = ((value - baseline) * 1_000_000n) / baseline;
  return Number(scaled) / 10_000;
}

function findOne(experiment, architecture, predicate = () => true) {
  const rows = raw.filter(
    (r) =>
      r.experiment === experiment &&
      r.architecture === architecture &&
      predicate(r),
  );
  if (rows.length !== 1) {
    throw new Error(
      `Expected exactly one row for ${experiment}/${architecture}; got ${rows.length}`,
    );
  }
  return rows[0];
}

function sumRows(rows) {
  return rows.reduce((acc, r) => acc + gas(r), 0n);
}

function traceText(trace) {
  if (!trace) return "";
  return `SLOAD=${trace.SLOAD}, SSTORE=${trace.SSTORE}, CALL=${trace.CALL}, STATICCALL=${trace.STATICCALL}, DELEGATECALL=${trace.DELEGATECALL}`;
}

const workloadNames = [
  "W0-compute",
  "W1-state-write",
  "W2-external-read",
  "W3-state-and-external-call",
  "W4-marketplace",
];

const workloadLadder = workloadNames.map((workload) => {
  const direct = findOne(
    "workload-ladder",
    "direct",
    (r) => r.workload === workload,
  );
  const eip = findOne(
    "workload-ladder",
    "diamond-eip2535",
    (r) => r.workload === workload,
  );
  const core = findOne(
    "workload-ladder",
    "diamond-core",
    (r) => r.workload === workload,
  );
  const care = findOne(
    "workload-ladder",
    "care",
    (r) => r.workload === workload,
  );

  const directGas = gas(direct);
  const eipGas = gas(eip);
  const coreGas = gas(core);
  const careGas = gas(care);

  return {
    workload,
    directGas: directGas.toString(),
    diamondEip2535Gas: eipGas.toString(),
    diamondCoreGas: coreGas.toString(),
    careGas: careGas.toString(),
    careMinusDiamondEip2535: (careGas - eipGas).toString(),
    careVsDiamondEip2535Pct: pctDelta(careGas, eipGas),
    careVsDirectPct: pctDelta(careGas, directGas),
    diamondEip2535VsDirectPct: pctDelta(eipGas, directGas),
    diamondCoreVsDiamondEip2535Pct: pctDelta(coreGas, eipGas),
    careTrace: care.trace ?? null,
    diamondTrace: eip.trace ?? null,
  };
});

const absoluteDeltas = workloadLadder.map((r) =>
  BigInt(r.careMinusDiamondEip2535),
);
const minAbsDelta = absoluteDeltas.reduce((a, b) => (a < b ? a : b));
const maxAbsDelta = absoluteDeltas.reduce((a, b) => (a > b ? a : b));
const meanAbsDelta =
  absoluteDeltas.reduce((a, b) => a + b, 0n) /
  BigInt(absoluteDeltas.length);

const routingScales = [1, 10, 50, 100];
const routingCardinality = routingScales.map((scale) => {
  const eipDispatch = findOne(
    "routing-cardinality-dispatch",
    "diamond-eip2535",
    (r) => r.scale === scale,
  );
  const coreDispatch = findOne(
    "routing-cardinality-dispatch",
    "diamond-core",
    (r) => r.scale === scale,
  );
  const careDispatch = findOne(
    "routing-cardinality-dispatch",
    "care",
    (r) => r.scale === scale,
  );

  return {
    entries: scale,
    diamondEip2535Gas: eipDispatch.gasUsed,
    diamondCoreGas: coreDispatch.gasUsed,
    careGas: careDispatch.gasUsed,
    careMinusDiamondEip2535: (
      gas(careDispatch) - gas(eipDispatch)
    ).toString(),
  };
});

const domainCounts = [1, 2, 5, 10, 20];
const domainGrowth = domainCounts.map((domainCount) => {
  const eip = findOne(
    "domain-growth-dispatch",
    "diamond-eip2535",
    (r) => r.domainCount === domainCount,
  );
  const care = findOne(
    "domain-growth-dispatch",
    "care",
    (r) => r.domainCount === domainCount,
  );

  const partitionRows = raw.filter(
    (r) =>
      r.experiment === "domain-growth-partition-cost" &&
      r.architecture === "care" &&
      r.domainCount === domainCount,
  );

  const deployments = partitionRows.filter(
    (r) => r.operation === "ra-deployment",
  );
  const registrations = partitionRows.filter(
    (r) => r.operation === "register-domain",
  );
  const admissions = partitionRows.filter((r) => r.operation === "admit-module");
  const bindings = partitionRows.filter(
    (r) => r.operation === "bind-domain-capabilities",
  );

  return {
    domainCount,
    totalCapabilities: care.capabilityCount,
    diamondReferenceGas: eip.gasUsed,
    careDispatchGas: care.gasUsed,
    careMinusDiamond: (gas(care) - gas(eip)).toString(),
    careDomainPartitionTotalGas: sumRows(partitionRows).toString(),
    raDeploymentGas: sumRows(deployments).toString(),
    domainRegistrationGas: sumRows(registrations).toString(),
    moduleAdmissionGas: sumRows(admissions).toString(),
    capabilityBindingGas: sumRows(bindings).toString(),
  };
});

const batchSizes = [1, 5, 10, 25];
const evolutionSensitivity = batchSizes.map((batchSize) => {
  const eip = findOne(
    "evolution-reconfiguration",
    "diamond-eip2535",
    (r) => r.batchSize === batchSize,
  );
  const core = findOne(
    "evolution-reconfiguration",
    "diamond-core",
    (r) => r.batchSize === batchSize,
  );
  const care = findOne(
    "evolution-reconfiguration",
    "care",
    (r) => r.batchSize === batchSize,
  );

  const eipDeploy = findOne(
    "evolution-module-deployment",
    "diamond-eip2535",
    (r) => r.batchSize === batchSize,
  );
  const coreDeploy = findOne(
    "evolution-module-deployment",
    "diamond-core",
    (r) => r.batchSize === batchSize,
  );
  const careDeploy = findOne(
    "evolution-module-deployment",
    "care",
    (r) => r.batchSize === batchSize,
  );

  const careAdmission = findOne(
    "evolution-module-admission", "care", (r) => r.batchSize === batchSize,
  );
  return {
    batchSize,
    careModuleAdmissionGas: careAdmission.gasUsed,
    careAdmissionPlusReconfigurationGas: (gas(careAdmission) + gas(care)).toString(),
    deploymentGas: {
      diamondEip2535: eipDeploy.gasUsed,
      diamondCore: coreDeploy.gasUsed,
      care: careDeploy.gasUsed,
    },
    reconfigurationGas: {
      diamondEip2535: eip.gasUsed,
      diamondCore: core.gasUsed,
      care: care.gasUsed,
    },
    careVsDiamondCorePct: pctDelta(gas(care), gas(core)),
    careVsDiamondEip2535Pct: pctDelta(gas(care), gas(eip)),
    diamondEip2535BookkeepingPremiumVsCorePct: pctDelta(
      gas(eip),
      gas(core),
    ),
    traces: {
      diamondEip2535: eip.trace ?? null,
      diamondCore: core.trace ?? null,
      care: care.trace ?? null,
    },
  };
});

const concernRows = raw
  .filter(
    (r) => r.experiment === "concern-ablation" && r.architecture === "care",
  )
  .sort((a, b) => a.scenario.localeCompare(b.scenario));

const concernsByScenario = Object.fromEntries(
  concernRows.map((r) => [
    r.scenario,
    {
      gas: r.gasUsed,
      trace: r.trace ?? null,
      notes: r.notes ?? null,
    },
  ]),
);

function gasScenario(name) {
  const row = concernRows.find((r) => r.scenario === name);
  if (!row) throw new Error(`Missing concern scenario ${name}`);
  return gas(row);
}

const concernAblation = {
  scenarios: concernsByScenario,
  increments: {
    ssReadVsBase: (
      gasScenario("A1-plus-SS-read") - gasScenario("A0-base")
    ).toString(),
    saCallVsBase: (
      gasScenario("A2-plus-SA-call") - gasScenario("A0-base")
    ).toString(),
    ssAndSaVsBase: (
      gasScenario("A3-plus-SS-and-SA") - gasScenario("A0-base")
    ).toString(),
    observationVsSsAndSa: (
      gasScenario("A4-plus-SS-SA-OH") -
      gasScenario("A3-plus-SS-and-SA")
    ).toString(),
    failedObservationVsSsAndSa: (
      gasScenario("A5-OH-failure-swallowed") -
      gasScenario("A3-plus-SS-and-SA")
    ).toString(),
  },
};

const derived = {
  benchmarkVersion: "2.1.0",
  workloadLadder,
  workloadPattern: {
    absoluteCareMinusDiamondEip2535Gas: {
      min: minAbsDelta.toString(),
      max: maxAbsDelta.toString(),
      mean: meanAbsDelta.toString(),
      range: (maxAbsDelta - minAbsDelta).toString(),
    },
  },
  routingCardinality,
  domainGrowth,
  evolutionSensitivity,
  concernAblation,
};

await mkdir(`${RESULTS_DIR}/paper-data`, { recursive: true });

await writeFile(
  `${RESULTS_DIR}/derived-comparisons.json`,
  JSON.stringify(derived, null, 2),
);

const workloadCsv = [
  [
    "workload",
    "directGas",
    "diamondEip2535Gas",
    "diamondCoreGas",
    "careGas",
    "careMinusDiamondEip2535",
    "careVsDiamondEip2535Pct",
  ].join(","),
  ...workloadLadder.map((r) =>
    [
      r.workload,
      r.directGas,
      r.diamondEip2535Gas,
      r.diamondCoreGas,
      r.careGas,
      r.careMinusDiamondEip2535,
      r.careVsDiamondEip2535Pct,
    ].join(","),
  ),
];
await writeFile(
  `${RESULTS_DIR}/paper-data/workload-ladder.csv`,
  workloadCsv.join("\n"),
);

const domainCsv = [
  [
    "domainCount",
    "totalCapabilities",
    "diamondReferenceGas",
    "careDispatchGas",
    "careMinusDiamond",
    "careDomainPartitionTotalGas",
    "moduleAdmissionGas",
  ].join(","),
  ...domainGrowth.map((r) =>
    [
      r.domainCount,
      r.totalCapabilities,
      r.diamondReferenceGas,
      r.careDispatchGas,
      r.careMinusDiamond,
      r.careDomainPartitionTotalGas,
      r.moduleAdmissionGas,
    ].join(","),
  ),
];
await writeFile(
  `${RESULTS_DIR}/paper-data/domain-growth.csv`,
  domainCsv.join("\n"),
);

const evolutionCsv = [
  [
    "batchSize",
    "diamondEip2535ReconfigurationGas",
    "diamondCoreReconfigurationGas",
    "careReconfigurationGas",
    "careVsDiamondCorePct",
    "careVsDiamondEip2535Pct",
    "careModuleAdmissionGas",
    "careAdmissionPlusReconfigurationGas",
  ].join(","),
  ...evolutionSensitivity.map((r) =>
    [
      r.batchSize,
      r.reconfigurationGas.diamondEip2535,
      r.reconfigurationGas.diamondCore,
      r.reconfigurationGas.care,
      r.careVsDiamondCorePct,
      r.careVsDiamondEip2535Pct,
      r.careModuleAdmissionGas,
      r.careAdmissionPlusReconfigurationGas,
    ].join(","),
  ),
];
await writeFile(
  `${RESULTS_DIR}/paper-data/evolution-sensitivity.csv`,
  evolutionCsv.join("\n"),
);

const concernCsv = [
  [
    "scenario",
    "gas",
    "SLOAD",
    "SSTORE",
    "CALL",
    "STATICCALL",
    "DELEGATECALL",
  ].join(","),
  ...concernRows.map((r) =>
    [
      r.scenario,
      r.gasUsed,
      r.trace?.SLOAD ?? "",
      r.trace?.SSTORE ?? "",
      r.trace?.CALL ?? "",
      r.trace?.STATICCALL ?? "",
      r.trace?.DELEGATECALL ?? "",
    ].join(","),
  ),
];
await writeFile(
  `${RESULTS_DIR}/paper-data/concern-ablation.csv`,
  concernCsv.join("\n"),
);


const routingCsv = [
  [
    "entries",
    "diamondEip2535Gas",
    "diamondCoreGas",
    "careGas",
    "careMinusDiamondEip2535",
  ].join(","),
  ...routingCardinality.map((r) =>
    [
      r.entries,
      r.diamondEip2535Gas,
      r.diamondCoreGas,
      r.careGas,
      r.careMinusDiamondEip2535,
    ].join(","),
  ),
];
await writeFile(
  `${RESULTS_DIR}/paper-data/routing-cardinality.csv`,
  routingCsv.join("\n"),
);

const summaryLines = [
  "# CARE core v2 — Preliminary Generated Summary",
  "",
  "## RQ1 — Runtime Cost",
  "",
  "### E1 — Workload ladder",
  "",
  "| Workload | Direct | EIP-2535 Diamond | DiamondCore control | CARE | CARE - Diamond | CARE vs Diamond |",
  "|---|---:|---:|---:|---:|---:|---:|",
  ...workloadLadder.map(
    (r) =>
      `| ${r.workload} | ${r.directGas} | ${r.diamondEip2535Gas} | ${r.diamondCoreGas} | ${r.careGas} | ${r.careMinusDiamondEip2535} | ${r.careVsDiamondEip2535Pct}% |`,
  ),
  "",
  `Absolute CARE-Diamond delta range across workloads: **${minAbsDelta}–${maxAbsDelta} gas** (mean ${meanAbsDelta}).`,
  "",
  "## RQ2 — Architectural Growth",
  "",
  "### E2 — Routing cardinality",
  "",
  "| Entries | EIP-2535 Diamond | DiamondCore control | CARE | CARE - Diamond |",
  "|---:|---:|---:|---:|---:|",
  ...routingCardinality.map(
    (r) =>
      `| ${r.entries} | ${r.diamondEip2535Gas} | ${r.diamondCoreGas} | ${r.careGas} | ${r.careMinusDiamondEip2535} |`,
  ),
  "",
  "### E3 — Domain growth at constant total capabilities",
  "",
  "| CARE domains | Total capabilities | Diamond reference dispatch | CARE dispatch | Delta | CARE domain-partition cost |",
  "|---:|---:|---:|---:|---:|---:|",
  ...domainGrowth.map(
    (r) =>
      `| ${r.domainCount} | ${r.totalCapabilities} | ${r.diamondReferenceGas} | ${r.careDispatchGas} | ${r.careMinusDiamond} | ${r.careDomainPartitionTotalGas} |`,
  ),
  "",
  "## RQ3 — Localized Evolution",
  "",
  "### E4 — Evolution sensitivity",
  "",
  "| Replaced entries | EIP-2535 Diamond | DiamondCore control | CARE binding only | CARE vs Core (binding only) | CARE vs EIP-2535 (binding only) | CARE admission | CARE admission + binding |",
  "|---:|---:|---:|---:|---:|---:|---:|---:|",
  ...evolutionSensitivity.map(
    (r) =>
      `| ${r.batchSize} | ${r.reconfigurationGas.diamondEip2535} | ${r.reconfigurationGas.diamondCore} | ${r.reconfigurationGas.care} | ${r.careVsDiamondCorePct}% | ${r.careVsDiamondEip2535Pct}% | ${r.careModuleAdmissionGas} | ${r.careAdmissionPlusReconfigurationGas} |`,
  ),
  "",
  "## RQ4 — Independent Architectural Concerns",
  "",
  "### E5 — CARE concern ablation",
  "",
  "| Scenario | Gas | Trace |",
  "|---|---:|---|",
  ...concernRows.map(
    (r) => `| ${r.scenario} | ${r.gasUsed} | ${traceText(r.trace)} |`,
  ),
  "",
  "### Concern increments",
  "",
  "```json",
  JSON.stringify(concernAblation.increments, null, 2),
  "```",
  "",
  "## Methodological interpretation",
  "",
  "- Preliminary core-v2 results only; the baselines are not yet feature-matched. Admission and binding are separate transactions. E3 partition cost includes admissions; E4 binding-only percentages do not include admission or deployment.",
  "- `diamond-eip2535` is the practical standards-oriented baseline.",
  "- `diamond-core` is only a routing-map control used to separate mapping mutation cost from EIP-2535 management bookkeeping.",
  "- The same `BenchmarkWorkload` bytecode is used directly, as a facet, and as a CARE EM.",
  "- Domain-growth experiments keep the total number of capabilities fixed at 100.",
  "- SS and SA are evaluated as independent concerns; SA does not read SS.",
  "- Observation failure is an implementation-level failure-injection scenario, not a proof of general fault tolerance.",
];

await writeFile(`${RESULTS_DIR}/summary.md`, summaryLines.join("\n"));
await writeFile(
  `${RESULTS_DIR}/summary.json`,
  JSON.stringify(
    {
      records: raw.length,
      experiments: [...new Set(raw.map((r) => r.experiment))],
      architectures: [...new Set(raw.map((r) => r.architecture))],
    },
    null,
    2,
  ),
);

console.log(
  `Generated preliminary core-v2 summaries under ${RESULTS_DIR}/paper-data/.`,
);
