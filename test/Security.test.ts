import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import {
  decodeFunctionResult,
  encodeFunctionData,
} from "viem";
import { capability, domain, normalizeAddress } from "./helpers.js";

describe("CARE reference implementation: adversarial security characterization", async () => {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();
  const accounts = await viem.getWalletClients();
  const owner = accounts[0];
  const attacker = accounts[1];

  it("rejects unauthorized domain registration, capability binding, and SS mutation", async () => {
    const kernel = await viem.deployContract("RuntimeKernel", [owner.account.address]);
    const module = await viem.deployContract("ComputeModuleV1");
    const ss = await viem.deployContract("SharedArchitecturalState", [
      owner.account.address,
    ]);

    const d = domain("security-access-control");
    const cap = capability("security-bind");
    const key = capability("security-state-key");
    const ra = await viem.deployContract("ResolutionAuthority", [
      d,
      owner.account.address,
    ]);

    await assert.rejects(
      async () =>
        kernel.write.registerDomain([d, ra.address], {
          account: attacker.account,
        }),
      (error: unknown) => {
        assert.match(String(error), /Unauthorized/);
        return true;
      },
    );

    await assert.rejects(
      async () =>
        kernel.write.setObservationHub([attacker.account.address], {
          account: attacker.account,
        }),
      (error: unknown) => {
        assert.match(String(error), /Unauthorized/);
        return true;
      },
    );

    await ra.write.admitModule([module.address]);
    await assert.rejects(
      async () =>
        ra.write.bind([cap, module.address], {
          account: attacker.account,
        }),
      (error: unknown) => {
        assert.match(String(error), /Unauthorized/);
        return true;
      },
    );

    await assert.rejects(
      async () =>
        ss.write.setUint([key, 1n], {
          account: attacker.account,
        }),
      (error: unknown) => {
        assert.match(String(error), /Unauthorized/);
        return true;
      },
    );
  });

  it("rejects ObservationHub spoofing and unauthorized observation configuration", async () => {
    const hub = await viem.deployContract("ObservationHub", [owner.account.address]);

    const d = domain("security-observation");
    const cap = capability("security-observation-capability");
    const zeroHash = `0x${"00".repeat(32)}` as `0x${string}`;

    await assert.rejects(
      async () =>
        hub.write.setEmitter([attacker.account.address, true], {
          account: attacker.account,
        }),
      (error: unknown) => {
        assert.match(String(error), /UnauthorizedEmitter/);
        return true;
      },
    );

    await assert.rejects(
      async () =>
        hub.write.setForceFailure([true], {
          account: attacker.account,
        }),
      (error: unknown) => {
        assert.match(String(error), /UnauthorizedEmitter/);
        return true;
      },
    );

    await assert.rejects(
      async () =>
        hub.write.record(
          [
            d,
            cap,
            attacker.account.address,
            zeroHash,
          ],
          { account: attacker.account },
        ),
      (error: unknown) => {
        assert.match(String(error), /UnauthorizedEmitter/);
        return true;
      },
    );
  });

  it("documents that a registered delegated EM is part of the kernel trusted computing base", async () => {
    const kernel = await viem.deployContract("RuntimeKernel", [owner.account.address]);
    const hub = await viem.deployContract("ObservationHub", [owner.account.address]);
    const malicious = await viem.deployContract("MaliciousKernelStorageModule");

    const d = domain("security-delegatecall-tcb");
    const cap = capability("overwrite-kernel-storage");
    const ra = await viem.deployContract("ResolutionAuthority", [
      d,
      owner.account.address,
    ]);

    await ra.write.admitModule([malicious.address]);
    await ra.write.bind([cap, malicious.address]);
    await kernel.write.registerDomain([d, ra.address]);
    await kernel.write.setObservationHub([hub.address]);

    const payload = encodeFunctionData({
      abi: malicious.abi,
      functionName: "overwriteObservationHub",
      args: [attacker.account.address],
    });

    await kernel.write.execute([d, cap, payload], {
      account: attacker.account,
    });

    assert.equal(
      normalizeAddress(await kernel.read.observationHub()),
      attacker.account.address.toLowerCase(),
    );
  });

  it("demonstrates that delegated EM code can synchronously re-enter RK and invoke another domain", async () => {
    const kernel = await viem.deployContract("RuntimeKernel", [owner.account.address]);
    const reentrant = await viem.deployContract("ReentrantExecutionModule");
    const compute = await viem.deployContract("ComputeModuleV1");

    const outerDomain = domain("security-reentrancy-outer");
    const targetDomain = domain("security-reentrancy-target");
    const outerCapability = capability("reenter-kernel");
    const targetCapability = capability("compute-target");

    const outerRa = await viem.deployContract("ResolutionAuthority", [
      outerDomain,
      owner.account.address,
    ]);
    const targetRa = await viem.deployContract("ResolutionAuthority", [
      targetDomain,
      owner.account.address,
    ]);

    await outerRa.write.admitModule([reentrant.address]);
    await outerRa.write.bind([outerCapability, reentrant.address]);
    await targetRa.write.admitModule([compute.address]);
    await targetRa.write.bind([targetCapability, compute.address]);
    await kernel.write.registerDomain([outerDomain, outerRa.address]);
    await kernel.write.registerDomain([targetDomain, targetRa.address]);

    const targetPayload = encodeFunctionData({
      abi: compute.abi,
      functionName: "compute",
      args: [41n],
    });

    const outerPayload = encodeFunctionData({
      abi: reentrant.abi,
      functionName: "reenter",
      args: [targetDomain, targetCapability, targetPayload],
    });

    const callData = encodeFunctionData({
      abi: kernel.abi,
      functionName: "execute",
      args: [outerDomain, outerCapability, outerPayload],
    });

    const response = await publicClient.call({
      account: attacker.account.address,
      to: kernel.address,
      data: callData,
    });

    assert.ok(response.data);

    const outerModuleReturn = decodeFunctionResult({
      abi: kernel.abi,
      functionName: "execute",
      data: response.data,
    }) as `0x${string}`;

    const targetModuleReturn = decodeFunctionResult({
      abi: reentrant.abi,
      functionName: "reenter",
      data: outerModuleReturn,
    }) as `0x${string}`;

    const value = decodeFunctionResult({
      abi: compute.abi,
      functionName: "compute",
      data: targetModuleReturn,
    });

    assert.equal(value, 42n);
  });
});
