------------------------------ MODULE SpogomiSelectionCapacity ------------------------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANT Writers
ASSUME Writers = {1, 2}
Capacity == 35
InitialSelected == 34

VARIABLES lockOwner, status, selectedCount, appRevision, decisionCount
vars == <<lockOwner, status, selectedCount, appRevision, decisionCount>>

Init ==
  /\ lockOwner = 0
  /\ status = [w \in Writers |-> "ready"]
  /\ selectedCount = InitialSelected
  /\ appRevision = [w \in Writers |-> 0]
  /\ decisionCount = 0

Acquire(w) ==
  /\ w \in Writers
  /\ status[w] = "ready"
  /\ lockOwner = 0
  /\ lockOwner' = w
  /\ status' = [status EXCEPT ![w] = "locked"]
  /\ UNCHANGED <<selectedCount, appRevision, decisionCount>>

Decide(w) ==
  /\ w \in Writers
  /\ lockOwner = w
  /\ status[w] = "locked"
  /\ lockOwner' = 0
  /\ IF selectedCount < Capacity
        THEN /\ status' = [status EXCEPT ![w] = "selected"]
             /\ selectedCount' = selectedCount + 1
             /\ appRevision' = [appRevision EXCEPT ![w] = @ + 1]
             /\ decisionCount' = decisionCount + 1
        ELSE /\ status' = [status EXCEPT ![w] = "capacity_rejected"]
             /\ UNCHANGED <<selectedCount, appRevision, decisionCount>>

Next == \E w \in Writers : Acquire(w) \/ Decide(w)
Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ \A w \in Writers : WF_vars(Acquire(w)) /\ WF_vars(Decide(w))

TypeOK ==
  /\ lockOwner \in Writers \cup {0}
  /\ status \in [Writers -> {"ready", "locked", "selected", "capacity_rejected"}]
  /\ selectedCount \in InitialSelected..Capacity
  /\ appRevision \in [Writers -> 0..1]
  /\ decisionCount \in 0..(Capacity - InitialSelected)
SingleLockOwner == IF lockOwner = 0 THEN TRUE ELSE status[lockOwner] = "locked"
CapacityRespected == selectedCount <= Capacity
AcceptedAtMostOnce == decisionCount <= 1
SelectedCountMatchesDecisions == selectedCount = InitialSelected + decisionCount
RejectedIsNoWrite == \A w \in Writers : status[w] = "capacity_rejected" => appRevision[w] = 0
EventuallyResolved == <>\A w \in Writers : status[w] \in {"selected", "capacity_rejected"}

==============================================================================================
