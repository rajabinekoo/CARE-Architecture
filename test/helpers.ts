import assert from "node:assert/strict";
import type { Abi, Hash, Hex } from "viem";
import {
  encodeFunctionData,
  isAddress,
  isHex,
  keccak256,
  stringToHex,
  toFunctionSelector,
  type AbiFunction,
} from "viem";

// Hardhat may expose contract ABIs as Abi rather than literal tuples. Validate
// decoded results at the test boundary instead of hiding unknown with casts.
export function normalizeAddress(value: unknown): string {
  assert.ok(typeof value === "string" && isAddress(value, { strict: false }), "Expected an EVM address");
  return value.toLowerCase();
}

export function normalizeAddresses(value: unknown): string[] {
  assert.ok(Array.isArray(value), "Expected an array of EVM addresses");
  return value.map(normalizeAddress);
}

export function requireHex(value: unknown): Hex {
  assert.ok(typeof value === "string" && isHex(value), "Expected hex-encoded ABI data");
  return value;
}

export type Architecture =
  | "direct"
  | "diamond-eip2535"
  | "diamond-core"
  | "care";

export type TraceCounts = {
  SLOAD: number;
  SSTORE: number;
  CALL: number;
  STATICCALL: number;
  DELEGATECALL: number;
};

export type BenchmarkRecord = {
  experiment: string;
  architecture: Architecture;
  scenario: string;
  gasUsed: string;
  txHash: Hash;
  workload?: string;
  scale?: number;
  domainCount?: number;
  capabilityCount?: number;
  batchSize?: number;
  operation?: string;
  trace?: TraceCounts | null;
  notes?: string;
};

export function selectorsOf(abi: Abi): `0x${string}`[] {
  return (abi as readonly unknown[])
    .filter((item): item is AbiFunction => {
      return (
        typeof item === "object" &&
        item !== null &&
        "type" in item &&
        (item as { type?: string }).type === "function"
      );
    })
    .map((item) => toFunctionSelector(item));
}

export function selectorOf(
  abi: Abi,
  functionName: string,
): `0x${string}` {
  const fn = (abi as readonly unknown[]).find(
    (item): item is AbiFunction =>
      typeof item === "object" &&
      item !== null &&
      "type" in item &&
      (item as { type?: string }).type === "function" &&
      "name" in item &&
      (item as { name?: string }).name === functionName,
  );
  if (!fn) {
    throw new Error(`Function ${functionName} not found in ABI`);
  }
  return toFunctionSelector(fn);
}

export function capability(name: string): `0x${string}` {
  return keccak256(stringToHex(`care.capability.${name}`));
}

export function domain(name: string): `0x${string}` {
  return keccak256(stringToHex(`care.domain.${name}`));
}

export function syntheticSelector(index: number): `0x${string}` {
  const hash = keccak256(stringToHex(`syntheticCapability${index}(uint256)`));
  return `0x${hash.slice(2, 10)}`;
}

export function syntheticCapability(index: number): `0x${string}` {
  return keccak256(stringToHex(`care.synthetic.capability.${index}`));
}

export function encodeCall(
  abi: Abi,
  functionName: string,
  args: readonly unknown[],
): `0x${string}` {
  return encodeFunctionData({
    abi,
    functionName: functionName as never,
    args: args as never,
  });
}

export async function traceTransaction(
  publicClient: any,
  hash: Hash,
): Promise<TraceCounts | null> {
  try {
    const trace = await publicClient.request({
      method: "debug_traceTransaction",
      params: [
        hash,
        {
          disableMemory: true,
          disableStack: true,
          disableStorage: true,
        },
      ],
    });

    const counts: TraceCounts = {
      SLOAD: 0,
      SSTORE: 0,
      CALL: 0,
      STATICCALL: 0,
      DELEGATECALL: 0,
    };

    for (const log of trace?.structLogs ?? []) {
      if (log.op in counts) {
        counts[log.op as keyof TraceCounts] += 1;
      }
    }

    return counts;
  } catch {
    return null;
  }
}
