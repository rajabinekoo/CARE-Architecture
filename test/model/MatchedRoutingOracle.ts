// G5.1: architecture-independent behavioral contract for already provisioned
// domains. No contract imports, addresses, RPC calls or knowledge of RA layout.
export const domains = ["D1", "D2"] as const;
export const capabilities = ["C1", "C2", "C3"] as const;
export const modules = ["M1", "M2"] as const;
export const actors = ["global", "adminA", "adminB", "user", "outsider"] as const;
export type Domain = typeof domains[number];
export type Capability = typeof capabilities[number];
export type Module = typeof modules[number];
export type Actor = typeof actors[number];
export const admins: Record<Domain, Actor> = { D1: "adminA", D2: "adminB" };
export type Entry = readonly [Capability, Module];
export type Operation = { d: Domain; actor: Actor } & (
  | { kind: "activate" | "deactivate" }
  | { kind: "admit" | "revoke"; m: Module }
  | { kind: "bind"; c: Capability; m: Module }
  | { kind: "unbind" | "execute"; c: Capability }
  | { kind: "batch"; entries: readonly Entry[] }
);
export type Table = { active: boolean; administrator: Actor;
  admitted: Record<Module, boolean>; bindings: Record<Capability, Module | null> };
export type State = Record<Domain, Table>;
const table = (administrator: Actor): Table => ({ active: true, administrator,
  admitted: { M1: false, M2: false }, bindings: { C1: null, C2: null, C3: null } });
export const initial = (): State => ({ D1: table("adminA"), D2: table("adminB") });
export const count = (t: Table, m: Module): number => Object.values(t.bindings).filter(v => v === m).length;
export type Outcome = { state: State; error?: string; target?: Module };
export function apply(state: State, op: Operation): Outcome {
  const before = state[op.d];
  const reject = (error: string): Outcome => ({ state, error });
  if (op.kind === "execute") {
    if (!before.active) return reject("DomainNotRegistered");
    const target = before.bindings[op.c];
    return target === null ? reject("CapabilityNotBound") : { state, target };
  }
  const required = op.kind === "activate" || op.kind === "deactivate" ? "global" : before.administrator;
  if (op.actor !== required) return reject("Unauthorized");
  const next = structuredClone(state), t = next[op.d];
  switch (op.kind) {
    case "activate": t.active = true; break;
    case "deactivate":
      if (!before.active) return reject("DomainNotRegistered");
      t.active = false; break;
    case "admit": t.admitted[op.m] = true; break;
    case "revoke":
      if (!before.admitted[op.m]) return reject("ModuleNotAdmitted");
      if (count(before, op.m) > 0) return reject("ModuleInUse");
      t.admitted[op.m] = false; break;
    case "bind":
      if (!before.admitted[op.m]) return reject("ModuleNotAdmitted");
      t.bindings[op.c] = op.m; break;
    case "unbind":
      if (before.bindings[op.c] === null) return reject("CapabilityNotBound");
      t.bindings[op.c] = null; break;
    case "batch": {
      if (op.entries.length === 0) return reject("LengthMismatch");
      const seen = new Set<Capability>();
      for (const [c, m] of op.entries) {
        if (seen.has(c)) return reject("DuplicateCapability");
        if (!before.admitted[m]) return reject("ModuleNotAdmitted");
        seen.add(c);
        t.bindings[c] = m;
      }
      break;
    }
  }
  return { state: next };
}

// Directed non-vacuity witnesses; the same sequence is run against every
// profile and every single-fault mutant. Seeds add coverage, not guarantees.
export const directed: readonly Operation[] = [
  {kind:"execute",d:"D1",c:"C1",actor:"user"},
  {kind:"bind",d:"D1",c:"C1",m:"M1",actor:"adminA"},
  {kind:"admit",d:"D1",m:"M1",actor:"adminB"},
  {kind:"admit",d:"D1",m:"M1",actor:"global"},
  {kind:"admit",d:"D1",m:"M1",actor:"adminA"},
  {kind:"admit",d:"D1",m:"M1",actor:"adminA"},
  {kind:"bind",d:"D2",c:"C1",m:"M1",actor:"adminB"},
  {kind:"bind",d:"D1",c:"C1",m:"M1",actor:"adminB"},
  {kind:"bind",d:"D1",c:"C1",m:"M1",actor:"adminA"},
  {kind:"bind",d:"D1",c:"C1",m:"M1",actor:"adminA"},
  {kind:"execute",d:"D1",c:"C1",actor:"user"},
  {kind:"revoke",d:"D1",m:"M1",actor:"adminA"},
  {kind:"batch",d:"D1",entries:[["C2","M1"],["C3","M2"]],actor:"adminA"},
  {kind:"batch",d:"D1",entries:[],actor:"adminA"},
  {kind:"batch",d:"D1",entries:[["C1","M1"],["C1","M1"]],actor:"adminA"},
  {kind:"admit",d:"D1",m:"M2",actor:"adminA"},
  {kind:"batch",d:"D1",entries:[["C1","M2"],["C2","M1"],["C3","M2"]],actor:"adminA"},
  {kind:"admit",d:"D2",m:"M1",actor:"adminB"},
  {kind:"bind",d:"D2",c:"C1",m:"M1",actor:"adminB"},
  {kind:"execute",d:"D1",c:"C1",actor:"outsider"},
  {kind:"execute",d:"D2",c:"C1",actor:"user"},
  {kind:"deactivate",d:"D1",actor:"adminA"},
  {kind:"deactivate",d:"D1",actor:"global"},
  {kind:"deactivate",d:"D1",actor:"global"},
  {kind:"execute",d:"D1",c:"C1",actor:"user"},
  {kind:"execute",d:"D2",c:"C1",actor:"user"},
  {kind:"unbind",d:"D1",c:"C1",actor:"adminA"},
  {kind:"unbind",d:"D1",c:"C1",actor:"adminA"},
  {kind:"revoke",d:"D1",m:"M2",actor:"adminA"},
  {kind:"unbind",d:"D1",c:"C3",actor:"adminA"},
  {kind:"revoke",d:"D1",m:"M2",actor:"adminA"},
  {kind:"revoke",d:"D1",m:"M2",actor:"adminA"},
  {kind:"activate",d:"D1",actor:"adminB"},
  {kind:"activate",d:"D1",actor:"global"},
  {kind:"execute",d:"D1",c:"C1",actor:"user"},
  {kind:"execute",d:"D1",c:"C2",actor:"user"},
];
export const seeds = [0x43415245, 20261204, 0x9e3779b9, 0xc0ffee] as const;
export const operationsPerSeed = 256;
export function generated(seed: number, length: number): Operation[] {
  let x = seed >>> 0;
  if (!x) throw new Error("Nonzero seed required");
  const pick = <T>(a: readonly T[]): T => {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return a[(x >>> 0) % a.length]!;
  };
  const kinds = ["activate","deactivate","admit","revoke","bind","unbind","batch","execute"] as const;
  return Array.from({length}, (): Operation => {
    const kind = pick(kinds), d = pick(domains), c = pick(capabilities), m = pick(modules);
    const actor = pick([true,true,true,false])
      ? kind === "activate" || kind === "deactivate" ? "global" : kind === "execute" ? "user" : admins[d]
      : pick(actors);
    switch (kind) {
      case "activate": case "deactivate": return {kind,d,actor};
      case "admit": case "revoke": return {kind,d,actor,m};
      case "unbind": case "execute": return {kind,d,actor,c};
      case "bind": return {kind,d,actor,c,m};
      case "batch": return {kind,d,actor,entries:Array.from({length:pick([0,1,2,3])},():Entry=>[pick(capabilities),pick(modules)])};
    }
  });
}
