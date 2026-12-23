------------------------------ MODULE GamificationReconciliation ------------------------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANT Writers
ASSUME Writers = {1, 2}

VARIABLES lockOwner, status, profile, ledgerEvent, receipt, outcome, writes
vars == <<lockOwner, status, profile, ledgerEvent, receipt, outcome, writes>>

Init ==
  /\ lockOwner = 0
  /\ status = [w \in Writers |-> "ready"]
  /\ profile = FALSE
  /\ ledgerEvent = FALSE
  /\ receipt = FALSE
  /\ outcome = [w \in Writers |-> "none"]
  /\ writes = [w \in Writers |-> 0]

Acquire(w) ==
  /\ w \in Writers
  /\ status[w] = "ready"
  /\ lockOwner = 0
  /\ lockOwner' = w
  /\ status' = [status EXCEPT ![w] = "locked"]
  /\ UNCHANGED <<profile, ledgerEvent, receipt, outcome, writes>>

Finish(w) ==
  /\ w \in Writers
  /\ lockOwner = w
  /\ status[w] = "locked"
  /\ lockOwner' = 0
  /\ IF profile
        THEN /\ status' = [status EXCEPT ![w] = "conflict"]
             /\ outcome' = [outcome EXCEPT ![w] = "profile_created_after_snapshot"]
             /\ UNCHANGED <<profile, ledgerEvent, receipt, writes>>
        ELSE /\ status' = [status EXCEPT ![w] = "applied"]
             /\ outcome' = [outcome EXCEPT ![w] = "applied"]
             /\ writes' = [writes EXCEPT ![w] = @ + 1]
             /\ profile' = TRUE
             /\ ledgerEvent' = TRUE
             /\ receipt' = TRUE

Next == \E w \in Writers : Acquire(w) \/ Finish(w)
Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ \A w \in Writers : WF_vars(Acquire(w)) /\ WF_vars(Finish(w))

TypeOK ==
  /\ lockOwner \in Writers \cup {0}
  /\ status \in [Writers -> {"ready", "locked", "applied", "conflict"}]
  /\ profile \in BOOLEAN
  /\ ledgerEvent \in BOOLEAN
  /\ receipt \in BOOLEAN
  /\ outcome \in [Writers -> {"none", "applied", "profile_created_after_snapshot"}]
  /\ writes \in [Writers -> 0..1]

SingleLockOwner == IF lockOwner = 0 THEN TRUE ELSE status[lockOwner] = "locked"
ArtifactsAtomic ==
  /\ (profile = ledgerEvent) /\ (ledgerEvent = receipt)
  /\ profile = (Cardinality({w \in Writers : writes[w] = 1}) = 1)
AtMostOneApply == Cardinality({w \in Writers : outcome[w] = "applied"}) <= 1
ConflictHasNoWrite ==
  \A w \in Writers : outcome[w] = "profile_created_after_snapshot" => writes[w] = 0
EventuallyResolved == <>\A w \in Writers : status[w] \in {"applied", "conflict"}

===============================================================================================
