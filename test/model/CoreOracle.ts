// Independent, small executable oracle for D3-D5 of the G2 model.
// This does not read the contracts or use their implementation to predict results.
export const domains = ["D1", "D2"] as const;
export const authorities = ["A1", "A1B", "A2"] as const;
export const capabilities = ["C1", "C2"] as const;
export const modules = ["M1", "M2"] as const;
export const actors = ["global", "adminA", "adminB", "user", "attacker"] as const;
export type Domain = typeof domains[number];
export type Authority = typeof authorities[number];
export type Capability = typeof capabilities[number];
export type Module = typeof modules[number];
export type Actor = typeof actors[number];
export type Entry = readonly [Capability, Module];
export const declared: Record<Authority, Domain> = { A1: "D1", A1B: "D1", A2: "D2" };
export const admin: Record<Authority, Actor> = { A1: "adminA", A1B: "adminA", A2: "adminB" };
export type Op = { actor: Actor } & (
  | { kind: "activate"; d: Domain; a: Authority }
  | { kind: "deactivate"; d: Domain }
  | { kind: "admit" | "revoke"; a: Authority; m: Module }
  | { kind: "bind"; a: Authority; c: Capability; m: Module }
  | { kind: "unbind"; a: Authority; c: Capability }
  | { kind: "batch"; a: Authority; entries: readonly Entry[] }
  | { kind: "execute"; d: Domain; c: Capability }
);
export type State = {
  registry: Record<Domain, Authority | null>;
  admission: Record<Authority, Record<Module, boolean>>;
  binding: Record<Authority, Record<Capability, Module | null>>;
};
export const initial = (): State => ({
  registry: { D1: null, D2: null },
  admission: { A1: { M1: false, M2: false }, A1B: { M1: false, M2: false }, A2: { M1: false, M2: false } },
  binding: { A1: { C1: null, C2: null }, A1B: { C1: null, C2: null }, A2: { C1: null, C2: null } },
});
export type Outcome = { state: State; error?: string; target?: Module };
export function count(s: State, a: Authority, m: Module): bigint {
  return BigInt(capabilities.filter(c => s.binding[a][c] === m).length);
}
export function apply(s: State, o: Op): Outcome {
  const reject = (error: string): Outcome => ({ state: s, error });
  if (o.kind === "execute") {
    const a = s.registry[o.d];
    if (a === null) return reject("DomainNotRegistered");
    const target = s.binding[a][o.c];
    return target === null ? reject("CapabilityNotBound") : { state: s, target };
  }
  const expectedActor = "a" in o && o.kind !== "activate" ? admin[o.a] : "global";
  if (o.actor !== expectedActor) return reject("Unauthorized");
  const next = structuredClone(s);
  switch (o.kind) {
    case "activate":
      if (declared[o.a] !== o.d) return reject("AuthorityDomainMismatch");
      next.registry[o.d] = o.a;
      break;
    case "deactivate":
      if (s.registry[o.d] === null) return reject("DomainNotRegistered");
      next.registry[o.d] = null;
      break;
    case "admit":
      next.admission[o.a][o.m] = true;
      break;
    case "revoke":
      if (!s.admission[o.a][o.m]) return reject("ModuleNotAdmitted");
      if (count(s, o.a, o.m) !== 0n) return reject("ModuleInUse");
      next.admission[o.a][o.m] = false;
      break;
    case "bind":
      if (!s.admission[o.a][o.m]) return reject("ModuleNotAdmitted");
      next.binding[o.a][o.c] = o.m;
      break;
    case "unbind":
      if (s.binding[o.a][o.c] === null) return reject("CapabilityNotBound");
      next.binding[o.a][o.c] = null;
      break;
    case "batch": {
      if (o.entries.length === 0) return reject("LengthMismatch");
      const seen = new Set<Capability>();
      for (const [c, m] of o.entries) {
        // Match the documented per-entry rejection order (not a partial commit).
        if (seen.has(c)) return reject("DuplicateCapability");
        if (!s.admission[o.a][m]) return reject("ModuleNotAdmitted");
        seen.add(c);
        next.binding[o.a][c] = m;
      }
      break;
    }
  }
  return { state: next };
}

// Fixed xorshift32 PRNG; no dependency or environment-specific randomness.
export function generated(seed: number, length: number): Op[] {
  let x = seed >>> 0;
  if (x === 0) throw new Error("Seed must be nonzero");
  function pick<T>(values: readonly T[]): T {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return values[(x >>> 0) % values.length]!;
  }
  const kinds = ["activate", "deactivate", "admit", "revoke", "bind", "unbind", "batch", "execute"] as const;
  return Array.from({ length }, (): Op => {
    const kind = pick(kinds), a = pick(authorities), d = pick(domains);
    const c = pick(capabilities), m = pick(modules);
    const actor = pick([true, true, true, false]) ?
      (kind === "activate" || kind === "deactivate" ? "global" : kind === "execute" ? "user" : admin[a]) : pick(actors);
    switch (kind) {
      case "activate": return { kind, actor, d, a };
      case "deactivate": return { kind, actor, d };
      case "admit": case "revoke": return { kind, actor, a, m };
      case "bind": return { kind, actor, a, c, m };
      case "unbind": return { kind, actor, a, c };
      case "execute": return { kind, actor, d, c };
      case "batch": return { kind, actor, a, entries: Array.from({ length: pick([0, 1, 2]) },
        (): Entry => [pick(capabilities), pick(modules)]) };
    }
  });
}

// Directed prefix ensures non-vacuous coverage, regardless of random choices.
export const directed: readonly Op[] = [
  { kind: "activate", actor: "global", d: "D1", a: "A1" },
  { kind: "activate", actor: "global", d: "D2", a: "A2" },
  { kind: "activate", actor: "global", d: "D2", a: "A1B" },
  { kind: "activate", actor: "adminA", d: "D1", a: "A1B" },
  { kind: "execute", actor: "user", d: "D1", c: "C1" },
  { kind: "admit", actor: "adminA", a: "A1", m: "M1" },
  { kind: "admit", actor: "adminA", a: "A1", m: "M1" },
  { kind: "bind", actor: "adminB", a: "A2", c: "C1", m: "M1" },
  { kind: "bind", actor: "adminB", a: "A1", c: "C1", m: "M1" },
  { kind: "bind", actor: "adminA", a: "A1", c: "C1", m: "M1" },
  { kind: "batch", actor: "adminA", a: "A1", entries: [["C2", "M1"], ["C1", "M2"]] },
  { kind: "admit", actor: "adminA", a: "A1", m: "M2" },
  { kind: "batch", actor: "adminA", a: "A1", entries: [["C1", "M2"], ["C1", "M1"]] },
  { kind: "batch", actor: "adminA", a: "A1", entries: [["C1", "M2"], ["C2", "M2"]] },
  { kind: "revoke", actor: "adminA", a: "A1", m: "M2" },
  { kind: "revoke", actor: "adminA", a: "A1", m: "M1" },
  { kind: "unbind", actor: "adminA", a: "A1", c: "C2" },
  { kind: "execute", actor: "user", d: "D1", c: "C1" },
  { kind: "admit", actor: "adminB", a: "A2", m: "M2" },
  { kind: "bind", actor: "adminB", a: "A2", c: "C1", m: "M2" },
  { kind: "admit", actor: "adminA", a: "A1B", m: "M1" },
  { kind: "bind", actor: "adminA", a: "A1B", c: "C1", m: "M1" },
  { kind: "activate", actor: "global", d: "D1", a: "A1B" },
  { kind: "execute", actor: "user", d: "D1", c: "C1" },
  { kind: "execute", actor: "attacker", d: "D2", c: "C1" },
  { kind: "deactivate", actor: "global", d: "D1" },
  { kind: "execute", actor: "user", d: "D1", c: "C1" },
  { kind: "deactivate", actor: "global", d: "D1" },
  { kind: "unbind", actor: "adminA", a: "A1", c: "C1" },
  { kind: "revoke", actor: "adminA", a: "A1", m: "M2" },
  { kind: "activate", actor: "global", d: "D1", a: "A1" },
  { kind: "execute", actor: "user", d: "D1", c: "C1" },
];
