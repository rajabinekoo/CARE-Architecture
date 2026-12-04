import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { after, describe, it } from "node:test";
import { network } from "hardhat";
import {
  encodeAbiParameters,
  encodeFunctionData,
  parseAbiParameters,
  zeroAddress,
  type Hash,
} from "viem";
import {
  capability,
  domain,
  normalizeAddress,
  normalizeAddresses,
  selectorsOf,
  syntheticCapability,
  syntheticSelector,
  traceTransaction,
  type Architecture,
  type BenchmarkRecord,
} from "./helpers.js";

const RESULTS_DIR = "results/revision-v2/raw";
const BENCHMARK_VERSION = "3.0.0-core-v2";
const records: BenchmarkRecord[] = [];

const metadata: Record<string, unknown> = {
  benchmarkVersion: BENCHMARK_VERSION,
  careProfile: "v2-base: local admission, reference-counted binding, duplicate rejection",
  compiler: "solc 0.8.28",
  optimizer: { enabled: true, runs: 200 },
  evmVersion: "cancun",
  primaryMetrics: [
    "gasUsed",
    "opcodeCountsWhenSupported",
    "evolutionReconfigurationGas",
    "domainPartitioningCost",
  ],
  methodologicalControls: [
    "Direct lower bound",
    "EIP-2535 Diamond practical baseline with DiamondCut + DiamondLoupe installed",
    "DiamondCore routing-only control baseline",
    "identical BenchmarkWorkload bytecode used directly, as facet, and as CARE EM",
  ],
  eip2535BaselineFeatures: [
    "DiamondCutFacet installed by the Diamond constructor and recorded by DiamondCut event",
    "DiamondLoupeFacet installed before measured workload registration/dispatch/reconfiguration",
    "Add/Replace/Remove selector bookkeeping",
    "fallback delegatecall dispatch",
  ],
  note:
    "Gas is deterministic for identical EVM state and calldata. Repetition is not treated as an independent statistical sample.",
};

const { viem } = await network.create();
const publicClient = await viem.getPublicClient();
const accounts = await viem.getWalletClients();
const owner = accounts[0];
const seller = accounts[1];
const buyer = accounts[2];

async function receipt(hash: Hash) {
  const result = await publicClient.waitForTransactionReceipt({ hash });
  assert.equal(result.status, "success", `Transaction ${hash} reverted`);
  return result;
}

async function recordTx(input: {
  experiment: string;
  architecture: Architecture;
  scenario: string;
  hash: Hash;
  workload?: string;
  scale?: number;
  domainCount?: number;
  capabilityCount?: number;
  batchSize?: number;
  operation?: string;
  notes?: string;
}) {
  const r = await receipt(input.hash);

  records.push({
    experiment: input.experiment,
    architecture: input.architecture,
    scenario: input.scenario,
    workload: input.workload,
    scale: input.scale,
    domainCount: input.domainCount,
    capabilityCount: input.capabilityCount,
    batchSize: input.batchSize,
    operation: input.operation,
    gasUsed: r.gasUsed.toString(),
    txHash: input.hash,
    trace: await traceTransaction(publicClient, input.hash),
    notes: input.notes,
  });

  return r;
}

/// viem.deployContract returns the contract instance but not the deployment receipt.
/// With automining enabled, deployment is the only transaction in the newly mined block.
async function deployMeasured(name: string, args: readonly unknown[] = []) {
  const before = await publicClient.getBlockNumber();
  const contract = await viem.deployContract(name as never, args as never);
  const after = await publicClient.getBlockNumber();

  assert.ok(after > before);

  const block = await publicClient.getBlock({
    blockNumber: after,
    includeTransactions: true,
  });
  assert.equal(block.transactions.length, 1);

  const first = block.transactions[0] as Hash | { hash: Hash };
  const hash = typeof first === "string" ? first : first.hash;

  const deploymentReceipt = await publicClient.waitForTransactionReceipt({
    hash,
  });

  return { contract: contract as any, receipt: deploymentReceipt, hash };
}

async function installFacet(
  diamondAddress: `0x${string}`,
  facet: any,
  action: 0 | 1 | 2,
  selectors = selectorsOf(facet.abi),
) {
  const cut = await viem.getContractAt("IDiamondCut", diamondAddress);

  return cut.write.diamondCut([
    [
      {
        facetAddress: action === 2 ? zeroAddress : facet.address,
        action,
        functionSelectors: selectors,
      },
    ],
    zeroAddress,
    "0x",
  ]);
}

async function deployEip2535Base() {
  const cutFacet = await viem.deployContract("DiamondCutFacet");
  const diamond = await viem.deployContract("Diamond", [
    owner.account.address,
    cutFacet.address,
  ]);
  const loupeFacet = await viem.deployContract("DiamondLoupeFacet");

  // Keep the measured EIP-2535 stack feature-complete with respect to the
  // baseline described by the paper: management + loupe + fallback dispatch.
  // The loupe is installed before workload selectors so every measured
  // registration/reconfiguration runs against the same practical baseline.
  await receipt(await installFacet(diamond.address, loupeFacet, 0));

  const loupe = await viem.getContractAt("IDiamondLoupe", diamond.address);
  const facetAddresses = normalizeAddresses(await loupe.read.facetAddresses());

  assert.ok(
    facetAddresses.includes(cutFacet.address.toLowerCase()),
    "EIP-2535 baseline must expose DiamondCutFacet through the loupe",
  );
  assert.ok(
    facetAddresses.includes(loupeFacet.address.toLowerCase()),
    "EIP-2535 baseline must expose DiamondLoupeFacet through the loupe",
  );

  return { cutFacet, diamond, loupeFacet, loupe };
}

async function deployEip2535(workload: any) {
  const stack = await deployEip2535Base();
  await receipt(await installFacet(stack.diamond.address, workload, 0));

  const workloadSelectors = selectorsOf(workload.abi);
  for (const selector of workloadSelectors) {
    const resolvedFacet = await stack.loupe.read.facetAddress([selector]);
    assert.equal(
      normalizeAddress(resolvedFacet),
      workload.address.toLowerCase(),
      `workload selector ${selector} must resolve to the workload facet`,
    );
  }

  return {
    address: stack.diamond.address,
    contract: await viem.getContractAt(
      "BenchmarkWorkload",
      stack.diamond.address,
    ),
  };
}

async function deployDiamondCore(workload: any) {
  const core = await viem.deployContract("DiamondCore", [owner.account.address]);
  const selectors = selectorsOf(workload.abi);
  const facets = selectors.map(() => workload.address);

  await receipt(await core.write.bindBatch([selectors, facets]));

  return {
    address: core.address,
    contract: await viem.getContractAt("BenchmarkWorkload", core.address),
  };
}

async function deployCare(workload: any, scenario: string) {
  const kernel = await viem.deployContract("RuntimeKernel", [
    owner.account.address,
  ]);
  const d = domain(`workload.${scenario}`);
  const cap = capability(`workload.${scenario}`);
  const ra = await viem.deployContract("ResolutionAuthority", [
    d,
    owner.account.address,
  ]);

  await receipt(await kernel.write.registerDomain([d, ra.address]));
  await receipt(await ra.write.admitModule([workload.address]));
  await receipt(await ra.write.bind([cap, workload.address]));

  return { kernel, ra, domainId: d, capabilityId: cap };
}

async function setupMarketplaceAssets(spender: `0x${string}`, tokenId: bigint) {
  const token = await viem.deployContract("MockERC20");
  const nft = await viem.deployContract("MockERC721");

  await receipt(await token.write.mint([buyer.account.address, 1_000n]));
  await receipt(await nft.write.mint([seller.account.address, tokenId]));
  await receipt(
    await token.write.approve([spender, 25n], { account: buyer.account }),
  );
  await receipt(
    await nft.write.approve([spender, tokenId], { account: seller.account }),
  );

  return { token, nft };
}

after(async () => {
  metadata.nodeVersion = process.version;
  metadata.chainId = await publicClient.getChainId();

  await mkdir(RESULTS_DIR, { recursive: true });

  await writeFile(
    `${RESULTS_DIR}/benchmark-records.json`,
    JSON.stringify(records, null, 2),
    "utf8",
  );

  await writeFile(
    `${RESULTS_DIR}/environment.json`,
    JSON.stringify(metadata, null, 2),
    "utf8",
  );

  const header = [
    "experiment",
    "architecture",
    "scenario",
    "workload",
    "scale",
    "domainCount",
    "capabilityCount",
    "batchSize",
    "operation",
    "gasUsed",
    "SLOAD",
    "SSTORE",
    "CALL",
    "STATICCALL",
    "DELEGATECALL",
    "txHash",
    "notes",
  ];

  const lines = [header.join(",")];

  for (const r of records) {
    const t = r.trace;
    const row = [
      r.experiment,
      r.architecture,
      r.scenario,
      r.workload ?? "",
      r.scale ?? "",
      r.domainCount ?? "",
      r.capabilityCount ?? "",
      r.batchSize ?? "",
      r.operation ?? "",
      r.gasUsed,
      t?.SLOAD ?? "",
      t?.SSTORE ?? "",
      t?.CALL ?? "",
      t?.STATICCALL ?? "",
      t?.DELEGATECALL ?? "",
      r.txHash,
      JSON.stringify(r.notes ?? ""),
    ];
    lines.push(row.join(","));
  }

  await writeFile(
    `${RESULTS_DIR}/benchmark-records.csv`,
    lines.join("\n"),
    "utf8",
  );

  console.log(
    `\nAcademic benchmark ${BENCHMARK_VERSION} data written to ${RESULTS_DIR}/`,
  );
});

describe(
  "Core v2 preliminary evaluation: CARE vs EIP-2535 Diamond with methodological controls",
  () => {
    it("E1 - workload ladder isolates absolute and relative runtime overhead", async () => {
      const architectures: Architecture[] = [
        "direct",
        "diamond-eip2535",
        "diamond-core",
        "care",
      ];

      const workloads = [
        "W0-compute",
        "W1-state-write",
        "W2-external-read",
        "W3-state-and-external-call",
        "W4-marketplace",
      ] as const;

      for (const workloadName of workloads) {
        for (const architecture of architectures) {
          // The same Solidity contract is used in all execution architectures.
          const workload = await viem.deployContract("BenchmarkWorkload");

          let executionAddress: `0x${string}`;
          let directOrDiamond: any | null = null;
          let care:
            | {
                kernel: any;
                domainId: `0x${string}`;
                capabilityId: `0x${string}`;
              }
            | null = null;

          if (architecture === "direct") {
            executionAddress = workload.address;
            directOrDiamond = workload;
          } else if (architecture === "diamond-eip2535") {
            const stack = await deployEip2535(workload);
            executionAddress = stack.address;
            directOrDiamond = stack.contract;
          } else if (architecture === "diamond-core") {
            const stack = await deployDiamondCore(workload);
            executionAddress = stack.address;
            directOrDiamond = stack.contract;
          } else {
            const stack = await deployCare(workload, workloadName);
            executionAddress = stack.kernel.address;
            care = {
              kernel: stack.kernel,
              domainId: stack.domainId,
              capabilityId: stack.capabilityId,
            };
          }

          let hash: Hash;

          if (workloadName === "W0-compute") {
            if (care) {
              const payload = encodeFunctionData({
                abi: workload.abi,
                functionName: "w0Compute",
                args: [42n],
              });
              hash = await care.kernel.write.execute([
                care.domainId,
                care.capabilityId,
                payload,
              ]);
            } else {
              hash = await directOrDiamond.write.w0Compute([42n]);
            }
          } else if (workloadName === "W1-state-write") {
            if (care) {
              const payload = encodeFunctionData({
                abi: workload.abi,
                functionName: "w1StateWrite",
                args: [123n],
              });
              hash = await care.kernel.write.execute([
                care.domainId,
                care.capabilityId,
                payload,
              ]);
            } else {
              hash = await directOrDiamond.write.w1StateWrite([123n]);
            }
          } else if (workloadName === "W2-external-read") {
            const readService = await viem.deployContract("MockReadService", [
              3n,
            ]);

            if (care) {
              const payload = encodeFunctionData({
                abi: workload.abi,
                functionName: "w2ExternalRead",
                args: [readService.address, 42n],
              });
              hash = await care.kernel.write.execute([
                care.domainId,
                care.capabilityId,
                payload,
              ]);
            } else {
              hash = await directOrDiamond.write.w2ExternalRead([
                readService.address,
                42n,
              ]);
            }
          } else if (workloadName === "W3-state-and-external-call") {
            const counter = await viem.deployContract("MockCounterService");

            if (care) {
              const payload = encodeFunctionData({
                abi: workload.abi,
                functionName: "w3StateAndExternalCall",
                args: [counter.address, 7n],
              });
              hash = await care.kernel.write.execute([
                care.domainId,
                care.capabilityId,
                payload,
              ]);
            } else {
              hash = await directOrDiamond.write.w3StateAndExternalCall([
                counter.address,
                7n,
              ]);
            }
          } else {
            const tokenId = 1n;
            const assets = await setupMarketplaceAssets(
              executionAddress,
              tokenId,
            );

            if (care) {
              const payload = encodeFunctionData({
                abi: workload.abi,
                functionName: "w4MarketplaceRedeem",
                args: [
                  assets.token.address,
                  assets.nft.address,
                  seller.account.address,
                  tokenId,
                  25n,
                ],
              });

              hash = await care.kernel.write.execute(
                [care.domainId, care.capabilityId, payload],
                { account: buyer.account },
              );
            } else {
              hash = await directOrDiamond.write.w4MarketplaceRedeem(
                [
                  assets.token.address,
                  assets.nft.address,
                  seller.account.address,
                  tokenId,
                  25n,
                ],
                { account: buyer.account },
              );
            }
          }

          await recordTx({
            experiment: "workload-ladder",
            architecture,
            scenario: workloadName,
            workload: workloadName,
            hash,
            notes:
              architecture === "diamond-core"
                ? "Routing-only methodological control; not a full EIP-2535 implementation."
                : undefined,
          });
        }
      }
    });

    it("E2 - routing-table cardinality remains a controlled supporting experiment", async () => {
      const scales = [1, 10, 50, 100];

      for (const scale of scales) {
        const selectors = Array.from({ length: scale }, (_, i) =>
          syntheticSelector(i + 1),
        );
        const calldata = (`${selectors[selectors.length - 1]}${encodeAbiParameters(
          parseAbiParameters("uint256"),
          [42n],
        ).slice(2)}`) as `0x${string}`;

        // EIP-2535 Diamond.
        {
          const stack = await deployEip2535Base();
          const v1 = await viem.deployContract("GenericWorkloadV1");

          const cut = await viem.getContractAt(
            "IDiamondCut",
            stack.diamond.address,
          );
          await recordTx({
            experiment: "routing-cardinality-registration",
            architecture: "diamond-eip2535",
            scenario: `entries-${scale}`,
            scale,
            capabilityCount: scale,
            hash: await cut.write.diamondCut([
              [
                {
                  facetAddress: v1.address,
                  action: 0,
                  functionSelectors: selectors,
                },
              ],
              zeroAddress,
              "0x",
            ]),
            notes:
              "DiamondCut + DiamondLoupe are pre-installed; measured registration adds workload selectors with EIP-2535 facet/loupe bookkeeping.",
          });

          await recordTx({
            experiment: "routing-cardinality-dispatch",
            architecture: "diamond-eip2535",
            scenario: `entries-${scale}`,
            scale,
            capabilityCount: scale,
            hash: await owner.sendTransaction({
              to: stack.diamond.address,
              data: calldata,
            }),
          });
        }

        // Routing-only Diamond control.
        {
          const core = await viem.deployContract("DiamondCore", [
            owner.account.address,
          ]);
          const v1 = await viem.deployContract("GenericWorkloadV1");
          const facets = selectors.map(() => v1.address);

          await recordTx({
            experiment: "routing-cardinality-registration",
            architecture: "diamond-core",
            scenario: `entries-${scale}`,
            scale,
            capabilityCount: scale,
            hash: await core.write.bindBatch([selectors, facets]),
            notes:
              "Control metric: selector-to-facet mapping without EIP-2535 loupe bookkeeping.",
          });

          await recordTx({
            experiment: "routing-cardinality-dispatch",
            architecture: "diamond-core",
            scenario: `entries-${scale}`,
            scale,
            capabilityCount: scale,
            hash: await owner.sendTransaction({
              to: core.address,
              data: calldata,
            }),
          });
        }

        // CARE.
        {
          const kernel = await viem.deployContract("RuntimeKernel", [
            owner.account.address,
          ]);
          const v1 = await viem.deployContract("GenericWorkloadV1");
          const d = domain(`cardinality.${scale}`);
          const ra = await viem.deployContract("ResolutionAuthority", [
            d,
            owner.account.address,
          ]);
          await receipt(await kernel.write.registerDomain([d, ra.address]));

          const caps = Array.from({ length: scale }, (_, i) =>
            syntheticCapability(i + 1),
          );
          const modules = caps.map(() => v1.address);
          await recordTx({
            experiment: "routing-cardinality-admission",
            architecture: "care",
            scenario: `entries-${scale}`,
            scale,
            capabilityCount: scale,
            hash: await ra.write.admitModule([v1.address]),
          });

          await recordTx({
            experiment: "routing-cardinality-registration",
            architecture: "care",
            scenario: `entries-${scale}`,
            scale,
            capabilityCount: scale,
            hash: await ra.write.bindBatch([caps, modules]),
            notes:
              "CARE binding updates domain-local mappings and reference counts; admission measured separately.",
          });

          await recordTx({
            experiment: "routing-cardinality-dispatch",
            architecture: "care",
            scenario: `entries-${scale}`,
            scale,
            capabilityCount: scale,
            hash: await kernel.write.execute([
              d,
              caps[caps.length - 1],
              calldata,
            ]),
          });
        }
      }
    });

    it("E3 - varies real CARE domain count while total capability count stays fixed", async () => {
      const totalCapabilities = 100;
      const domainCounts = [1, 2, 5, 10, 20];

      for (const domainCount of domainCounts) {
        const selectors = Array.from(
          { length: totalCapabilities },
          (_, i) => syntheticSelector(i + 1),
        );
        const finalCalldata = (`${selectors[selectors.length - 1]}${encodeAbiParameters(
          parseAbiParameters("uint256"),
          [42n],
        ).slice(2)}`) as `0x${string}`;

        // Constant 100-selector EIP-2535 reference line.
        {
          const stack = await deployEip2535Base();
          const v1 = await viem.deployContract("GenericWorkloadV1");
          const cut = await viem.getContractAt(
            "IDiamondCut",
            stack.diamond.address,
          );

          await receipt(
            await cut.write.diamondCut([
              [
                {
                  facetAddress: v1.address,
                  action: 0,
                  functionSelectors: selectors,
                },
              ],
              zeroAddress,
              "0x",
            ]),
          );

          await recordTx({
            experiment: "domain-growth-dispatch",
            architecture: "diamond-eip2535",
            scenario: `care-domain-count-${domainCount}`,
            domainCount,
            capabilityCount: totalCapabilities,
            hash: await owner.sendTransaction({
              to: stack.diamond.address,
              data: finalCalldata,
            }),
            notes:
              "Diamond has no CARE domain concept; this is a constant-total-capability reference line.",
          });
        }

        // CARE: N independent RAs, 100 capabilities distributed evenly.
        {
          const kernel = await viem.deployContract("RuntimeKernel", [
            owner.account.address,
          ]);
          const v1 = await viem.deployContract("GenericWorkloadV1");
          const perDomain = totalCapabilities / domainCount;

          let globalIndex = 1;
          let finalDomain = domain("uninitialized");
          let finalCapability = syntheticCapability(1);

          for (let dIndex = 0; dIndex < domainCount; ++dIndex) {
            const d = domain(`growth.${domainCount}.${dIndex}`);
            const raDeploy = await deployMeasured("ResolutionAuthority", [
              d,
              owner.account.address,
            ]);

            records.push({
              experiment: "domain-growth-partition-cost",
              architecture: "care",
              scenario: `domains-${domainCount}`,
              domainCount,
              capabilityCount: totalCapabilities,
              operation: "ra-deployment",
              gasUsed: raDeploy.receipt.gasUsed.toString(),
              txHash: raDeploy.hash,
              trace: await traceTransaction(publicClient, raDeploy.hash),
            });

            await recordTx({
              experiment: "domain-growth-partition-cost",
              architecture: "care",
              scenario: `domains-${domainCount}`,
              domainCount,
              capabilityCount: totalCapabilities,
              operation: "register-domain",
              hash: await kernel.write.registerDomain([
                d,
                raDeploy.contract.address,
              ]),
            });

            await recordTx({
              experiment: "domain-growth-partition-cost",
              architecture: "care",
              scenario: `domains-${domainCount}`,
              domainCount,
              capabilityCount: totalCapabilities,
              operation: "admit-module",
              hash: await raDeploy.contract.write.admitModule([v1.address]),
            });

            const caps: `0x${string}`[] = [];
            const modules: `0x${string}`[] = [];

            for (let i = 0; i < perDomain; ++i) {
              const cap = syntheticCapability(globalIndex++);
              caps.push(cap);
              modules.push(v1.address);
              finalDomain = d;
              finalCapability = cap;
            }

            await recordTx({
              experiment: "domain-growth-partition-cost",
              architecture: "care",
              scenario: `domains-${domainCount}`,
              domainCount,
              capabilityCount: totalCapabilities,
              operation: "bind-domain-capabilities",
              hash: await raDeploy.contract.write.bindBatch([caps, modules]),
            });
          }

          await recordTx({
            experiment: "domain-growth-dispatch",
            architecture: "care",
            scenario: `domains-${domainCount}`,
            domainCount,
            capabilityCount: totalCapabilities,
            hash: await kernel.write.execute([
              finalDomain,
              finalCapability,
              finalCalldata,
            ]),
          });
        }
      }
    });

    it("E4 - evolution sensitivity uses a routing-only control and a standards-compliant baseline", async () => {
      const batchSizes = [1, 5, 10, 25];

      for (const batchSize of batchSizes) {
        const selectors = Array.from({ length: batchSize }, (_, i) =>
          syntheticSelector(i + 1),
        );
        const caps = Array.from({ length: batchSize }, (_, i) =>
          syntheticCapability(i + 1),
        );

        // EIP-2535 Diamond: practical baseline with required management bookkeeping.
        {
          const stack = await deployEip2535Base();
          const v1 = await viem.deployContract("GenericWorkloadV1");
          await receipt(
            await installFacet(stack.diamond.address, v1, 0, selectors),
          );

          const v2 = await deployMeasured("GenericWorkloadV2");
          records.push({
            experiment: "evolution-module-deployment",
            architecture: "diamond-eip2535",
            scenario: `replace-${batchSize}`,
            batchSize,
            gasUsed: v2.receipt.gasUsed.toString(),
            txHash: v2.hash,
            trace: await traceTransaction(publicClient, v2.hash),
          });

          await recordTx({
            experiment: "evolution-reconfiguration",
            architecture: "diamond-eip2535",
            scenario: `replace-${batchSize}`,
            batchSize,
            hash: await installFacet(
              stack.diamond.address,
              v2.contract,
              1,
              selectors,
            ),
            notes:
              "Practical EIP-2535 baseline with DiamondCut + DiamondLoupe installed before measured selector replacement.",
          });
        }

        // DiamondCore: fair routing-map mutation control.
        {
          const core = await viem.deployContract("DiamondCore", [
            owner.account.address,
          ]);
          const v1 = await viem.deployContract("GenericWorkloadV1");
          await receipt(
            await core.write.bindBatch([
              selectors,
              selectors.map(() => v1.address),
            ]),
          );

          const v2 = await deployMeasured("GenericWorkloadV2");
          records.push({
            experiment: "evolution-module-deployment",
            architecture: "diamond-core",
            scenario: `replace-${batchSize}`,
            batchSize,
            gasUsed: v2.receipt.gasUsed.toString(),
            txHash: v2.hash,
            trace: await traceTransaction(publicClient, v2.hash),
            notes:
              "Routing-only control; identical implementation bytecode to CARE/EIP-2535 experiment.",
          });

          await recordTx({
            experiment: "evolution-reconfiguration",
            architecture: "diamond-core",
            scenario: `replace-${batchSize}`,
            batchSize,
            hash: await core.write.bindBatch([
              selectors,
              selectors.map(() => v2.contract.address),
            ]),
          });
        }

        // CARE: domain-local capability mapping mutation.
        {
          const d = domain(`evolution.${batchSize}`);
          const ra = await viem.deployContract("ResolutionAuthority", [
            d,
            owner.account.address,
          ]);
          const v1 = await viem.deployContract("GenericWorkloadV1");
          await receipt(await ra.write.admitModule([v1.address]));
          await receipt(
            await ra.write.bindBatch([caps, caps.map(() => v1.address)]),
          );

          const v2 = await deployMeasured("GenericWorkloadV2");
          records.push({
            experiment: "evolution-module-deployment",
            architecture: "care",
            scenario: `replace-${batchSize}`,
            batchSize,
            gasUsed: v2.receipt.gasUsed.toString(),
            txHash: v2.hash,
            trace: await traceTransaction(publicClient, v2.hash),
          });

          await recordTx({
            experiment: "evolution-module-admission",
            architecture: "care",
            scenario: `replace-${batchSize}`,
            batchSize,
            hash: await ra.write.admitModule([v2.contract.address]),
          });

          await recordTx({
            experiment: "evolution-reconfiguration",
            architecture: "care",
            scenario: `replace-${batchSize}`,
            batchSize,
            hash: await ra.write.bindBatch([
              caps,
              caps.map(() => v2.contract.address),
            ]),
            notes:
              "CARE replaces local bindings and reference counts; new module admission measured separately.",
          });
        }
      }
    });

    it("E5 - CARE architectural-concern ablation quantifies SS, SA and OH cost", async () => {
      const kernel = await viem.deployContract("RuntimeKernel", [
        owner.account.address,
      ]);
      const module = await viem.deployContract("ArchitecturalConcernModule");
      const ss = await viem.deployContract("SharedArchitecturalState", [
        owner.account.address,
      ]);
      const service = await viem.deployContract("FeeService", [50]);
      const hub = await viem.deployContract("ObservationHub", [
        owner.account.address,
      ]);

      const d = domain("concern-ablation");
      const ra = await viem.deployContract("ResolutionAuthority", [
        d,
        owner.account.address,
      ]);

      const key = capability("policy-value");
      await receipt(await ss.write.setUint([key, 17n]));
      await receipt(await kernel.write.registerDomain([d, ra.address]));
      await receipt(await kernel.write.setObservationHub([hub.address]));
      await receipt(await hub.write.setEmitter([kernel.address, true]));

      const caps = {
        base: capability("concern.base"),
        state: capability("concern.state"),
        service: capability("concern.service"),
        stateAndService: capability("concern.state-service"),
      };

      await receipt(await ra.write.admitModule([module.address]));
      await receipt(
        await ra.write.bindBatch([
          [caps.base, caps.state, caps.service, caps.stateAndService],
          [module.address, module.address, module.address, module.address],
        ]),
      );

      const basePayload = encodeFunctionData({
        abi: module.abi,
        functionName: "base",
        args: [10_000n],
      });
      await recordTx({
        experiment: "concern-ablation",
        architecture: "care",
        scenario: "A0-base",
        hash: await kernel.write.execute([d, caps.base, basePayload]),
        notes: "RK+RA+EM only.",
      });

      const statePayload = encodeFunctionData({
        abi: module.abi,
        functionName: "withStateRead",
        args: [ss.address, key, 10_000n],
      });
      await recordTx({
        experiment: "concern-ablation",
        architecture: "care",
        scenario: "A1-plus-SS-read",
        hash: await kernel.write.execute([d, caps.state, statePayload]),
        notes: "EM reads SS; SS remains the state owner.",
      });

      const servicePayload = encodeFunctionData({
        abi: module.abi,
        functionName: "withService",
        args: [service.address, 10_000n, 0],
      });
      await recordTx({
        experiment: "concern-ablation",
        architecture: "care",
        scenario: "A2-plus-SA-call",
        hash: await kernel.write.execute([d, caps.service, servicePayload]),
        notes: "EM consumes independent SA behavior. SA does not read SS.",
      });

      const stateAndServicePayload = encodeFunctionData({
        abi: module.abi,
        functionName: "withStateAndService",
        args: [ss.address, service.address, key, 10_000n, 0],
      });
      await recordTx({
        experiment: "concern-ablation",
        architecture: "care",
        scenario: "A3-plus-SS-and-SA",
        hash: await kernel.write.execute([
          d,
          caps.stateAndService,
          stateAndServicePayload,
        ]),
      });

      await recordTx({
        experiment: "concern-ablation",
        architecture: "care",
        scenario: "A4-plus-SS-SA-OH",
        hash: await kernel.write.executeObserved([
          d,
          caps.stateAndService,
          stateAndServicePayload,
        ]),
        notes: "Adds independent ObservationHub to A3.",
      });

      await receipt(await hub.write.setForceFailure([true]));
      const failedObservation = await recordTx({
        experiment: "concern-ablation",
        architecture: "care",
        scenario: "A5-OH-failure-swallowed",
        hash: await kernel.write.executeObserved([
          d,
          caps.stateAndService,
          stateAndServicePayload,
        ]),
        notes:
          "ObservationHub deliberately reverts; business transaction must remain successful.",
      });

      assert.equal(failedObservation.status, "success");
    });
  },
);
