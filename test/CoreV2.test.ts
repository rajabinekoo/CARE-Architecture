import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import {
  decodeFunctionResult,
  encodeFunctionData,
  zeroAddress,
  zeroHash,
  type Hash,
} from "viem";
import { capability, domain, normalizeAddress as addr, requireHex } from "./helpers.js";

describe("CARE v2: core configuration conformance (G3)", async () => {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [global, adminA, adminB, user, attacker] = await viem.getWalletClients();
  const dA = domain("v2-A");
  const dB = domain("v2-B");
  const c1 = capability("v2-compute");
  const c2 = capability("v2-other");

  async function commit(tx: Promise<Hash>) {
    const hash = await tx;
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success", `Transaction ${hash} reverted`);
  }

  async function fixture() {
    const kernel = await viem.deployContract("RuntimeKernel", [global.account.address]);
    const a = await viem.deployContract("ResolutionAuthority", [dA, adminA.account.address]);
    const b = await viem.deployContract("ResolutionAuthority", [dB, adminB.account.address]);
    const v1 = await viem.deployContract("ComputeModuleV1");
    const v2 = await viem.deployContract("ComputeModuleV2");
    await commit(kernel.write.registerDomain([dA, a.address], { account: global.account }));
    await commit(kernel.write.registerDomain([dB, b.address], { account: global.account }));
    return { kernel, a, b, v1, v2 };
  }

  // Compare all tracked admissions, bindings and derived counts, not merely
  // the effective resolution. This also covers inactive RAs.
  async function snapshot(ra: Awaited<ReturnType<typeof fixture>>["a"], modules: `0x${string}`[]) {
    return {
      bindings: await Promise.all([c1, c2].map(c => ra.read.moduleOf([c]))),
      admissions: await Promise.all(modules.map(m => ra.read.isAdmitted([m]))),
      counts: await Promise.all(modules.map(m => ra.read.bindingCount([m]))),
    };
  }

  async function execute(
    kernel: Awaited<ReturnType<typeof fixture>>["kernel"],
    d: `0x${string}`, c: `0x${string}`, payload: `0x${string}`, value = 0n,
  ) {
    const response = await publicClient.call({
      account: user.account.address,
      to: kernel.address,
      data: encodeFunctionData({ abi: kernel.abi, functionName: "execute", args: [d, c, payload] }),
      value,
    });
    assert.ok(response.data);
    return requireHex(decodeFunctionResult({ abi: kernel.abi, functionName: "execute", data: response.data }));
  }

  it("C01: separates global and local administrative authority", async () => {
    const { kernel, a, b, v1 } = await fixture();
    await commit(a.write.admitModule([v1.address], { account: adminA.account }));
    await commit(a.write.bind([c1, v1.address], { account: adminA.account }));
    await commit(b.write.admitModule([v1.address], { account: adminB.account }));
    await commit(b.write.bind([c1, v1.address], { account: adminB.account }));
    const beforeA = await snapshot(a, [v1.address]);
    const beforeB = await snapshot(b, [v1.address]);
    for (const principal of [global, adminB, user, attacker]) {
      const opts = { account: principal.account };
      await assert.rejects(() => a.write.admitModule([v1.address], opts), /Unauthorized/);
      await assert.rejects(() => a.write.bind([c2, v1.address], opts), /Unauthorized/);
      await assert.rejects(() => a.write.bindBatch([[c2], [v1.address]], opts), /Unauthorized/);
      await assert.rejects(() => a.write.unbind([c1], opts), /Unauthorized/);
      await assert.rejects(() => a.write.revokeModule([v1.address], opts), /Unauthorized/);
    }
    await assert.rejects(() => b.write.bind([c2, v1.address], { account: adminA.account }), /Unauthorized/);
    for (const principal of [adminA, adminB, user, attacker]) {
      const opts = { account: principal.account };
      await assert.rejects(() => kernel.write.registerDomain([dA, a.address], opts), /Unauthorized/);
      await assert.rejects(() => kernel.write.deactivateDomain([dA], opts), /Unauthorized/);
      await assert.rejects(() => kernel.write.setObservationHub([v1.address], opts), /Unauthorized/);
    }
    assert.deepEqual(await snapshot(a, [v1.address]), beforeA);
    assert.deepEqual(await snapshot(b, [v1.address]), beforeB);
    assert.equal(addr(await kernel.read.authorityOf([dA])), addr(a.address));
    assert.equal(addr(await kernel.read.authorityOf([dB])), addr(b.address));
    assert.equal(await kernel.read.observationHub(), zeroAddress);
  });

  it("C02: admission is local; reusable modules and equal capability IDs are allowed", async () => {
    const { kernel, a, b, v1, v2 } = await fixture();
    const optsA = { account: adminA.account };
    const optsB = { account: adminB.account };
    await commit(a.write.admitModule([v1.address], optsA));
    assert.equal(await a.read.moduleOf([c1]), zeroAddress);
    assert.equal(await b.read.isAdmitted([v1.address]), false);
    await assert.rejects(() => b.write.bind([c1, v1.address], optsB), /ModuleNotAdmitted/);
    assert.equal(await b.read.moduleOf([c1]), zeroAddress);
    await commit(b.write.admitModule([v1.address], optsB));
    await commit(a.write.bind([c1, v1.address], optsA));
    await commit(b.write.bind([c1, v1.address], optsB));
    await commit(b.write.admitModule([v2.address], optsB));
    await commit(b.write.bind([c1, v2.address], optsB));
    await commit(b.write.revokeModule([v1.address], optsB));
    assert.equal(await a.read.isAdmitted([v1.address]), true);
    assert.equal(await b.read.isAdmitted([v1.address]), false);
    assert.equal(await a.read.bindingCount([v1.address]), 1n);
    const payload = encodeFunctionData({ abi: v1.abi, functionName: "compute", args: [40n] });
    assert.equal(decodeFunctionResult({ abi: v1.abi, functionName: "compute", data: await execute(kernel, dA, c1, payload) }), 41n);
    assert.equal(decodeFunctionResult({ abi: v2.abi, functionName: "compute", data: await execute(kernel, dB, c1, payload) }), 42n);
  });

  it("C03: rejects invalid registration, missing admission, and invalid identifiers", async () => {
    const { kernel, a, b, v1 } = await fixture();
    const opts = { account: adminA.account };
    const before = await snapshot(a, [v1.address]);
    await assert.rejects(() => kernel.write.registerDomain([dA, b.address]), /AuthorityDomainMismatch/);
    await assert.rejects(() => kernel.write.registerDomain([dA, user.account.address]), /InvalidAuthority/);
    await assert.rejects(() => kernel.write.registerDomain([dA, v1.address]), /InvalidAuthority/);
    await assert.rejects(() => kernel.write.registerDomain([zeroHash, a.address]), /InvalidDomain/);
    for (const invalid of [zeroAddress, user.account.address]) {
      await assert.rejects(() => a.write.admitModule([invalid], opts), /InvalidModule/);
      await assert.rejects(() => a.write.bind([c1, invalid], opts), /InvalidModule/);
    }
    await assert.rejects(() => a.write.bind([c1, v1.address], opts), /ModuleNotAdmitted/);
    await assert.rejects(() => a.write.revokeModule([v1.address], opts), /ModuleNotAdmitted/);
    await assert.rejects(() => a.read.resolve([c1]), /CapabilityNotBound/);
    await assert.rejects(() => a.write.unbind([c1], opts), /CapabilityNotBound/);
    await assert.rejects(() => a.write.bind([zeroHash, v1.address], opts), /InvalidCapability/);
    await assert.rejects(() => a.write.unbind([zeroHash], opts), /InvalidCapability/);
    assert.deepEqual(await snapshot(a, [v1.address]), before);
    assert.equal(addr(await kernel.read.authorityOf([dA])), addr(a.address));
    assert.equal(addr(await kernel.read.authorityOf([dB])), addr(b.address));
  });

  it("C04: atomic batch rejection, idempotency, reference counts and safe revocation", async () => {
    const { a, v1, v2 } = await fixture();
    const opts = { account: adminA.account };
    await commit(a.write.admitModule([v1.address], opts));
    await commit(a.write.admitModule([v1.address], opts));
    await commit(a.write.bindBatch([[c1, c2], [v1.address, v1.address]], opts));
    await commit(a.write.bind([c1, v1.address], opts));
    assert.equal(await a.read.bindingCount([v1.address]), 2n);
    await assert.rejects(() => a.write.revokeModule([v1.address], opts), /ModuleInUse/);
    const before = await snapshot(a, [v1.address, v2.address]);
    await assert.rejects(() => a.write.bindBatch([[c1, c2], [v1.address, v2.address]], opts), /ModuleNotAdmitted/);
    assert.deepEqual(await snapshot(a, [v1.address, v2.address]), before);
    await commit(a.write.admitModule([v2.address], opts));
    const admitted = await snapshot(a, [v1.address, v2.address]);
    // First entry would mutate a binding; later duplicate/invalid entry rejects the whole batch.
    await assert.rejects(() => a.write.bindBatch([[c1, c1], [v2.address, v1.address]], opts), /DuplicateCapability/);
    assert.deepEqual(await snapshot(a, [v1.address, v2.address]), admitted);
    await assert.rejects(() => a.write.bindBatch([[c1, zeroHash], [v2.address, v2.address]], opts), /InvalidCapability/);
    assert.deepEqual(await snapshot(a, [v1.address, v2.address]), admitted);
    await assert.rejects(() => a.write.bindBatch([[c1, c2], [v2.address, user.account.address]], opts), /InvalidModule/);
    assert.deepEqual(await snapshot(a, [v1.address, v2.address]), admitted);
    await assert.rejects(() => a.write.bindBatch([[c1], []], opts), /LengthMismatch/);
    await assert.rejects(() => a.write.bindBatch([[], []], opts), /LengthMismatch/);
    assert.deepEqual(await snapshot(a, [v1.address, v2.address]), admitted);
    await commit(a.write.bind([c1, v2.address], opts));
    assert.equal(await a.read.bindingCount([v1.address]), 1n);
    assert.equal(await a.read.bindingCount([v2.address]), 1n);
    await assert.rejects(() => a.write.revokeModule([v1.address], opts), /ModuleInUse/);
    await commit(a.write.unbind([c2], opts));
    assert.equal(await a.read.bindingCount([v1.address]), 0n);
    await commit(a.write.revokeModule([v1.address], opts));
    assert.equal(await a.read.isAdmitted([v1.address]), false);
    assert.equal(await a.read.moduleOf([c2]), zeroAddress);
    assert.equal(addr(await a.read.resolve([c1])), addr(v2.address));
    await assert.rejects(() => a.write.bind([c2, v1.address], opts), /ModuleNotAdmitted/);
  });

  it("C05: replacement and deactivation only switch the selected domain pointer", async () => {
    const { kernel, a, b, v1, v2 } = await fixture();
    const optsA = { account: adminA.account };
    const optsB = { account: adminB.account };
    await commit(a.write.admitModule([v1.address], optsA));
    await commit(a.write.bind([c1, v1.address], optsA));
    await commit(b.write.admitModule([v1.address], optsB));
    await commit(b.write.bind([c1, v1.address], optsB));
    const replacement = await viem.deployContract("ResolutionAuthority", [dA, adminA.account.address]);
    await commit(replacement.write.admitModule([v2.address], optsA));
    await commit(replacement.write.bind([c1, v2.address], optsA));
    const oldA = await snapshot(a, [v1.address, v2.address]);
    const other = await snapshot(b, [v1.address, v2.address]);
    const newA = await snapshot(replacement, [v1.address, v2.address]);
    const payload = encodeFunctionData({ abi: v1.abi, functionName: "compute", args: [40n] });
    await commit(kernel.write.registerDomain([dA, replacement.address]));
    assert.equal(decodeFunctionResult({ abi: v2.abi, functionName: "compute", data: await execute(kernel, dA, c1, payload) }), 42n);
    assert.deepEqual(await snapshot(a, [v1.address, v2.address]), oldA);
    assert.deepEqual(await snapshot(replacement, [v1.address, v2.address]), newA);
    await commit(kernel.write.deactivateDomain([dA]));
    assert.equal(await kernel.read.authorityOf([dA]), zeroAddress);
    await assert.rejects(() => execute(kernel, dA, c1, payload), /DomainNotRegistered|revert/i);
    await assert.rejects(() => kernel.write.deactivateDomain([dA]), /DomainNotRegistered/);
    await assert.rejects(() => kernel.write.deactivateDomain([zeroHash]), /InvalidDomain/);
    assert.equal(addr(await kernel.read.authorityOf([dB])), addr(b.address));
    assert.equal(decodeFunctionResult({ abi: v1.abi, functionName: "compute", data: await execute(kernel, dB, c1, payload) }), 41n);
    assert.deepEqual(await snapshot(b, [v1.address, v2.address]), other);
    assert.deepEqual(await snapshot(replacement, [v1.address, v2.address]), newA);
    // An inactive RA remains locally administered and can be reactivated.
    await commit(a.write.unbind([c1], optsA));
    await commit(a.write.revokeModule([v1.address], optsA));
    await commit(kernel.write.registerDomain([dA, replacement.address]));
    assert.equal(decodeFunctionResult({ abi: v2.abi, functionName: "compute", data: await execute(kernel, dA, c1, payload) }), 42n);
  });

  it("C06: delegatecall preserves caller/value and stable kernel identity across module replacement", async () => {
    const { kernel, a } = await fixture();
    const service = await viem.deployContract("ServiceCallerProbe");
    const first = await viem.deployContract("ExecutionContextProbe");
    const second = await viem.deployContract("ExecutionContextProbe");
    const opts = { account: adminA.account };
    const payload = encodeFunctionData({ abi: first.abi, functionName: "context", args: [service.address] });
    for (const module of [first, second]) {
      await commit(a.write.admitModule([module.address], opts));
      await commit(a.write.bind([c1, module.address], opts));
      const result = decodeFunctionResult({ abi: module.abi, functionName: "context", data: await execute(kernel, dA, c1, payload, 17n) });
      assert.ok(Array.isArray(result) && result.length === 4, "Expected four execution context values");
      const [executionAddress, caller, callValue, serviceCaller]: readonly unknown[] = result;
      assert.deepEqual([addr(executionAddress), addr(caller), callValue, addr(serviceCaller)],
        [addr(kernel.address), addr(user.account.address), 17n, addr(kernel.address)]);
    }
  });
});
