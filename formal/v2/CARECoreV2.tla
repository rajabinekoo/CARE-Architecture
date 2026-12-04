--------------------------- MODULE CARECoreV2 ---------------------------
EXTENDS Naturals, FiniteSets, Sequences, TLC

(* G4: configuration transition model. RAs and module bytecode are already
   deployed and trusted to implement their interfaces. EVM behavior is not
   modeled by this module. The legacy CARE.tla remains unchanged. *)
CONSTANTS Capabilities, Modules
Domains == {"D1", "D2"}
Authorities == {"A1", "A1B", "A2"}
Actors == {"global", "adminA", "adminB", "user", "attacker"}
Global == "global"
None == "NONE"
Declared(a) == IF a = "A2" THEN "D2" ELSE "D1"
Admin(a) == IF a = "A2" THEN "adminB" ELSE "adminA"
LocalKinds == {"admit", "revoke", "bind", "batch", "unbind"}
Entry == Capabilities \X Modules
Batches == {<<>>} \cup {<<e>> : e \in Entry} \cup
           {<<e,f>> : e \in Entry, f \in Entry}

VARIABLE cfg
vars == <<cfg>>

Init == cfg = [registry |-> [d \in Domains |-> None],
               admission |-> [a \in Authorities |-> {}],
               binding |-> [a \in Authorities |-> [c \in Capabilities |-> None]],
               counts |-> [a \in Authorities |-> [m \in Modules |-> 0]]]

TypeOK == /\ cfg.registry \in [Domains -> Authorities \cup {None}]
          /\ cfg.admission \in [Authorities -> SUBSET Modules]
          /\ cfg.binding \in [Authorities -> [Capabilities -> Modules \cup {None}]]
          /\ cfg.counts \in [Authorities -> [Modules -> 0..Cardinality(Capabilities)]]

RegisteredAuthorityMatchesDomain ==
    \A d \in Domains : cfg.registry[d] # None => Declared(cfg.registry[d]) = d

BindingRequiresLocalAdmission ==
    \A a \in Authorities, c \in Capabilities :
        cfg.binding[a][c] # None => cfg.binding[a][c] \in cfg.admission[a]

ReferenceCountsExact ==
    \A a \in Authorities, m \in Modules :
        cfg.counts[a][m] = Cardinality({c \in Capabilities : cfg.binding[a][c] = m})

Resolve(s,d,c) ==
    IF s.registry[d] = None THEN None ELSE s.binding[s.registry[d]][c]

EffectiveResolutionIsAdmitted ==
    \A d \in Domains, c \in Capabilities :
        LET m == Resolve(cfg,d,c) IN
        IF m = None THEN TRUE
        ELSE /\ cfg.registry[d] \in Authorities
             /\ Declared(cfg.registry[d]) = d
             /\ m \in cfg.admission[cfg.registry[d]]

(* One uniform operation record; unused fields are filled with None. *)
Op(k,p,d,a,c,m,b) == [kind |-> k, actor |-> p, domain |-> d,
                      authority |-> a, cap |-> c, target |-> m, entries |-> b]
Operations ==
    {Op("activate",p,d,a,None,None,<<>>) : p \in Actors, d \in Domains, a \in Authorities}
    \cup {Op("deactivate",p,d,None,None,None,<<>>) : p \in Actors, d \in Domains}
    \cup {Op(k,p,None,a,None,m,<<>>) : k \in {"admit","revoke"}, p \in Actors,
          a \in Authorities, m \in Modules}
    \cup {Op("bind",p,None,a,c,m,<<>>) : p \in Actors, a \in Authorities,
          c \in Capabilities, m \in Modules}
    \cup {Op("unbind",p,None,a,c,None,<<>>) : p \in Actors, a \in Authorities, c \in Capabilities}
    \cup {Op("batch",p,None,a,None,None,b) : p \in Actors, a \in Authorities, b \in Batches}

Authorized(o) == IF o.kind \in LocalKinds THEN o.actor = Admin(o.authority)
                 ELSE o.actor = Global
BatchCaps(b) == {b[i][1] : i \in 1..Len(b)}
Allowed(s,o) ==
    IF ~Authorized(o) THEN FALSE ELSE
    CASE o.kind = "activate" -> Declared(o.authority) = o.domain
      [] o.kind = "deactivate" -> s.registry[o.domain] # None
      [] o.kind = "admit" -> TRUE
      [] o.kind = "revoke" -> /\ o.target \in s.admission[o.authority]
                              /\ s.counts[o.authority][o.target] = 0
      [] o.kind = "bind" -> o.target \in s.admission[o.authority]
      [] o.kind = "unbind" -> s.binding[o.authority][o.cap] # None
      [] o.kind = "batch" -> /\ Len(o.entries) > 0
                             /\ Cardinality(BatchCaps(o.entries)) = Len(o.entries)
                             /\ \A i \in 1..Len(o.entries) : o.entries[i][2] \in s.admission[o.authority]

(* The count is updated incrementally, not defined as the cardinality;
   ReferenceCountsExact independently checks that representation. *)
SetBinding(s,a,c,m) ==
    LET old == s.binding[a][c] IN
    [s EXCEPT !.binding[a][c] = m,
              !.counts[a] = [x \in Modules |->
                 (s.counts[a][x] + (IF x = m THEN 1 ELSE 0))
                  - (IF x = old THEN 1 ELSE 0)]]
SetBatch(s,a,b) ==
    LET first == SetBinding(s,a,b[1][1],b[1][2]) IN
    IF Len(b) = 1 THEN first ELSE SetBinding(first,a,b[2][1],b[2][2])

Step(s,o) ==
    IF ~Allowed(s,o) THEN s ELSE
    CASE o.kind = "activate" -> [s EXCEPT !.registry[o.domain] = o.authority]
      [] o.kind = "deactivate" -> [s EXCEPT !.registry[o.domain] = None]
      [] o.kind = "admit" -> [s EXCEPT !.admission[o.authority] = @ \cup {o.target}]
      [] o.kind = "revoke" -> [s EXCEPT !.admission[o.authority] = @ \ {o.target}]
      [] o.kind = "bind" -> SetBinding(s,o.authority,o.cap,o.target)
      [] o.kind = "unbind" -> SetBinding(s,o.authority,o.cap,None)
      [] o.kind = "batch" -> SetBatch(s,o.authority,o.entries)

(* Transition checks evaluate each candidate edge without storing previous
   snapshots in the state graph. A rejected operation is a stuttering edge;
   its outcome is tested separately in the executable oracle. *)
TouchedCaps(o) == CASE o.kind = "batch" -> BatchCaps(o.entries)
                     [] o.kind \in {"bind","unbind"} -> {o.cap}
                     [] OTHER -> {}
Frame(s,t,o) ==
    IF o.kind \in LocalKinds THEN
       /\ t.registry = s.registry
       /\ \A a \in Authorities \ {o.authority} :
            /\ t.binding[a] = s.binding[a]
            /\ t.admission[a] = s.admission[a]
            /\ t.counts[a] = s.counts[a]
       /\ \A c \in Capabilities \ TouchedCaps(o) :
            t.binding[o.authority][c] = s.binding[o.authority][c]
       /\ IF o.kind \in {"admit","revoke"} THEN
             \A m \in Modules \ {o.target} :
                (m \in t.admission[o.authority]) = (m \in s.admission[o.authority])
          ELSE t.admission[o.authority] = s.admission[o.authority]
    ELSE /\ t.binding = s.binding
         /\ t.admission = s.admission
         /\ t.counts = s.counts
         /\ \A d \in Domains \ {o.domain} : t.registry[d] = s.registry[d]

ResolutionFrame(s,t,o) ==
    LET affected == IF o.kind \in LocalKinds THEN Declared(o.authority) ELSE o.domain IN
    \A d \in Domains \ {affected}, c \in Capabilities : Resolve(s,d,c) = Resolve(t,d,c)

Apply(o) ==
    LET t == Step(cfg,o) IN
    /\ cfg' = t
    /\ Assert(Authorized(o) \/ t = cfg, "UnauthorizedConfigurationChange")
    /\ Assert(Allowed(cfg,o) \/ t = cfg, "RejectedConfigurationChange")
    /\ Assert(Frame(cfg,t,o), "ConfigurationFrameViolation")
    /\ Assert(ResolutionFrame(cfg,t,o), "CrossDomainResolutionChange")

Next == \E o \in Operations : Apply(o)
Spec == Init /\ [][Next]_vars
=============================================================================
