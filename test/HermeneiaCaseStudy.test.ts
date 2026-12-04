import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { network } from "hardhat";
import { changeCosts, delta, writeEvidence, type Snapshot } from "./architectureEvidence.js";
import { writeSecurityEvidence } from "./securityEvidence.js";
import { phaseRecorder, receiptRow, writeG9, type G9Row } from "./lifecycleEvidence.js";
import { decodeFunctionResult, decodeAbiParameters, encodeAbiParameters, keccak256,
  stringToHex, padHex, toFunctionSelector, type Abi, type Address, type Hash, type Hex } from "viem";
import { capability, domain, encodeCall, normalizeAddress as addr, requireHex } from "./helpers.js";

// Ported regression scenarios from Hermeneia's Marketplace.BusinessScenarios.ts
// and CollectionFactory.Collection.ts at 5ccc86316bbb5cb053eb30378890692c1795398d.
// This is an application engineering gate, not the final G7/G9 experiment.
const profiles = ["domain-keyed", "hierarchical-shared", "care-v2"] as const;
type Profile = typeof profiles[number];
type Contract = { address: Address; abi: Abi };
type Invocation = { target: Contract; name: string; args: readonly unknown[] };
const cases = ["H01-collection-and-mint", "H02-settlement-and-upgrade", "H03-payment-rollback", "H04-observation"] as const;
const architectureRows: Record<string, unknown>[] = [];
const rollbackRows: Record<string, unknown>[] = [];
const completed: { profile: Profile; scenario: string; facts: Record<string, unknown> }[] = [];
const receipts: { profile: Profile; operation: string; gasUsed: string; txHash: Hash }[] = [];
const digest = (s: string) => keccak256(stringToHex(s));
const mintTypes = { CollectionMintAuthorization: [
  { name: "nonce", type: "uint256" }, { name: "expiration", type: "uint256" },
  { name: "owner", type: "address" }, { name: "collection", type: "address" },
  { name: "tokenId", type: "uint256" }, { name: "quantity", type: "uint256" },
] } as const;
const voucherTypes = { MarketplaceVoucher: [
  { name: "nonce", type: "uint256" }, { name: "expiration", type: "uint256" },
  { name: "seller", type: "address" }, { name: "buyer", type: "address" },
  { name: "redeemer", type: "address" }, { name: "collection", type: "address" },
  { name: "tokenId", type: "uint256" }, { name: "quantity", type: "uint256" },
  { name: "inventorySource", type: "uint8" }, { name: "totalPrice", type: "uint256" },
  { name: "currency", type: "address" },
] } as const;

function address(value: unknown): Address {
  const normalized = addr(value);
  assert.ok(normalized.startsWith("0x"));
  return `0x${normalized.slice(2)}`;
}

describe("G6a: Hermeneia-derived six-role application regressions", async () => {
  const { viem } = await network.create();
  const client = await viem.getPublicClient();
  const [global, factoryAdmin, mintAdmin, marketAdmin, signer, seller, buyer, fee, outsider, ohAdmin] = await viem.getWalletClients();
  type Actor = typeof global;
  type Receipt = Awaited<ReturnType<typeof client.waitForTransactionReceipt>>;
  const ds = { factory: domain("hermeneia.factory"), mint: domain("hermeneia.issuance"), market: domain("hermeneia.marketplace") };
  const cs = { register: capability("hermeneia.register"), create: capability("hermeneia.create"),
    predict: capability("hermeneia.predict"), mint: capability("hermeneia.owner-mint"), redeem: capability("hermeneia.redeem") };
  const invoke = (target: Contract, name: string, ...args: unknown[]): Invocation => ({ target, name, args });
  async function deploymentReceipt(contract: Contract) {
    const block = await client.getBlock({ includeTransactions: true });
    assert.equal(block.transactions.length, 1, "requires sequential automining");
    const tx = block.transactions[0];
    const receipt = await client.waitForTransactionReceipt({ hash: typeof tx === "string" ? tx : tx.hash });
    assert.equal(addr(receipt.contractAddress), addr(contract.address));
    return receipt;
  }
  async function send(call: Invocation, actor: Actor): Promise<Receipt> {
    const hash = await actor.sendTransaction({ account: actor.account, chain: actor.chain, to: call.target.address,
      data: encodeCall(call.target.abi, call.name, call.args) });
    const receipt = await client.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success");
    return receipt;
  }
  async function read(call: Invocation, actor: Actor = seller) {
    const result = await client.call({ account: actor.account.address, to: call.target.address,
      data: encodeCall(call.target.abi, call.name, call.args) });
    return decodeFunctionResult({ abi: call.target.abi, functionName: call.name, data: requireHex(result.data) });
  }
  // Decode nested custom errors using the real implementation ABI, not just the entry ABI.
  async function reject(call: Invocation, actor: Actor, pattern: RegExp, extra: Abi = []) {
    await assert.rejects(() => client.simulateContract({ address: call.target.address,
      abi: [...call.target.abi, ...extra], functionName: call.name, args: call.args, account: actor.account.address }), pattern);
  }
  function record(profile: Profile, operation: string, r: Receipt) {
    receipts.push({ profile, operation, gasUsed: r.gasUsed.toString(), txHash: r.transactionHash });
  }
  function observed(r: Receipt, hub: Contract, eventName: string, emitter: Address, expected?: Hex) {
    const logs = r.logs.filter(log => addr(log.address) === addr(hub.address) &&
      log.topics[0] === digest("ObservationRecorded(bytes32,address,bytes)") &&
      log.topics[1] === digest(eventName) && log.topics[2]?.toLowerCase() === padHex(emitter, { size: 32 }).toLowerCase());
    assert.equal(logs.length, 1, `${eventName} must be recorded once by physical OH`);
    if (expected !== undefined) assert.equal(decodeAbiParameters([{ type: "bytes" }], logs[0].data)[0], expected);
  }
  function noHubLogs(r: Receipt, hub: Contract) { assert.ok(r.logs.every(log => addr(log.address) !== addr(hub.address))); }
  function failureEvent(r: Receipt, emitter: Contract) {
    assert.ok(r.logs.some(log => addr(log.address) === addr(emitter.address) && log.topics[0] === digest("BusinessObservationFailure(bytes32,address)")));
  }
  async function fixture(profile: Profile) {
    const admin = global.account.address, policy = [signer.account.address, fee.account.address, 250n] as const;
    let entry: Contract, registry: Contract;
    const ras = new Map<Hex, Contract>();
    if (profile === "care-v2") {
      entry = await viem.deployContract("HermeneiaKernel", [admin, ...policy]); registry = entry;
      for (const [d, a] of [[ds.factory, factoryAdmin], [ds.mint, mintAdmin], [ds.market, marketAdmin]] as const) {
        ras.set(d, await viem.deployContract("ResolutionAuthority", [d, a.account.address]));
      }
    } else if (profile === "domain-keyed") {
      entry = await viem.deployContract("HermeneiaFlat", [admin, ...policy]); registry = entry;
    } else {
      registry = await viem.deployContract("SharedDomainRegistry", [admin]);
      entry = await viem.deployContract("HermeneiaHierarchical", [admin, registry.address, ...policy]);
    }
    const state = await viem.deployContract("HermeneiaState", [entry.address]);
    const hub = await viem.deployContract("HermeneiaObservationHub", [state.address, ohAdmin.account.address]);
    const factory = await viem.deployContract("HermeneiaFactory", [state.address]);
    const minting = await viem.deployContract("HermeneiaMinting", [state.address]);
    const market = await viem.deployContract("HermeneiaMarketplace", [state.address]);
    const collectionImpl = await viem.deployContract("HermeneiaCollection");
    const currency = await viem.deployContract("HermeneiaTestCurrency");
    const local = (d: Hex, name: string, ...args: unknown[]) => {
      const ra = ras.get(d);
      return ra ? invoke(ra, name, ...args) : invoke(registry, name, d, ...args);
    };
    for (const [d, a, module, caps] of [
      [ds.factory, factoryAdmin, factory, [cs.register, cs.create, cs.predict]],
      [ds.mint, mintAdmin, minting, [cs.mint]], [ds.market, marketAdmin, market, [cs.redeem]],
    ] as const) {
      await send(invoke(registry, "registerDomain", d, ras.get(d)?.address ?? a.account.address), global);
      await send(local(d, "admitModule", module.address), a);
      await send(local(d, "bindBatch", caps, caps.map(() => module.address)), a);
    }
    await send(invoke(entry, "setObservationHub", hub.address), global);
    const route = (d: Hex, c: Hex, module: Contract, name: string, ...args: unknown[]) =>
      invoke(entry, "execute", d, c, encodeCall(module.abi, name, args));
    const register = route(ds.factory, cs.register, factory, "registerImplementation", collectionImpl.address);
    await reject(register, factoryAdmin, /Forbidden/, factory.abi); // global app policy distinct from RA admin
    const r = await send(register, global);
    observed(r, hub, "ImplementationRegistered", entry.address,
      encodeAbiParameters([{ type: "uint256" }, { type: "address" }], [1n, collectionImpl.address]));
    assert.equal(await read(invoke(state, "latestImplementationVersion")), 1n);
    assert.equal(addr(await read(invoke(state, "implementationOf", 1n))), addr(collectionImpl.address));
    async function create(owner: Address = seller.account.address, salt: Hex = digest("G6-collection")) {
      const p = await read(route(ds.factory, cs.predict, factory, "predictCollectionAddress", 1n, seller.account.address, owner, salt));
      const predicted = address(decodeFunctionResult({ abi: factory.abi, functionName: "predictCollectionAddress", data: requireHex(p) }));
      const tx = await send(route(ds.factory, cs.create, factory, "createCollection", 1n, owner, "https://example.invalid/meta", salt), seller);
      const collection = await viem.getContractAt("HermeneiaCollection", predicted);
      const code = await client.getCode({ address: predicted });
      assert.ok(code && code !== "0x");
      assert.equal(addr(await read(invoke(collection, "owner"))), addr(owner));
      assert.equal(addr(await read(invoke(collection, "getRuntimeKernel"))), addr(entry.address));
      assert.equal(await read(invoke(state, "collectionVersion", predicted)), 1n);
      observed(tx, hub, "CollectionCreated", entry.address);
      return collection;
    }
    const chainId = await client.getChainId();
    const signingDomain = (name: string) => ({ name, version: "1", chainId, verifyingContract: entry.address } as const);
    const expiry = async () => (await client.getBlock()).timestamp + 3600n;
    async function signedMint(collection: Contract, nonce: bigint, overrides: Partial<{ owner: Address; tokenId: bigint; quantity: bigint; expiration: bigint }> = {}, authority = signer) {
      const message = { nonce, expiration: await expiry(), owner: seller.account.address, collection: collection.address,
        tokenId: 1n, quantity: 5n, ...overrides };
      const signature = await authority.signTypedData({ account: authority.account,
        domain: signingDomain("Hermeneia-Protocol-Collection-Minting"), types: mintTypes,
        primaryType: "CollectionMintAuthorization", message });
      return { message, signature, call: route(ds.mint, cs.mint, minting, "mintToOwner", message, signature) };
    }
    type Voucher = { nonce: bigint; expiration: bigint; seller: Address; buyer: Address; redeemer: Address;
      collection: Address; tokenId: bigint; quantity: bigint; inventorySource: number; totalPrice: bigint; currency: Address };
    async function signedSale(collection: Contract, nonce: bigint, overrides: Partial<Voucher> = {}, authority = signer, target: Contract = market) {
      const message: Voucher = { nonce, expiration: await expiry(), seller: seller.account.address, buyer: buyer.account.address,
        redeemer: buyer.account.address, collection: collection.address, tokenId: 1n, quantity: 2n,
        inventorySource: 1, totalPrice: 1000n, currency: currency.address, ...overrides };
      const signature = await authority.signTypedData({ account: authority.account,
        domain: signingDomain("Hermeneia-Protocol-Marketplace"), types: voucherTypes,
        primaryType: "MarketplaceVoucher", message });
      return { message, signature, call: route(ds.market, cs.redeem, target, "redeem", message, signature) };
    }
    const balance = (collection: Contract, who: Actor, id = 1n) => read(invoke(collection, "balanceOf", who.account.address, id));
    const money = (who: Actor) => read(invoke(currency, "balanceOf", who.account.address));
    const voucherUsed = (collection: Contract, nonce: bigint) => read(invoke(state, "isVoucherBurned", collection.address, nonce));
    const mintUsed = (collection: Contract, nonce: bigint) => read(invoke(state, "isMintAuthorizationUsed", collection.address, nonce));
    const fund = async () => {
      await send(invoke(currency, "mint", buyer.account.address, 10000n), global);
      await send(invoke(currency, "approve", entry.address, 10000n), buyer);
    };
    return { entry, registry, state, hub, factory, minting, market, collectionImpl, currency, ras, local, route, create, signedMint,
      signedSale, balance, money, voucherUsed, mintUsed, fund };
  }

  for (const profile of profiles) {
    it(`${profile}: H01 deterministic clone, independent SS and signed owner mint`, async () => {
      const f = await fixture(profile); const c = await f.create();
      const roleAddresses = [f.entry.address, f.state.address, f.hub.address, c.address, f.factory.address, f.minting.address, f.market.address, ...Array.from(f.ras.values(), ra => ra.address)];
      assert.equal(new Set(roleAddresses.map(addr)).size, roleAddresses.length);
      await reject(invoke(c, "mint", seller.account.address, 1n, 1n), seller, /InvalidRuntimeKernel/);
      await reject(invoke(f.state, "burnVoucher", c.address, 7n), global, /UnauthorizedWriter/);
      await reject(invoke(f.state, "useMintAuthorization", c.address, 7n), mintAdmin, /UnauthorizedWriter/);
      await reject(invoke(f.state, "registerImplementation", f.collectionImpl.address), factoryAdmin, /UnauthorizedWriter/);
      await reject(invoke(f.entry, "setPolicy", outsider.account.address, fee.account.address, 0n), marketAdmin, /UnauthorizedPolicy/);
      await reject(f.route(ds.factory, cs.create, f.factory, "createCollection", 99n, seller.account.address, "x", digest("unknown")), seller, /UnknownVersion/, f.factory.abi);
      const authorization = await f.signedMint(c, 7n);
      await reject(authorization.call, buyer, /owner mismatch/, f.minting.abi);
      const wrong = await f.signedMint(c, 7n, {}, outsider);
      await reject(wrong.call, seller, /signature is invalid/, f.minting.abi);
      const expired = await f.signedMint(c, 7n, { expiration: 0n });
      await reject(expired.call, seller, /expired/, f.minting.abi);
      const r = await send(authorization.call, seller); record(profile, "owner-mint", r);
      observed(r, f.hub, "CollectionOwnerMinted", f.entry.address, encodeAbiParameters(
        [{ type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
        [c.address, seller.account.address, 1n, 5n, 7n]));
      observed(r, f.hub, "TransferSingle", c.address);
      assert.equal(await f.balance(c, seller), 5n);
      assert.equal(await f.mintUsed(c, 7n), true);
      assert.equal(await f.voucherUsed(c, 7n), false); // independent replay namespaces
      await reject(authorization.call, seller, /already used/, f.minting.abi);
      const freeze = await send(invoke(c, "freezeMetadata", "ipfs://frozen"), seller);
      observed(freeze, f.hub, "SetURI", c.address);
      const next = await f.signedMint(c, 8n);
      await reject(next.call, seller, /metadata is frozen/, f.minting.abi);
      assert.equal(await f.mintUsed(c, 8n), false);
      await send(invoke(c, "unfreezeMetadata"), seller);
      await send(next.call, seller);
      const burn = await send(invoke(c, "burn", seller.account.address, 1n, 1n), seller);
      observed(burn, f.hub, "TransferSingle", c.address);
      assert.equal(await f.balance(c, seller), 9n);
      completed.push({ profile, scenario: cases[0], facts: { registeredVersion: 1, balance: "9", mintNoncesConsumed: [7, 8], voucher7Consumed: false } });
    });

    it(`${profile}: H02 paid lazy/real settlement, fees and compatible EM replacement`, async () => {
      const f = await fixture(profile); const c = await f.create();
      await send((await f.signedMint(c, 1n)).call, seller);
      const first = await f.signedSale(c, 1n);
      await reject(first.call, buyer, /currency balance/, f.market.abi);
      await send(invoke(f.currency, "mint", buyer.account.address, 10000n), global);
      await reject(first.call, buyer, /currency allowance/, f.market.abi);
      assert.equal(await f.voucherUsed(c, 1n), false);
      await send(invoke(f.currency, "approve", f.entry.address, 10000n), buyer);
      const tampered = f.route(ds.market, cs.redeem, f.market, "redeem", { ...first.message, totalPrice: 999n }, first.signature);
      await reject(tampered, buyer, /signature is invalid/, f.market.abi);
      await reject(first.call, outsider, /redeemed by redeemer/, f.market.abi);
      const lazy = await send(first.call, buyer); record(profile, "lazy-settlement-v1", lazy);
      observed(lazy, f.hub, "VoucherRedeemed", f.entry.address, encodeAbiParameters(
        [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "address" },
         { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "uint8" }, { type: "address" }],
        [c.address, 1n, 1n, seller.account.address, buyer.account.address, 2n, 1000n, f.currency.address, 1, buyer.account.address]));
      assert.ok(lazy.logs.some(log => addr(log.address) === addr(c.address) && log.topics[0] === digest("TransferSingle(address,address,address,uint256,uint256)")));
      observed(lazy, f.hub, "TransferSingle", c.address);
      assert.equal(await f.balance(c, buyer), 2n); assert.equal(await f.balance(c, seller), 5n);
      assert.equal(await f.money(buyer), 9000n); assert.equal(await f.money(seller), 975n); assert.equal(await f.money(fee), 25n);
      await reject(first.call, buyer, /already used/, f.market.abi);
      const real = await f.signedSale(c, 2n, { inventorySource: 0, quantity: 1n, totalPrice: 999n, redeemer: seller.account.address });
      await reject(real.call, seller, /asset allowance/, f.market.abi);
      await send(invoke(c, "setApprovalForAll", f.entry.address, true), seller);
      await send(invoke(c, "freezeMetadata", "ipfs://settlement-frozen"), seller);
      // A signed voucher issued BEFORE upgrade must remain usable with stable entry address.
      const v2 = await viem.deployContract("HermeneiaMarketplaceV2", [f.state.address]);
      const v2Deployment=await deploymentReceipt(v2);
      const snapshot = async () => [await f.balance(c, seller), await f.balance(c, buyer), await f.money(buyer), await f.money(seller), await f.money(fee),
        await read(invoke(c, "isApprovedForAll", seller.account.address, f.entry.address)),
        await read(invoke(f.currency, "allowance", buyer.account.address, f.entry.address)),
        await f.mintUsed(c, 1n), await f.voucherUsed(c, 1n), await f.voucherUsed(c, 2n),
        await read(f.local(ds.factory, "moduleOf", cs.create)), await read(f.local(ds.mint, "moduleOf", cs.mint))];
      const before = await snapshot();
      const config = async (): Promise<Snapshot> => ({ binding:addr(await read(f.local(ds.market,"moduleOf",cs.redeem))),
        oldCount:String(await read(f.local(ds.market,"bindingCount",f.market.address))), newCount:String(await read(f.local(ds.market,"bindingCount",v2.address))),
        oldAdmission:await read(f.local(ds.market,"isAdmitted",f.market.address))===true, newAdmission:await read(f.local(ds.market,"isAdmitted",v2.address))===true,
        factoryRegister:addr(await read(f.local(ds.factory,"moduleOf",cs.register))), factoryCreate:addr(await read(f.local(ds.factory,"moduleOf",cs.create))),
        factoryPredict:addr(await read(f.local(ds.factory,"moduleOf",cs.predict))), mint:addr(await read(f.local(ds.mint,"moduleOf",cs.mint))),
        hub:addr(await read(invoke(f.entry,"observationHub"))), serviceLink:addr(await read(invoke(c,"getRuntimeKernel")))});
      const configBefore=await config();
      await reject(f.local(ds.market, "admitModule", v2.address), mintAdmin, /Unauthorized/);
      const admission=await send(f.local(ds.market,"admitModule",v2.address),marketAdmin); record(profile,"market-admission-v2",admission);
      const binding=await send(f.local(ds.market,"bind",cs.redeem,v2.address),marketAdmin); record(profile,"market-binding-v2",binding);
      const configDelta=delta(configBefore,await config(),{binding:addr(v2.address),oldCount:"0",newCount:"1",newAdmission:true});
      assert.deepEqual(await snapshot(), before);
      architectureRows.push({profile,scenario:"S04-marketplace-em",delta:configDelta,cost:changeCosts([v2Deployment,admission,binding]),preservedPostconditions:before.length,preexistingPermissionChanges:0});
      const marker = await read(f.route(ds.market, cs.redeem, v2, "implementationVersion"));
      assert.equal(decodeFunctionResult({ abi: v2.abi, functionName: "implementationVersion", data: requireHex(marker) }), 2n);
      await reject(first.call, buyer, /already used/, f.market.abi);
      const tx = await send(real.call, seller); record(profile, "real-settlement-v2", tx);
      observed(tx, f.hub, "VoucherRedeemed", f.entry.address);
      assert.equal(await f.balance(c, seller), 4n); assert.equal(await f.balance(c, buyer), 3n);
      assert.equal(await f.money(buyer), 8001n); assert.equal(await f.money(seller), 1950n); assert.equal(await f.money(fee), 49n);
      assert.equal(await f.voucherUsed(c, 2n), true);
      const free = await f.signedSale(c, 3n, { totalPrice: 0n, quantity: 1n });
      await reject(free.call, buyer, /metadata is frozen/, f.market.abi);
      assert.equal(await f.voucherUsed(c, 3n), false);
      await send(invoke(c, "unfreezeMetadata"), seller);
      await send(free.call, buyer);
      assert.equal(await f.balance(c, buyer), 4n); assert.equal(await f.money(buyer), 8001n);
      assert.equal(await f.mintUsed(c, 1n), true);
      assert.equal(await f.voucherUsed(c, 3n), true);
      completed.push({ profile, scenario: cases[1], facts: { sellerAssets: "4", buyerAssets: "4", buyerCurrency: "8001", sellerCurrency: "1950", feeCurrency: "49", preUpgradeSignatureAccepted: true, replayPreserved: true, approvalPreserved: true } });
    });

    it(`${profile}: H03 mined payment failure rolls back asset, nonce and OH events`, async () => {
      const f = await fixture(profile); await f.fund();
      const harness = await viem.deployContract("G4CallHarness");
      const c = await f.create(harness.address);
      const sale = await f.signedSale(c, 21n, { seller: harness.address, redeemer: harness.address });
      const payload = encodeCall(f.entry.abi, sale.call.name, sale.call.args);
      await send(invoke(f.currency, "setFailTransfers", true), global);
      const before = await f.money(buyer);
      const allowanceBefore = await read(invoke(f.currency, "allowance", buyer.account.address, f.entry.address));
      const hash = await harness.write.attempt([f.entry.address, payload], { account: outsider.account, gas: 3_000_000n });
      const failed = await client.waitForTransactionReceipt({ hash });
      assert.equal(failed.status, "success"); // harness persists the reverted inner call
      assert.equal(await harness.read.lastSucceeded(), false);
      assert.equal(requireHex(await harness.read.lastResult()).slice(0, 10), toFunctionSelector("ForcedPaymentFailure()"));
      assert.equal(await f.voucherUsed(c, 21n), false); assert.equal(await f.balance(c, buyer), 0n);
      assert.equal(await f.money(buyer), before); assert.equal(await f.money(fee), 0n);
      assert.equal(await read(invoke(f.currency, "balanceOf", harness.address)), 0n);
      assert.equal(await read(invoke(f.currency, "allowance", buyer.account.address, f.entry.address)), allowanceBefore);
      assert.ok(failed.logs.every(log => ![f.hub.address, c.address, f.state.address, f.currency.address].map(addr).includes(addr(log.address))));
      await send(invoke(f.currency, "setFailTransfers", false), global);
      const recovered = await send(invoke(harness, "attempt", f.entry.address, payload), outsider);
      assert.equal(await harness.read.lastSucceeded(), true);
      observed(recovered, f.hub, "VoucherRedeemed", f.entry.address);
      assert.equal(await f.voucherUsed(c, 21n), true); assert.equal(await f.balance(c, buyer), 2n);
      assert.equal(await f.money(buyer), 9000n); assert.equal(await f.money(fee), 25n);
      assert.equal(await read(invoke(f.currency, "balanceOf", harness.address)), 975n);
      completed.push({ profile, scenario: cases[2], facts: { failedInnerCallMined: true, nonceRolledBack: true, assetRolledBack: true, logsRolledBack: true, sameVoucherRetried: true } });
    });

    it(`${profile}: H04 independent OH authorization, destination change and failure policy`, async () => {
      const f = await fixture(profile); const c = await f.create();
      await reject(invoke(f.hub, "recordEvent", digest("TransferSingle"), "0x"), outsider, /UnauthorizedEmitter/);
      await reject(invoke(f.hub, "setForceFailure", true), global, /UnauthorizedEmitter/);
      const next = await viem.deployContract("HermeneiaObservationHub", [f.state.address, ohAdmin.account.address]);
      const deployment=await deploymentReceipt(next);
      const config=async():Promise<Snapshot>=>({hub:addr(await read(invoke(f.entry,"observationHub"))),collectionLink:addr(await read(invoke(c,"getRuntimeKernel"))),
        market:addr(await read(f.local(ds.market,"moduleOf",cs.redeem))),mint:addr(await read(f.local(ds.mint,"moduleOf",cs.mint))),
        factory:addr(await read(f.local(ds.factory,"moduleOf",cs.create))),collectionVersion:String(await read(invoke(f.state,"collectionVersion",c.address)))});
      const before=await config();
      await reject(invoke(f.entry, "setObservationHub", next.address), marketAdmin, /Unauthorized/);
      const switched=await send(invoke(f.entry,"setObservationHub",next.address),global);record(profile,"replace-observation-destination",switched);
      architectureRows.push({profile,scenario:"S08-hermeneia-oh",delta:delta(before,await config(),{hub:addr(next.address)}),cost:changeCosts([deployment,switched]),preexistingPermissionChanges:0});
      const mint = await send((await f.signedMint(c, 31n)).call, seller);
      observed(mint, next, "CollectionOwnerMinted", f.entry.address); observed(mint, next, "TransferSingle", c.address); noHubLogs(mint, f.hub);
      const approval = await send(invoke(c, "setApprovalForAll", f.entry.address, true), seller);
      observed(approval, next, "ApprovalForAll", c.address); noHubLogs(approval, f.hub);
      const genericMint = await f.signedMint(c, 33n, { quantity: 1n });
      const genericReceipt = await send(invoke(f.entry, "executeObserved", ...genericMint.call.args), seller);
      observed(genericReceipt, next, "CollectionOwnerMinted", f.entry.address);
      assert.ok(genericReceipt.logs.some(log => addr(log.address) === addr(next.address) &&
        log.topics[0] === digest("ArchitecturalObservation(bytes32,bytes32,address,bytes32,address)")));
      await send(invoke(next, "setForceFailure", true), ohAdmin);
      const failedObs = await send((await f.signedMint(c, 32n)).call, seller);
      failureEvent(failedObs, f.entry); failureEvent(failedObs, c); noHubLogs(failedObs, next);
      assert.equal(await f.balance(c, seller), 11n); assert.equal(await f.mintUsed(c, 32n), true);
      const direct = await send(invoke(c, "safeTransferFrom", seller.account.address, buyer.account.address, 1n, 2n, "0x"), seller);
      failureEvent(direct, c); noHubLogs(direct, next);
      assert.equal(await f.balance(c, buyer), 2n);
      await send(invoke(next, "setForceFailure", false), ohAdmin);
      const burn = await send(invoke(c, "burn", buyer.account.address, 1n, 1n), buyer);
      observed(burn, next, "TransferSingle", c.address);
      assert.equal(await f.balance(c, buyer), 1n);
      assert.equal(addr(await read(invoke(c, "getRuntimeKernel"))), addr(f.entry.address));
      completed.push({ profile, scenario: cases[3], facts: { unauthorizedRejected: true, newDestinationFromBothPaths: true, oldDestinationUnused: true, businessSurvivesOrdinaryOHFailure: true, relinkRequired: false } });
    });
    it(`${profile}: G8 S11 compatible marketplace rollback preserves committed settlement and replay state`, async () => {
      const f=await fixture(profile),collection=await f.create();
      await send((await f.signedMint(collection,1n)).call,seller);await f.fund();
      const first=await f.signedSale(collection,70n),next=await f.signedSale(collection,71n);
      const v2=await viem.deployContract("HermeneiaMarketplaceV2",[f.state.address]);const deploy=await deploymentReceipt(v2);
      await reject(f.local(ds.market,"bind",cs.redeem,v2.address),marketAdmin,/ModuleNotAdmitted/);
      assert.equal(addr(await read(f.local(ds.market,"moduleOf",cs.redeem))),addr(f.market.address));
      const admit=await send(f.local(ds.market,"admitModule",v2.address),marketAdmin);
      const upgrade=await send(f.local(ds.market,"bind",cs.redeem,v2.address),marketAdmin);
      const snapshot=async()=>({buyerNFT:await f.balance(collection,buyer),sellerNFT:await f.balance(collection,seller),buyerMoney:await f.money(buyer),sellerMoney:await f.money(seller),feeMoney:await f.money(fee),
        allowance:await read(invoke(f.currency,"allowance",buyer.account.address,f.entry.address)),approved:await read(invoke(collection,"isApprovedForAll",seller.account.address,f.entry.address)),
        link:addr(await read(invoke(collection,"getRuntimeKernel"))),mintUsed:await f.mintUsed(collection,1n),nonce70:await f.voucherUsed(collection,70n),nonce71:await f.voucherUsed(collection,71n),
        otherBinding:addr(await read(f.local(ds.mint,"moduleOf",cs.mint))),hub:addr(await read(invoke(f.entry,"observationHub")))});
      const version=async()=>decodeFunctionResult({abi:v2.abi,functionName:"implementationVersion",data:requireHex(await read(f.route(ds.market,cs.redeem,v2,"implementationVersion")))});
      assert.equal(await version(),2n);
      const before=await snapshot(),tx=await send(first.call,buyer),committed=await snapshot();
      observed(tx,f.hub,"VoucherRedeemed",f.entry.address);assert.equal(committed.buyerNFT,2n);assert.equal(committed.buyerMoney,9000n);assert.equal(committed.nonce70,true);assert.notDeepEqual(committed,before);
      await reject(f.local(ds.market,"bind",cs.redeem,f.market.address),mintAdmin,/Unauthorized/);
      const restore=await send(f.local(ds.market,"bind",cs.redeem,f.market.address),marketAdmin);
      const restored=await snapshot();assert.deepEqual(restored,committed);assert.equal(await version(),1n);assert.equal(addr(await read(f.local(ds.market,"moduleOf",cs.redeem))),addr(f.market.address));
      await reject(first.call,buyer,/already used/,f.market.abi);
      const second=await send(next.call,buyer);observed(second,f.hub,"VoucherRedeemed",f.entry.address);
      const final=await snapshot();assert.equal(final.buyerNFT,4n);assert.equal(final.buyerMoney,8000n);assert.equal(final.nonce71,true);assert.equal(final.mintUsed,true);assert.equal(final.link,committed.link);
      rollbackRows.push({profile,scenario:"S11-hermeneia",before,committed,afterRollback:restored,final,upgrade:changeCosts([deploy,admit,upgrade]),restore:changeCosts([restore]),businessTransactions:changeCosts([tx,second]),replayRejected:true});
    });
  }

  // G9 is opt-in: ordinary regression counts and historical reports remain intact.
  const g9Rows: G9Row[] = [];
  if (process.env.CARE_G9 === "1") {
    for (let repeat=0;repeat<3;repeat++) for(const profile of [...profiles.slice(repeat),...profiles.slice(0,repeat)]) it(`${profile}: G9 application lifecycle rep${repeat}`,async()=>{
      const p=phaseRecorder(()=>client.getBlockNumber({cacheTime:0}),async n=>{
        const block=await client.getBlock({blockNumber:n,includeTransactions:true});
        assert.equal(block.transactions.length,1,"sequential automining required");
        const tx=block.transactions[0];assert.ok(typeof tx!=="string");
        return [receiptRow(await client.waitForTransactionReceipt({hash:tx.hash}),tx.input,n,block.timestamp)];
      });
      const {f,c}=await p.phase("setup",async()=>{const f=await fixture(profile),c=await f.create();await send((await f.signedMint(c,1n)).call,seller);await f.fund();return {f,c};});
      async function sale(label:string,nonce:bigint,expected:bigint){
        const v=await f.signedSale(c,nonce);
        const tx=await p.phase(label,()=>send(v.call,buyer));observed(tx,f.hub,"VoucherRedeemed",f.entry.address);
        assert.equal(await f.balance(c,buyer),expected*2n);assert.equal(await f.money(buyer),10000n-expected*1000n);
        assert.equal(await f.money(seller),expected*975n);assert.equal(await f.money(fee),expected*25n);assert.equal(await f.voucherUsed(c,nonce),true);
      }
      await sale("execute-v1",70n,1n);
      const v2=await p.phase("deploy-v2",()=>viem.deployContract("HermeneiaMarketplaceV2",[f.state.address]));
      await p.phase("admit-v2",()=>send(f.local(ds.market,"admitModule",v2.address),marketAdmin));
      await p.phase("replace",()=>send(f.local(ds.market,"bind",cs.redeem,v2.address),marketAdmin));
      assert.equal(addr(await read(f.local(ds.market,"moduleOf",cs.redeem))),addr(v2.address));
      await sale("execute-v2",71n,2n);
      await p.phase("rollback",()=>send(f.local(ds.market,"bind",cs.redeem,f.market.address),marketAdmin));
      assert.equal(await f.voucherUsed(c,71n),true);assert.equal(await f.balance(c,buyer),4n);
      assert.equal(addr(await read(f.local(ds.market,"moduleOf",cs.redeem))),addr(f.market.address));
      await p.phase("revoke-v2",()=>send(f.local(ds.market,"revokeModule",v2.address),marketAdmin));
      await sale("execute-restored",72n,3n);
      g9Rows.push({family:"hermeneia",profile,cell:"lazy-settlement",repeat,phases:p.phases,facts:{checksPassed:true,finalBuyerNFT:"6",finalBuyerMoney:"7000",policy:"250 bps; independent SS/OH"}});
    });
    after(async()=>{assert.equal(g9Rows.length,9);await writeG9("hermeneia",g9Rows);});
  }

  after(async () => {
    if(rollbackRows.length===profiles.length)await writeSecurityEvidence("hermeneia-rollback",rollbackRows);
    if (completed.length !== profiles.length * cases.length) return;
    for (const scenario of cases) {
      const rows = completed.filter(row => row.scenario === scenario);
      assert.equal(rows.length, 3); assert.equal(new Set(rows.map(row => row.profile)).size, 3);
      assert.deepEqual(rows[1].facts, rows[0].facts); assert.deepEqual(rows[2].facts, rows[0].facts);
    }
    async function files(dir: string): Promise<string[]> {
      const children = await readdir(dir, { withFileTypes: true });
      return (await Promise.all(children.map(child => child.isDirectory() ? files(`${dir}/${child.name}`) : [`${dir}/${child.name}`]))).flat();
    }
    const paths = [...await files("contracts/case-studies/hermeneia"), ...await files("contracts/care"), ...await files("contracts/baselines"),
      "contracts/test/G4Probes.sol", "test/HermeneiaCaseStudy.test.ts", "test/helpers.ts", "hardhat.config.ts", "package.json", "pnpm-lock.yaml"].sort();
    const sha256 = Object.fromEntries(await Promise.all(paths.map(async path => [path, createHash("sha256").update(await readFile(path)).digest("hex")])));
    const root = "results/revision-v2/case-studies";
    await mkdir(root, { recursive: true }); const out = await mkdtemp(`${root}/hermeneia-`);
    const git = (args: string[]) => { try { return execFileSync("git", args, { encoding: "utf8" }).trim(); } catch { return null; } };
    await writeFile(`${out}/regression.json`, JSON.stringify({ status: "application-regression-not-final-benchmark", upstreamCommit: "5ccc86316bbb5cb053eb30378890692c1795398d",
      gitCommit: git(["rev-parse", "HEAD"]), gitStatus: git(["status", "--porcelain"]), node: process.version,
      completed, receipts, sha256 }, null, 2) + "\n");
    assert.equal(architectureRows.length,6);
    await writeEvidence("hermeneia-evolution",architectureRows);
    console.log(`[G6a] ${completed.length} matched application scenario checks; evidence: ${out}/regression.json`);
  });
});
