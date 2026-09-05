------------------------------- MODULE CARE -------------------------------

EXTENDS Naturals

(***************************************************************************)
(* CARE Architecture - Finite Behavioral Model                            *)
(* Final bounded model for machine-checked architectural validation.        *)
(* Scope: domain registration, capability binding, SS access control,       *)
(* execution resolution, localized reconfiguration, and OH failure          *)
(* isolation.                                                               *)
(***************************************************************************)

(***************************************************************************)
(* Finite model bounds                                                     *)
(***************************************************************************)

Domains == {"D1", "D2"}

Authorities == {"RA1", "RA2"}

Capabilities == {"C1", "C2"}

Modules == {"EM1", "EM2", "EM3"}

Actors == {"admin", "user", "attacker"}

Admin == "admin"

StateKeys == {"K1", "K2"}

StateValues == 0..1

NoAuthority == "NO_RA"
NoModule == "NO_EM"
NoActor == "NO_ACTOR"
NoDomain == "NO_DOMAIN"
NoCapability == "NO_CAPABILITY"

(***************************************************************************)
(* Each Resolution Authority has one immutable architectural domain.       *)
(* This abstracts ResolutionAuthority.domainId in the Solidity reference   *)
(* implementation.                                                         *)
(***************************************************************************)

AuthorityDomain(ra) ==
    IF ra = "RA1"
    THEN "D1"
    ELSE IF ra = "RA2"
    THEN "D2"
    ELSE NoDomain

(***************************************************************************)
(* State                                                                   *)
(***************************************************************************)

VARIABLES
    domainAuthority,
    capabilityBinding,
    architecturalState,

    lastDomainWriter,
    lastBindingWriter,
    lastSSWriter,

    previousBindings,
    lastBoundAuthority,
    lastBoundCapability,

    businessStatus,
    observationStatus,

    execDomain,
    execCapability,
    execModule

vars ==
    <<
        domainAuthority,
        capabilityBinding,
        architecturalState,

        lastDomainWriter,
        lastBindingWriter,
        lastSSWriter,

        previousBindings,
        lastBoundAuthority,
        lastBoundCapability,

        businessStatus,
        observationStatus,

        execDomain,
        execCapability,
        execModule
    >>

(***************************************************************************)
(* Initial state                                                           *)
(***************************************************************************)

Init ==
    /\ domainAuthority =
        [d \in Domains |-> NoAuthority]

    /\ capabilityBinding =
        [ra \in Authorities |->
            [c \in Capabilities |-> NoModule]]

    /\ architecturalState =
        [k \in StateKeys |-> 0]

    /\ lastDomainWriter = NoActor
    /\ lastBindingWriter = NoActor
    /\ lastSSWriter = NoActor

    /\ previousBindings =
        [ra \in Authorities |->
            [c \in Capabilities |-> NoModule]]

    /\ lastBoundAuthority = NoAuthority
    /\ lastBoundCapability = NoCapability

    /\ businessStatus = "Idle"
    /\ observationStatus = "None"

    /\ execDomain = NoDomain
    /\ execCapability = NoCapability
    /\ execModule = NoModule

(***************************************************************************)
(* RK: registerDomain                                                      *)
(*                                                                         *)
(* Registration is administrator-only and enforces agreement between the   *)
(* registered domain and the authority's immutable declared domain. This   *)
(* models the post-validation Solidity reference implementation.           *)
(***************************************************************************)

RegisterDomain(actor, d, ra) ==
    /\ businessStatus = "Idle"

    /\ actor \in Actors
    /\ actor = Admin

    /\ d \in Domains
    /\ ra \in Authorities

    /\ AuthorityDomain(ra) = d

    /\ domainAuthority' =
        [domainAuthority EXCEPT ![d] = ra]

    /\ lastDomainWriter' = actor

    /\ UNCHANGED <<
        capabilityBinding,
        architecturalState,

        lastBindingWriter,
        lastSSWriter,

        previousBindings,
        lastBoundAuthority,
        lastBoundCapability,

        businessStatus,
        observationStatus,

        execDomain,
        execCapability,
        execModule
        >>

(***************************************************************************)
(* RA: bind capability -> execution module                                 *)
(***************************************************************************)

BindCapability(actor, ra, c, m) ==
    /\ businessStatus = "Idle"

    /\ actor \in Actors
    /\ actor = Admin

    /\ ra \in Authorities
    /\ c \in Capabilities
    /\ m \in Modules

    /\ previousBindings' = capabilityBinding

    /\ capabilityBinding' =
        [capabilityBinding EXCEPT ![ra][c] = m]

    /\ lastBoundAuthority' = ra
    /\ lastBoundCapability' = c

    /\ lastBindingWriter' = actor

    /\ UNCHANGED <<
        domainAuthority,
        architecturalState,

        lastDomainWriter,
        lastSSWriter,

        businessStatus,
        observationStatus,

        execDomain,
        execCapability,
        execModule
        >>

(***************************************************************************)
(* SS: administrator-only architectural-state mutation                     *)
(*                                                                         *)
(* This models the current reference implementation, which is stricter     *)
(* than the broader architectural StateAccess relation.                    *)
(***************************************************************************)

WriteSS(actor, key, value) ==
    /\ businessStatus = "Idle"

    /\ actor \in Actors
    /\ actor = Admin

    /\ key \in StateKeys
    /\ value \in StateValues

    /\ architecturalState' =
        [architecturalState EXCEPT ![key] = value]

    /\ lastSSWriter' = actor

    /\ UNCHANGED <<
        domainAuthority,
        capabilityBinding,

        lastDomainWriter,
        lastBindingWriter,

        previousBindings,
        lastBoundAuthority,
        lastBoundCapability,

        businessStatus,
        observationStatus,

        execDomain,
        execCapability,
        execModule
        >>

(***************************************************************************)
(* RK -> RA -> EM successful execution                                     *)
(*                                                                         *)
(* The action quantifies ra and m explicitly instead of applying a         *)
(* function to NO_RA/NO_EM. This keeps every function application inside   *)
(* its declared domain.                                                    *)
(***************************************************************************)

ExecuteObserved(actor, d, c, ra, m) ==
    /\ businessStatus = "Idle"

    /\ actor \in Actors
    /\ d \in Domains
    /\ c \in Capabilities
    /\ ra \in Authorities
    /\ m \in Modules

    /\ domainAuthority[d] = ra
    /\ capabilityBinding[ra][c] = m

    /\ execDomain' = d
    /\ execCapability' = c
    /\ execModule' = m

    /\ businessStatus' = "Succeeded"
    /\ observationStatus' = "Pending"

    /\ UNCHANGED <<
        domainAuthority,
        capabilityBinding,
        architecturalState,

        lastDomainWriter,
        lastBindingWriter,
        lastSSWriter,

        previousBindings,
        lastBoundAuthority,
        lastBoundCapability
        >>

(***************************************************************************)
(* ObservationHub success                                                  *)
(***************************************************************************)

ObserveSuccess ==
    /\ businessStatus = "Succeeded"
    /\ observationStatus = "Pending"

    /\ observationStatus' = "Recorded"

    /\ UNCHANGED <<
        domainAuthority,
        capabilityBinding,
        architecturalState,

        lastDomainWriter,
        lastBindingWriter,
        lastSSWriter,

        previousBindings,
        lastBoundAuthority,
        lastBoundCapability,

        businessStatus,

        execDomain,
        execCapability,
        execModule
        >>

(***************************************************************************)
(* ObservationHub failure                                                  *)
(*                                                                         *)
(* This models the reference implementation's handled failure path:        *)
(* business execution has already succeeded and an OH failure changes only *)
(* the observation outcome.                                                *)
(***************************************************************************)

ObserveFailure ==
    /\ businessStatus = "Succeeded"
    /\ observationStatus = "Pending"

    /\ observationStatus' = "Failed"

    /\ UNCHANGED <<
        domainAuthority,
        capabilityBinding,
        architecturalState,

        lastDomainWriter,
        lastBindingWriter,
        lastSSWriter,

        previousBindings,
        lastBoundAuthority,
        lastBoundCapability,

        businessStatus,

        execDomain,
        execCapability,
        execModule
        >>

(***************************************************************************)
(* End one abstract observed execution and allow another transition.       *)
(***************************************************************************)

ResetExecution ==
    /\ businessStatus = "Succeeded"
    /\ observationStatus \in {"Recorded", "Failed"}

    /\ businessStatus' = "Idle"
    /\ observationStatus' = "None"

    /\ execDomain' = NoDomain
    /\ execCapability' = NoCapability
    /\ execModule' = NoModule

    /\ UNCHANGED <<
        domainAuthority,
        capabilityBinding,
        architecturalState,

        lastDomainWriter,
        lastBindingWriter,
        lastSSWriter,

        previousBindings,
        lastBoundAuthority,
        lastBoundCapability
        >>

(***************************************************************************)
(* Transition relation                                                     *)
(***************************************************************************)

Next ==
    \/ \E actor \in Actors,
          d \in Domains,
          ra \in Authorities :
            RegisterDomain(actor, d, ra)

    \/ \E actor \in Actors,
          ra \in Authorities,
          c \in Capabilities,
          m \in Modules :
            BindCapability(actor, ra, c, m)

    \/ \E actor \in Actors,
          key \in StateKeys,
          value \in StateValues :
            WriteSS(actor, key, value)

    \/ \E actor \in Actors,
          d \in Domains,
          c \in Capabilities,
          ra \in Authorities,
          m \in Modules :
            ExecuteObserved(actor, d, c, ra, m)

    \/ ObserveSuccess
    \/ ObserveFailure
    \/ ResetExecution

(***************************************************************************)
(* Invariants                                                              *)
(***************************************************************************)

TypeOK ==
    /\ domainAuthority
        \in [Domains -> (Authorities \cup {NoAuthority})]

    /\ capabilityBinding
        \in [Authorities ->
            [Capabilities -> (Modules \cup {NoModule})]]

    /\ architecturalState
        \in [StateKeys -> StateValues]

    /\ lastDomainWriter
        \in Actors \cup {NoActor}

    /\ lastBindingWriter
        \in Actors \cup {NoActor}

    /\ lastSSWriter
        \in Actors \cup {NoActor}

    /\ previousBindings
        \in [Authorities ->
            [Capabilities -> (Modules \cup {NoModule})]]

    /\ lastBoundAuthority
        \in Authorities \cup {NoAuthority}

    /\ lastBoundCapability
        \in Capabilities \cup {NoCapability}

    /\ businessStatus
        \in {"Idle", "Succeeded"}

    /\ observationStatus
        \in {"None", "Pending", "Recorded", "Failed"}

    /\ execDomain
        \in Domains \cup {NoDomain}

    /\ execCapability
        \in Capabilities \cup {NoCapability}

    /\ execModule
        \in Modules \cup {NoModule}

(***************************************************************************)
(* Only the administrator can perform the modeled architectural mutations. *)
(***************************************************************************)

AuthorizedArchitecturalWriters ==
    /\ lastDomainWriter \in {NoActor, Admin}
    /\ lastBindingWriter \in {NoActor, Admin}
    /\ lastSSWriter \in {NoActor, Admin}

(***************************************************************************)
(* A BindCapability transition may change only the selected capability     *)
(* entry of the selected Resolution Authority.                             *)
(***************************************************************************)

LocalizedCapabilityReconfiguration ==
    \/ lastBoundAuthority = NoAuthority

    \/ \E changedRa \in Authorities,
          changedCapability \in Capabilities :
        /\ lastBoundAuthority = changedRa
        /\ lastBoundCapability = changedCapability

        /\ \A ra \in Authorities :
            ra # changedRa
            =>
            capabilityBinding[ra] = previousBindings[ra]

        /\ \A c \in Capabilities :
            c # changedCapability
            =>
            capabilityBinding[changedRa][c]
                = previousBindings[changedRa][c]

(***************************************************************************)
(* A handled ObservationHub failure must not change an already-successful  *)
(* business result into a failed business result.                          *)
(***************************************************************************)

ObservationFailureIsolation ==
    observationStatus = "Failed"
    =>
    businessStatus = "Succeeded"

(***************************************************************************)
(* Every active successful execution target must correspond to the current *)
(* domain -> RA -> capability -> EM resolution chain.                      *)
(***************************************************************************)

ExecutionTargetWasResolved ==
    \/ businessStatus # "Succeeded"

    \/ \E d \in Domains,
          c \in Capabilities,
          ra \in Authorities,
          m \in Modules :
        /\ execDomain = d
        /\ execCapability = c
        /\ execModule = m
        /\ domainAuthority[d] = ra
        /\ capabilityBinding[ra][c] = m

(***************************************************************************)
(* Domain-scoped resolution is single-valued in the modeled architecture.  *)
(***************************************************************************)

UniqueDomainScopedResolution ==
    \A d \in Domains,
       c \in Capabilities,
       ra \in Authorities,
       m1 \in Modules,
       m2 \in Modules :
        (/\ domainAuthority[d] = ra
         /\ capabilityBinding[ra][c] = m1
         /\ capabilityBinding[ra][c] = m2)
        => m1 = m2

(***************************************************************************)
(* Domain/authority conformance.                                           *)
(*                                                                         *)
(* The pre-fix model violated this invariant via                           *)
(* RegisterDomain("admin", "D2", "RA1") while RA1 declared D1. The final *)
(* model prevents that transition in RegisterDomain.                       *)
(***************************************************************************)

RegisteredAuthorityMatchesDomain ==
    \A d \in Domains :
        \/ domainAuthority[d] = NoAuthority
        \/ AuthorityDomain(domainAuthority[d]) = d

(***************************************************************************)
(* Temporal specification, useful when the Toolbox model is configured     *)
(* with a temporal formula instead of separate Init/Next fields.           *)
(***************************************************************************)

Spec ==
    Init /\ [][Next]_vars

=============================================================================
