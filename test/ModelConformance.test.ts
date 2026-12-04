import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { decodeFunctionResult, encodeFunctionData, zeroAddress, toFunctionSelector, type Hash } from "viem";
import { capability, domain, normalizeAddress as addr, requireHex } from "./helpers.js";
import { authorities, capabilities, count, directed, domains, generated, initial, apply, modules,
  type Op, type State } from "./model/CoreOracle.js";

describe("CARE v2: model-to-implementation conformance (G4)", async () => {
  const { viem } = await network.create();
  const client = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();
  const accounts = { global: wallets[0].account, adminA: wallets[1].account,
    adminB: wallets[2].account, user: wallets[3].account, attacker: wallets[4].account };
  const ds = { D1: domain("g4-D1"), D2: domain("g4-D2") };
  const cs = { C1: capability("g4-C1"), C2: capability("g4-C2") };

  async function commit(p: Promise<Hash>) {
    const receipt = await client.waitForTransactionReceipt({ hash: await p });
    assert.equal(receipt.status, "success");
  }
  async function fixture() {
    const kernel = await viem.deployContract("RuntimeKernel", [accounts.global.address]);
    const ras = {
      A1: await viem.deployContract("ResolutionAuthority", [ds.D1, accounts.adminA.address]),
      A1B: await viem.deployContract("ResolutionAuthority", [ds.D1, accounts.adminA.address]),
      A2: await viem.deployContract("ResolutionAuthority", [ds.D2, accounts.adminB.address]),
    };
    const ms = { M1: await viem.deployContract("ComputeModuleV1"), M2: await viem.deployContract("ComputeModuleV2") };
    const payload = encodeFunctionData({ abi: ms.M1.abi, functionName: "compute", args: [40n] });
    return { kernel, ras, ms, payload };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;

  async function compare(f: Fixture, s: State) {
    const { kernel, ras, ms } = f;
    for (const d of domains) {
      const a = s.registry[d];
      assert.equal(addr(await kernel.read.authorityOf([ds[d]])), addr(a === null ? zeroAddress : ras[a].address), `registry ${d}`);
    }
    for (const a of authorities) {
      for (const m of modules) {
        assert.equal(await ras[a].read.isAdmitted([ms[m].address]), s.admission[a][m], `admission ${a}/${m}`);
        assert.equal(await ras[a].read.bindingCount([ms[m].address]), count(s, a, m), `count ${a}/${m}`);
      }
      for (const c of capabilities) {
        const m = s.binding[a][c];
        assert.equal(addr(await ras[a].read.moduleOf([cs[c]])), addr(m === null ? zeroAddress : ms[m].address), `binding ${a}/${c}`);
        if (m !== null) assert.equal(addr(await ras[a].read.resolve([cs[c]])), addr(ms[m].address), `resolve ${a}/${c}`);
        else await assert.rejects(() => ras[a].read.resolve([cs[c]]), /CapabilityNotBound/);
      }
    }
  }

  function write(f: Fixture, o: Op): Promise<Hash> {
    const opts = { account: accounts[o.actor] };
    const { kernel, ras, ms, payload } = f;
    switch (o.kind) {
      case "activate": return kernel.write.registerDomain([ds[o.d], ras[o.a].address], opts);
      case "deactivate": return kernel.write.deactivateDomain([ds[o.d]], opts);
      case "admit": return ras[o.a].write.admitModule([ms[o.m].address], opts);
      case "revoke": return ras[o.a].write.revokeModule([ms[o.m].address], opts);
      case "bind": return ras[o.a].write.bind([cs[o.c], ms[o.m].address], opts);
      case "unbind": return ras[o.a].write.unbind([cs[o.c]], opts);
      case "batch": return ras[o.a].write.bindBatch([o.entries.map(([c]) => cs[c]), o.entries.map(([,m]) => ms[m].address)], opts);
      case "execute": return kernel.write.execute([ds[o.d], cs[o.c], payload], opts);
    }
  }

  async function run(f: Fixture, ops: readonly Op[], label: string, start = initial()) {
    let state = start;
    const outcomes: Record<string, number> = {};
    await compare(f, state);
    for (const [i, o] of ops.entries()) {
      try {
        const expected = apply(state, o);
        if (expected.error !== undefined) {
          // Viem may reject during gas estimation; verify the exact reason and
          // unchanged state, not a claim that every denial was mined.
          await assert.rejects(() => write(f, o), new RegExp(expected.error));
        } else {
          if (o.kind === "execute") {
            assert.ok(expected.target);
            const response = await client.call({ account: accounts[o.actor].address, to: f.kernel.address,
              data: encodeFunctionData({ abi: f.kernel.abi, functionName: "execute", args: [ds[o.d], cs[o.c], f.payload] }) });
            const inner = requireHex(decodeFunctionResult({ abi: f.kernel.abi, functionName: "execute", data: requireHex(response.data) }));
            const result = decodeFunctionResult({ abi: f.ms.M1.abi, functionName: "compute", data: inner });
            assert.equal(result, expected.target === "M1" ? 41n : 42n);
          }
          await commit(write(f, o));
        }
        state = expected.state;
        await compare(f, state);
        const key = `${o.kind}:${expected.error ?? "accepted"}`;
        outcomes[key] = (outcomes[key] ?? 0) + 1;
      } catch (error) {
        // The entire prefix can be copied into a regression test; no claim of automatic shrinking.
        throw new Error(`${label}: step ${i + 1}; trace=${JSON.stringify(ops.slice(0, i + 1))}`, { cause: error });
      }
    }
    console.log(`[G4] ${label} operations=${ops.length} outcomes=${JSON.stringify(outcomes)}`);
    return state;
  }

  it("C09: directed model trace covers acceptance, rejection, replacement and inactive authorities", async () => {
    await run(await fixture(), directed, "directed");
  });
  for (const seed of [0x43415245, 20261204, 0x9e3779b9]) {
    it(`C09: seeded stateful trace ${seed}`, async () => {
      await run(await fixture(), generated(seed, 100), `seed=${seed}`);
    });
  }
  it("C09: independent local changes commute in both actual transaction orders", async () => {
    const setup: Op[] = [
      { kind: "activate", actor: "global", d: "D1", a: "A1" },
      { kind: "activate", actor: "global", d: "D2", a: "A2" },
      { kind: "admit", actor: "adminA", a: "A1", m: "M1" },
      { kind: "admit", actor: "adminB", a: "A2", m: "M2" },
    ];
    const a: Op = { kind: "bind", actor: "adminA", a: "A1", c: "C1", m: "M1" };
    const b: Op = { kind: "bind", actor: "adminB", a: "A2", c: "C1", m: "M2" };
    const left = await run(await fixture(), [...setup, a, b], "A-then-B");
    const right = await run(await fixture(), [...setup, b, a], "B-then-A");
    assert.deepEqual(left, right);
  });

  it("C10: nested calls resolve the current inner binding after reconfiguration", async () => {
    const f = await fixture();
    const nested = await viem.deployContract("ReentrantExecutionModule");
    const outer = f.ras.A1, inner = f.ras.A2;
    const a = { account: accounts.adminA }, b = { account: accounts.adminB };
    const g = { account: accounts.global }, u = { account: accounts.user };
    await commit(outer.write.admitModule([nested.address], a));
    await commit(outer.write.bind([cs.C1, nested.address], a));
    await commit(f.kernel.write.registerDomain([ds.D1, outer.address], g));
    await commit(f.kernel.write.registerDomain([ds.D2, inner.address], g));
    for (const m of modules) await commit(inner.write.admitModule([f.ms[m].address], b));
    const payload = encodeFunctionData({ abi: nested.abi, functionName: "reenter", args: [ds.D2, cs.C1, f.payload] });
    const outerCall = () => client.call({ account: accounts.user.address, to: f.kernel.address,
      data: encodeFunctionData({ abi: f.kernel.abi, functionName: "execute", args: [ds.D1, cs.C1, payload] }) });
    const sendOuter = () => f.kernel.write.execute([ds.D1, cs.C1, payload], u);
    async function check(value: bigint) {
      const response = await outerCall();
      const outerResult = requireHex(decodeFunctionResult({ abi: f.kernel.abi, functionName: "execute", data: requireHex(response.data) }));
      const innerResult = requireHex(decodeFunctionResult({ abi: nested.abi, functionName: "reenter", data: outerResult }));
      assert.equal(decodeFunctionResult({ abi: f.ms.M1.abi, functionName: "compute", data: innerResult }), value);
      await commit(sendOuter());
      assert.equal(addr(await outer.read.moduleOf([cs.C1])), addr(nested.address));
      assert.equal(await outer.read.bindingCount([nested.address]), 1n);
    }
    await commit(inner.write.bind([cs.C1, f.ms.M1.address], b));
    await check(41n);
    await commit(inner.write.bind([cs.C1, f.ms.M2.address], b));
    await check(42n);
    await commit(f.kernel.write.deactivateDomain([ds.D2], g));
    await assert.rejects(sendOuter, /DomainNotRegistered/);
    assert.equal(addr(await outer.read.moduleOf([cs.C1])), addr(nested.address));
    assert.equal(addr(await inner.read.moduleOf([cs.C1])), addr(f.ms.M2.address));
    assert.equal(addr(await f.kernel.read.authorityOf([ds.D2])), zeroAddress);
    await commit(f.kernel.write.registerDomain([ds.D2, inner.address], g));
    await check(42n);
    await commit(inner.write.unbind([cs.C1], b));
    await assert.rejects(sendOuter, /CapabilityNotBound/);
    assert.equal(addr(await inner.read.moduleOf([cs.C1])), zeroAddress);
    assert.equal(addr(await outer.read.moduleOf([cs.C1])), addr(nested.address));
  });

  it("C09: a mined failed batch rolls back prior entries and events", async () => {
    const h = await viem.deployContract("G4CallHarness");
    const ra = await viem.deployContract("ResolutionAuthority", [ds.D1, h.address]);
    const first = await viem.deployContract("ComputeModuleV1");
    const second = await viem.deployContract("ComputeModuleV2");
    const missing = await viem.deployContract("ComputeModuleV1");
    async function attempt(payload: `0x${string}`, success: boolean) {
      const hash = await h.write.attempt([ra.address, payload], { gas: 2_000_000n });
      const receipt = await client.waitForTransactionReceipt({ hash });
      assert.equal(receipt.status, "success");
      assert.equal(await h.read.lastSucceeded(), success);
      return receipt;
    }
    for (const m of [first, second]) {
      await attempt(encodeFunctionData({ abi: ra.abi, functionName: "admitModule", args: [m.address] }), true);
    }
    await attempt(encodeFunctionData({ abi: ra.abi, functionName: "bind", args: [cs.C1, first.address] }), true);
    const receipt = await attempt(encodeFunctionData({ abi: ra.abi, functionName: "bindBatch",
      args: [[cs.C1, cs.C2], [second.address, missing.address]] }), false);
    assert.equal(requireHex(await h.read.lastResult()).slice(0, 10), toFunctionSelector("ModuleNotAdmitted(address)"));
    assert.equal(receipt.logs.filter(log => addr(log.address) === addr(ra.address)).length, 0);
    assert.equal(addr(await ra.read.moduleOf([cs.C1])), addr(first.address));
    assert.equal(addr(await ra.read.moduleOf([cs.C2])), zeroAddress);
    assert.equal(await ra.read.bindingCount([first.address]), 1n);
    assert.equal(await ra.read.bindingCount([second.address]), 0n);
    assert.equal(await ra.read.isAdmitted([missing.address]), false);
  });

  it("C10: mined nested execution preserves RK caller identity and rolls back external state on failure", async () => {
    const f = await fixture();
    const h = await viem.deployContract("G4CallHarness");
    const counter = await viem.deployContract("G4SharedCounter", [f.kernel.address]);
    const outerModule = await viem.deployContract("G4StatefulNestedModule");
    const context = await viem.deployContract("ExecutionContextProbe");
    const service = await viem.deployContract("ServiceCallerProbe");
    const a = { account: accounts.adminA }, b = { account: accounts.adminB };
    const g = { account: accounts.global };
    await commit(f.ras.A1.write.admitModule([outerModule.address], a));
    await commit(f.ras.A1.write.bind([cs.C1, outerModule.address], a));
    await commit(f.ras.A2.write.admitModule([context.address], b));
    await commit(f.ras.A2.write.bind([cs.C1, context.address], b));
    await commit(f.kernel.write.registerDomain([ds.D1, f.ras.A1.address], g));
    await commit(f.kernel.write.registerDomain([ds.D2, f.ras.A2.address], g));
    const inner = encodeFunctionData({ abi: context.abi, functionName: "context", args: [service.address] });
    const outer = encodeFunctionData({ abi: outerModule.abi, functionName: "run", args: [counter.address, ds.D2, cs.C1, inner] });
    const call = encodeFunctionData({ abi: f.kernel.abi, functionName: "execute", args: [ds.D1, cs.C1, outer] });
    async function attempt(success: boolean, value: bigint) {
      await commit(h.write.attempt([f.kernel.address, call], { gas: 2_000_000n }));
      assert.equal(await h.read.lastSucceeded(), success);
      assert.equal(await counter.read.value(), value);
      assert.equal(addr(await f.ras.A1.read.moduleOf([cs.C1])), addr(outerModule.address));
    }
    await attempt(true, 2n);
    const outerResult = requireHex(decodeFunctionResult({ abi: f.kernel.abi, functionName: "execute", data: requireHex(await h.read.lastResult()) }));
    const innerResult = requireHex(decodeFunctionResult({ abi: outerModule.abi, functionName: "run", data: outerResult }));
    const result = decodeFunctionResult({ abi: context.abi, functionName: "context", data: innerResult });
    assert.ok(Array.isArray(result) && result.length === 4);
    const [executionAddress, caller, value, serviceCaller]: readonly unknown[] = result;
    assert.deepEqual([addr(executionAddress), addr(caller), value, addr(serviceCaller)],
      [addr(f.kernel.address), addr(f.kernel.address), 0n, addr(f.kernel.address)]);
    await commit(f.kernel.write.deactivateDomain([ds.D2], g));
    await attempt(false, 2n);
    assert.equal(requireHex(await h.read.lastResult()).slice(0, 10), toFunctionSelector("DomainNotRegistered(bytes32)"));
    await commit(f.kernel.write.registerDomain([ds.D2, f.ras.A2.address], g));
    await attempt(true, 4n);
  });
});
