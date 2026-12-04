import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import {
  decodeAbiParameters,
  decodeFunctionResult,
  encodeFunctionData,
  parseAbiParameters,
  zeroAddress,
} from "viem";
import { capability, domain, normalizeAddress, normalizeAddresses, selectorsOf } from "./helpers.js";

describe("CARE reference implementation: architectural conformance", async () => {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();
  const accounts = await viem.getWalletClients();
  const owner = accounts[0];

  it("resolves the same capability independently in two domains", async () => {
    const kernel = await viem.deployContract("RuntimeKernel", [owner.account.address]);
    const v1 = await viem.deployContract("ComputeModuleV1");
    const v2 = await viem.deployContract("ComputeModuleV2");

    const domainA = domain("A");
    const domainB = domain("B");
    const cap = capability("compute");

    const raA = await viem.deployContract("ResolutionAuthority", [
      domainA,
      owner.account.address,
    ]);
    const raB = await viem.deployContract("ResolutionAuthority", [
      domainB,
      owner.account.address,
    ]);

    await raA.write.admitModule([v1.address]);
    await raA.write.bind([cap, v1.address]);
    await raB.write.admitModule([v2.address]);
    await raB.write.bind([cap, v2.address]);
    await kernel.write.registerDomain([domainA, raA.address]);
    await kernel.write.registerDomain([domainB, raB.address]);

    const payload = encodeFunctionData({
      abi: v1.abi,
      functionName: "compute",
      args: [40n],
    });

    async function callDomain(d: `0x${string}`) {
      const data = encodeFunctionData({
        abi: kernel.abi,
        functionName: "execute",
        args: [d, cap, payload],
      });

      const response = await publicClient.call({
        account: owner.account.address,
        to: kernel.address,
        data,
      });

      assert.ok(response.data);
      const inner = decodeFunctionResult({
        abi: kernel.abi,
        functionName: "execute",
        data: response.data,
      }) as `0x${string}`;

      const [value] = decodeAbiParameters(parseAbiParameters("uint256"), inner);
      return value;
    }

    assert.equal(await callDomain(domainA), 41n);
    assert.equal(await callDomain(domainB), 42n);
  });

  it("rejects a ResolutionAuthority registered under a different domain", async () => {
    const kernel = await viem.deployContract("RuntimeKernel", [owner.account.address]);

    const domainA = domain("authority-domain-A");
    const domainB = domain("authority-domain-B");
    const raA = await viem.deployContract("ResolutionAuthority", [
      domainA,
      owner.account.address,
    ]);

    await assert.rejects(
      async () => kernel.write.registerDomain([domainB, raA.address]),
      (error: unknown) => {
        assert.match(String(error), /AuthorityDomainMismatch/);
        return true;
      },
    );
    assert.equal(await kernel.read.authorityOf([domainB]), zeroAddress);

    await kernel.write.registerDomain([domainA, raA.address]);
    assert.equal(
      normalizeAddress(await kernel.read.authorityOf([domainA])),
      raA.address.toLowerCase(),
    );
  });

  it("keeps architectural-state writes outside delegated EM authority", async () => {
    const kernel = await viem.deployContract("RuntimeKernel", [owner.account.address]);
    const ss = await viem.deployContract("SharedArchitecturalState", [
      owner.account.address,
    ]);
    const malicious = await viem.deployContract("MaliciousStateWriterModule");

    const d = domain("state-negative-test");
    const cap = capability("attempt-state-write");
    const key = capability("critical-policy");

    const ra = await viem.deployContract("ResolutionAuthority", [
      d,
      owner.account.address,
    ]);

    await ra.write.admitModule([malicious.address]);
    await ra.write.bind([cap, malicious.address]);
    await kernel.write.registerDomain([d, ra.address]);

    const payload = encodeFunctionData({
      abi: malicious.abi,
      functionName: "attemptWrite",
      args: [ss.address, key, 999n],
    });

    await assert.rejects(
      async () => kernel.write.execute([d, cap, payload]),
      (error: unknown) => {
        assert.match(String(error), /Unauthorized/);
        return true;
      },
    );
    assert.equal(await ss.read.getUint([key]), 0n);
  });

  it("does not fail execution when ObservationHub fails", async () => {
    const kernel = await viem.deployContract("RuntimeKernel", [owner.account.address]);
    const hub = await viem.deployContract("ObservationHub", [owner.account.address]);
    const module = await viem.deployContract("ComputeModuleV1");

    const d = domain("observation");
    const cap = capability("compute");
    const ra = await viem.deployContract("ResolutionAuthority", [
      d,
      owner.account.address,
    ]);

    await ra.write.admitModule([module.address]);
    await ra.write.bind([cap, module.address]);
    await kernel.write.registerDomain([d, ra.address]);
    await kernel.write.setObservationHub([hub.address]);
    await hub.write.setEmitter([kernel.address, true]);
    await hub.write.setForceFailure([true]);

    const payload = encodeFunctionData({
      abi: module.abi,
      functionName: "compute",
      args: [7n],
    });

    const hash = await kernel.write.executeObserved([d, cap, payload]);
    const txReceipt = await publicClient.waitForTransactionReceipt({ hash });
    assert.equal(txReceipt.status, "success");
  });

  it("uses an EIP-2535 cut/loupe baseline rather than a selector-only mock", async () => {
    const cutFacet = await viem.deployContract("DiamondCutFacet");
    const diamond = await viem.deployContract("Diamond", [
      owner.account.address,
      cutFacet.address,
    ]);
    const loupe = await viem.deployContract("DiamondLoupeFacet");

    const diamondCut = await viem.getContractAt("IDiamondCut", diamond.address);

    await diamondCut.write.diamondCut([
      [
        {
          facetAddress: loupe.address,
          action: 0,
          functionSelectors: selectorsOf(loupe.abi),
        },
      ],
      "0x0000000000000000000000000000000000000000",
      "0x",
    ]);

    const loupeAtDiamond = await viem.getContractAt("IDiamondLoupe", diamond.address);
    const addresses = await loupeAtDiamond.read.facetAddresses();
    const normalizedAddresses = normalizeAddresses(addresses);

    assert.ok(normalizedAddresses.includes(cutFacet.address.toLowerCase()));
    assert.ok(normalizedAddresses.includes(loupe.address.toLowerCase()));
  });
});
