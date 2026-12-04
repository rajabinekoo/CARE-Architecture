import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { after, describe, it } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { network } from "hardhat";
import { decodeFunctionResult, decodeEventLog, zeroAddress, zeroHash, toFunctionSelector, type Abi, type Address, type Hash, type Hex } from "viem";
import { capability, domain, encodeCall, normalizeAddress as addr, requireHex } from "./helpers.js";

// A common operation trace, not three independently selected workloads.
// This is an engineering gate and gas pilot, not the final G9 experiment.
const profiles = ["domain-keyed", "hierarchical-shared", "care-v2"] as const;
type Profile = typeof profiles[number];
type Contract = { address: Address; abi: Abi };
type Invocation = { target: Contract; name: string; args: readonly unknown[] };
type Record = { profile: Profile; operation: string; gasUsed: string; txHash: Hash; phase: string };
const records: Record[] = [];
const completed = new Set<Profile>();
const rollbackCompleted = new Set<Profile>();

describe("G5: matched domain routing baselines", async () => {
  const { viem } = await network.create();
  const client = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();
  const [global, adminA, adminB, user, outsider] = wallets;
  type Actor = typeof global;
  const dA = domain("g5-A"), dB = domain("g5-B");
  const c1 = capability("g5-compute"), c2 = capability("g5-other"), c3 = capability("g5-context");
  const ds = [dA, dB] as const;
  const cs = [c1, c2, c3] as const;
  const invoke = (target: Contract, name: string, ...args: unknown[]): Invocation => ({ target, name, args });

  async function send(call: Invocation, actor: Actor, value = 0n) {
    const hash = await actor.sendTransaction({ account: actor.account, chain: actor.chain, to: call.target.address,
      data: encodeCall(call.target.abi, call.name, call.args), value });
    const receipt = await client.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success");
    return receipt;
  }
  async function read(call: Invocation, actor: Actor = user, value = 0n) {
    const response = await client.call({ account: actor.account.address, to: call.target.address,
      data: encodeCall(call.target.abi, call.name, call.args), value });
    return decodeFunctionResult({ abi: call.target.abi, functionName: call.name, data: requireHex(response.data) });
  }
  async function reject(call: Invocation, actor: Actor, error: string) {
    await assert.rejects(() => client.simulateContract({ address: call.target.address, abi: call.target.abi,
      functionName: call.name, args: call.args, account: actor.account.address }), new RegExp(error));
  }
  async function measure(profile: Profile, operation: string, phase: string, action: ReturnType<typeof send>) {
    const r = await action;
    records.push({ profile, operation, phase, gasUsed: r.gasUsed.toString(), txHash: r.transactionHash });
    return r;
  }
  // Match deployment receipt to its contract address, not just block number.
  async function deployed(profile: Profile, operation: string, phase: string, pending: Promise<Contract>) {
    const contract = await pending;
    const block = await client.getBlock({ includeTransactions: true });
    assert.equal(block.transactions.length, 1, "G5 requires sequential automining");
    const tx = block.transactions[0];
    const hash = typeof tx === "string" ? tx : tx.hash;
    const r = await client.waitForTransactionReceipt({ hash });
    assert.equal(r.status, "success");
    assert.equal(addr(r.contractAddress), addr(contract.address));
    records.push({ profile, operation, phase, gasUsed: r.gasUsed.toString(), txHash: hash });
    return contract;
  }

  async function fixture(profile: Profile, localA: Address = adminA.account.address, measured = false) {
    const g = global.account.address, b = adminB.account.address;
    const deployment = (name: string, p: Promise<Contract>) => measured ? deployed(profile, name, "routing-setup", p) : p;
    let entry: Contract, registry: Contract;
    let ras: Map<Hex, Contract> | undefined;
    if (profile === "care-v2") {
      entry = await deployment("deploy-entry", viem.deployContract("RuntimeKernel", [g]));
      registry = entry;
      ras = new Map([
        [dA, await deployment("deploy-authority-A", viem.deployContract("ResolutionAuthority", [dA, localA]))],
        [dB, await deployment("deploy-authority-B", viem.deployContract("ResolutionAuthority", [dB, b]))],
      ]);
    } else if (profile === "domain-keyed") {
      entry = await deployment("deploy-entry-and-registry", viem.deployContract("DomainKeyedRegistry", [g]));
      registry = entry;
    } else {
      registry = await deployment("deploy-shared-registry", viem.deployContract("SharedDomainRegistry", [g]));
      entry = await deployment("deploy-entry", viem.deployContract("HierarchicalRouter", [g, registry.address]));
    }
    function local(d: Hex, name: string, ...args: unknown[]) {
      if (ras) {
        const ra = ras.get(d);
        assert.ok(ra);
        return invoke(ra, name, ...args);
      }
      return invoke(registry, name, d, ...args);
    }
    function activate(d: Hex, administrator = d === dA ? localA : b) {
      const target = ras?.get(d)?.address ?? administrator;
      return invoke(registry, "registerDomain", d, target);
    }
    function deactivate(d: Hex) { return invoke(registry, "deactivateDomain", d); }
    async function active(d: Hex) {
      return ras ? addr(await read(invoke(registry, "authorityOf", d))) !== addr(zeroAddress)
        : await read(invoke(registry, "isActive", d));
    }
    async function snapshot(modules: Address[], selected: readonly Hex[] = ds) {
      const state = [];
      for (const d of selected) {
        state.push({ active: await active(d), bindings: await Promise.all(cs.map(c => read(local(d, "moduleOf", c)))),
          admissions: await Promise.all(modules.map(m => read(local(d, "isAdmitted", m)))),
          counts: await Promise.all(modules.map(m => read(local(d, "bindingCount", m)))) });
      }
      return state;
    }
    const execute = (d: Hex, c: Hex, data: Hex, observed = false) => invoke(entry, observed ? "executeObserved" : "execute", d, c, data);
    return { entry, registry, local, activate, deactivate, active, snapshot, execute };
  }

  for (const profile of profiles) {
    it(`${profile}: common authorization, routing, admission, update and execution semantics`, async () => {
      const f = await fixture(profile, adminA.account.address, true);
      const v1 = await deployed(profile, "deploy-v1", "workload-setup", viem.deployContract("ComputeModuleV1"));
      const v2 = await deployed(profile, "deploy-v2", "upgrade-preparation", viem.deployContract("ComputeModuleV2"));
      const m = [v1.address, v2.address];
      const data = encodeCall(v1.abi, "compute", [40n]);
      async function expectCompute(d: Hex, c: Hex, expected: bigint, observed = false) {
        assert.equal(decodeFunctionResult({ abi: v1.abi, functionName: "compute", data: requireHex(await read(f.execute(d, c, data, observed))) }), expected);
      }
      await reject(f.activate(dA), adminA, "Unauthorized");
      await measure(profile, "activate-A", "routing-setup", send(f.activate(dA), global));
      await measure(profile, "activate-B", "routing-setup", send(f.activate(dB), global));
      await reject(f.execute(dA, c1, data), user, "CapabilityNotBound");
      await reject(f.deactivate(dA), adminA, "Unauthorized");
      await reject(invoke(f.entry, "setObservationHub", v1.address), adminA, "Unauthorized");
      await measure(profile, "admit-v1-A", "routing-setup", send(f.local(dA, "admitModule", v1.address), adminA));
      assert.equal(await read(f.local(dB, "isAdmitted", v1.address)), false);
      await reject(f.local(dB, "bind", c1, v1.address), adminB, "ModuleNotAdmitted");
      await reject(f.local(dA, "admitModule", outsider.account.address), adminA, "InvalidModule");
      await reject(f.local(dA, "bind", zeroHash, v1.address), adminA, "InvalidCapability");
      await measure(profile, "bind-A-2", "routing-setup", send(f.local(dA, "bindBatch", [c1,c2], [v1.address,v1.address]), adminA));
      await measure(profile, "admit-v1-B", "routing-setup", send(f.local(dB, "admitModule", v1.address), adminB));
      await measure(profile, "bind-B-1", "routing-setup", send(f.local(dB, "bind", c1,v1.address), adminB));
      assert.equal(await read(f.local(dA, "bindingCount", v1.address)), 2n);
      assert.equal(await read(f.local(dB, "bindingCount", v1.address)), 1n);
      await expectCompute(dA,c1,41n); await expectCompute(dB,c1,41n);
      await measure(profile, "execute-v1", "execution", send(f.execute(dA,c1,data), user));
      const before = await f.snapshot(m);
      for (const actor of [global, adminB, user, outsider]) {
        for (const op of [f.local(dA,"admitModule",v2.address), f.local(dA,"revokeModule",v1.address),
          f.local(dA,"bind",c1,v1.address), f.local(dA,"unbind",c1), f.local(dA,"bindBatch",[c1],[v1.address])]) {
          await reject(op, actor, "Unauthorized");
        }
      }
      await reject(f.local(dB,"bind",c1,v1.address),adminA,"Unauthorized");
      await reject(f.local(dA,"revokeModule",v1.address),adminA,"ModuleInUse");
      await reject(f.local(dA,"bindBatch",[c1,c2],[v1.address,v2.address]),adminA,"ModuleNotAdmitted");
      await reject(f.local(dA,"bindBatch",[c1,c1],[v1.address,v1.address]),adminA,"DuplicateCapability");
      await reject(f.local(dA,"bindBatch",[],[]),adminA,"LengthMismatch");
      assert.deepEqual(await f.snapshot(m),before);
      await measure(profile,"admit-v2-A","upgrade-preparation",send(f.local(dA,"admitModule",v2.address),adminA));
      const beforeB = await f.snapshot(m,[dB]);
      await measure(profile,"replace-A-1","upgrade",send(f.local(dA,"bind",c1,v2.address),adminA));
      await expectCompute(dA,c1,42n); await expectCompute(dA,c2,41n); await expectCompute(dB,c1,41n);
      await measure(profile,"execute-v2","execution",send(f.execute(dA,c1,data),user));
      assert.equal(await read(f.local(dA,"bindingCount",v1.address)),1n);
      assert.equal(await read(f.local(dA,"bindingCount",v2.address)),1n);
      assert.deepEqual(await f.snapshot(m,[dB]),beforeB);
      // Reset before the two-binding replacement; keep its cost separate.
      await measure(profile,"restore-A-1","reset",send(f.local(dA,"bind",c1,v1.address),adminA));
      await measure(profile,"replace-A-2","upgrade",send(f.local(dA,"bindBatch",[c1,c2],[v2.address,v2.address]),adminA));
      const stable = await f.snapshot(m);
      const noOp = await measure(profile,"idempotent-bind","maintenance",send(f.local(dA,"bind",c1,v2.address),adminA));
      assert.equal(noOp.logs.length,0);
      assert.deepEqual(await f.snapshot(m),stable);
      await measure(profile,"revoke-old-A","maintenance",send(f.local(dA,"revokeModule",v1.address),adminA));
      assert.equal(await read(f.local(dA,"isAdmitted",v1.address)),false);
      assert.equal(await read(f.local(dB,"isAdmitted",v1.address)),true);
      await measure(profile,"deactivate-A","maintenance",send(f.deactivate(dA),global));
      await reject(f.execute(dA,c1,data),user,"DomainNotRegistered");
      await expectCompute(dB,c1,41n);
      await measure(profile,"unbind-inactive-A","maintenance",send(f.local(dA,"unbind",c2),adminA));
      assert.equal(await read(f.local(dA,"bindingCount",v2.address)),1n);
      await measure(profile,"reactivate-A","maintenance",send(f.activate(dA),global));
      await expectCompute(dA,c1,42n);
      await reject(f.execute(dA,c2,data),user,"CapabilityNotBound");
      assert.deepEqual(await f.snapshot(m,[dB]),beforeB);
      // Stable execution address, caller and value across profiles.
      const probe = await viem.deployContract("ExecutionContextProbe");
      const service = await viem.deployContract("ServiceCallerProbe");
      await send(f.local(dA,"admitModule",probe.address),adminA);
      await send(f.local(dA,"bind",c3,probe.address),adminA);
      const inner = requireHex(await read(f.execute(dA,c3,encodeCall(probe.abi,"context",[service.address])),user,17n));
      const ctx = decodeFunctionResult({abi:probe.abi,functionName:"context",data:inner});
      assert.ok(Array.isArray(ctx) && ctx.length === 4);
      const [self,caller,value,serviceCaller]: readonly unknown[] = ctx;
      assert.deepEqual([addr(self),addr(caller),value,addr(serviceCaller)],[addr(f.entry.address),addr(user.account.address),17n,addr(f.entry.address)]);
      // Equal optional observation policy using the exact same OH contract.
      const hub = await viem.deployContract("ObservationHub",[global.account.address]);
      await send(invoke(hub,"setEmitter",f.entry.address,true),global);
      await send(invoke(f.entry,"setObservationHub",hub.address),global);
      await expectCompute(dA,c1,42n,true);
      const observed = await measure(profile,"execute-observed","observation",send(f.execute(dA,c1,data,true),user));
      const observation = observed.logs.find(l => addr(l.address) === addr(hub.address));
      assert.ok(observation);
      assert.equal(decodeEventLog({abi:hub.abi,data:observation.data,topics:observation.topics}).eventName,"ArchitecturalObservation");
      await send(invoke(hub,"setForceFailure",true),global);
      await expectCompute(dA,c1,42n,true);
      const handled = await measure(profile,"execute-observation-failure","observation",send(f.execute(dA,c1,data,true),user));
      assert.ok(handled.logs.some(l => {
        if (addr(l.address) !== addr(f.entry.address)) return false;
        return decodeEventLog({abi:f.entry.abi,data:l.data,topics:l.topics}).eventName === "ObservationFailure";
      }));
      // A nested invocation must resolve the currently active binding, with
      // the same external service identity on all three dispatchers.
      const nested = await viem.deployContract("ReentrantExecutionModule");
      await send(f.local(dB,"admitModule",nested.address),adminB);
      await send(f.local(dB,"bind",c2,nested.address),adminB);
      const nestedData = encodeCall(nested.abi,"reenter",[dA,c1,data]);
      async function expectNested(expected: bigint) {
        const outer = requireHex(await read(f.execute(dB,c2,nestedData)));
        const result = requireHex(decodeFunctionResult({abi:nested.abi,functionName:"reenter",data:outer}));
        assert.equal(decodeFunctionResult({abi:v1.abi,functionName:"compute",data:result}),expected);
        await send(f.execute(dB,c2,nestedData),user);
      }
      await expectNested(42n);
      await send(f.local(dA,"admitModule",v1.address),adminA);
      await send(f.local(dA,"bind",c1,v1.address),adminA);
      await expectNested(41n);
      completed.add(profile);
    });

    it(`${profile}: mined failed batch leaves bindings, counts and logs unchanged`, async () => {
      const h = await viem.deployContract("G4CallHarness");
      const f = await fixture(profile,h.address);
      const v1 = await viem.deployContract("ComputeModuleV1");
      const v2 = await viem.deployContract("ComputeModuleV2");
      const missing = await viem.deployContract("ComputeModuleV1");
      const attempt = async (call: Invocation, ok: boolean) => {
        const r = await send(invoke(h,"attempt",call.target.address,encodeCall(call.target.abi,call.name,call.args)),user);
        assert.equal(await read(invoke(h,"lastSucceeded")),ok);
        return r;
      };
      await send(f.activate(dA),global);
      for (const target of [v1,v2]) await attempt(f.local(dA,"admitModule",target.address),true);
      await attempt(f.local(dA,"bindBatch",[c1,c2],[v1.address,v1.address]),true);
      const before = await f.snapshot([v1.address,v2.address,missing.address]);
      const r = await attempt(f.local(dA,"bindBatch",[c1,c2],[v2.address,missing.address]),false);
      assert.equal(requireHex(await read(invoke(h,"lastResult"))).slice(0,10),toFunctionSelector("ModuleNotAdmitted(address)"));
      assert.equal(r.logs.length,0);
      assert.deepEqual(await f.snapshot([v1.address,v2.address,missing.address]),before);
      rollbackCompleted.add(profile);
    });
  }

  after(async () => {
    if (completed.size !== profiles.length || rollbackCompleted.size !== profiles.length) return;
    const root = "results/revision-v2/baselines";
    await mkdir(root,{recursive:true});
    const dir = await mkdtemp(`${root}/pilot-`);
    const paths = ["hardhat.config.ts", "pnpm-lock.yaml", "package.json",
      "test/MatchedBaselines.test.ts", "test/helpers.ts", "contracts/care/RuntimeKernel.sol",
      "contracts/care/ResolutionAuthority.sol", "contracts/care/modules/ComputeModuleV1.sol",
      "contracts/care/modules/ComputeModuleV2.sol", "contracts/care/ObservationHub.sol",
      "contracts/baselines/BaselineGovernance.sol", "contracts/baselines/BaselineExecution.sol",
      "contracts/baselines/DomainRoutingTable.sol", "contracts/baselines/DomainKeyedRegistry.sol",
      "contracts/baselines/SharedDomainRegistry.sol", "contracts/baselines/HierarchicalRouter.sol"];
    const sha256 = Object.fromEntries(await Promise.all(paths.map(async p => [p,createHash("sha256").update(await readFile(p)).digest("hex")])));
    function git(...args: string[]) {
      try { return execFileSync("git",args,{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim(); }
      catch { return null; }
    }
    const summary = profiles.map(profile => {
      const rows = records.filter(r=>r.profile===profile);
      const gas = (operation: string) => rows.find(r=>r.operation===operation)?.gasUsed;
      const setup = rows.filter(r=>r.phase==="routing-setup"||r.phase==="workload-setup").reduce((n,r)=>n+BigInt(r.gasUsed),0n);
      return {profile, initialSetupGas:setup.toString(), executeV1:gas("execute-v1"), executeV2:gas("execute-v2"),
        deployV2:gas("deploy-v2"), admitV2:gas("admit-v2-A"), replaceOne:gas("replace-A-1"), replaceTwo:gas("replace-A-2"),
        executeObserved:gas("execute-observed"), executeObservationFailure:gas("execute-observation-failure")};
    });
    await writeFile(`${dir}/gas.json`,JSON.stringify({status:"engineering-pilot-not-final",compiler:"0.8.28",optimizerRuns:200,evmVersion:"cancun",
      node:process.version, gitHead:git("rev-parse","HEAD"), gitStatus:git("status","--porcelain"), sha256, summary, records},null,2)+"\n");
    console.log(`[G5] ${JSON.stringify(summary)}`);
    console.log(`[G5] common-trace pilot: ${records.length} receipts, ${dir}/gas.json`);
  });
});
