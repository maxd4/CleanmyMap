-------------------------------- MODULE AttendanceTeamBatch --------------------------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANT Writers, Teams, Entries
ASSUME Writers = {1, 2}
ASSUME Teams = {"A", "B"}
ASSUME Entries = {"e1", "e2"}
ExpectedRevision == [t \in Teams |-> 0]
Affected(w) == IF w = 1 THEN Teams ELSE {"A"}

VARIABLES lockOwner, status, roster, revision, result, auditCount, replayObserved, writes
vars == <<lockOwner, status, roster, revision, result, auditCount, replayObserved, writes>>

Init ==
  /\ lockOwner = 0
  /\ status = [w \in Writers |-> "ready"]
  /\ roster = [e \in Entries |-> IF e = "e1" THEN "A" ELSE "B"]
  /\ revision = [t \in Teams |-> 0]
  /\ result = [w \in Writers |-> "none"]
  /\ auditCount = 0
  /\ replayObserved = [w \in Writers |-> FALSE]
  /\ writes = [w \in Writers |-> 0]

Acquire(w) ==
  /\ status[w] = "ready"
  /\ lockOwner = 0
  /\ lockOwner' = w
  /\ status' = [status EXCEPT ![w] = "locked"]
  /\ UNCHANGED <<roster, revision, result, auditCount, replayObserved, writes>>

Finish(w) ==
  /\ lockOwner = w
  /\ status[w] = "locked"
  /\ lockOwner' = 0
  /\ IF \A t \in Affected(w) : revision[t] = ExpectedRevision[t]
        THEN /\ status' = [status EXCEPT ![w] = "applied"]
             /\ result' = [result EXCEPT ![w] = "applied"]
             /\ roster' = IF w = 1
                            THEN [roster EXCEPT !["e1"] = "B", !["e2"] = "A"]
                            ELSE [roster EXCEPT !["e1"] = "none"]
             /\ revision' = [t \in Teams |-> IF t \in Affected(w) THEN revision[t] + 1 ELSE revision[t]]
             /\ auditCount' = auditCount + 1
             /\ writes' = [writes EXCEPT ![w] = @ + 1]
             /\ UNCHANGED replayObserved
        ELSE /\ status' = [status EXCEPT ![w] = "stale"]
             /\ result' = [result EXCEPT ![w] = "stale_revision"]
             /\ UNCHANGED <<roster, revision, auditCount, replayObserved, writes>>

Replay(w) ==
  /\ status[w] = "applied"
  /\ replayObserved[w] = FALSE
  /\ replayObserved' = [replayObserved EXCEPT ![w] = TRUE]
  /\ UNCHANGED <<lockOwner, status, roster, revision, result, auditCount, writes>>

Next == \E w \in Writers : Acquire(w) \/ Finish(w) \/ Replay(w)
Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ \A w \in Writers : WF_vars(Acquire(w)) /\ WF_vars(Finish(w)) /\ WF_vars(Replay(w))

TypeOK ==
  /\ lockOwner \in Writers \cup {0}
  /\ status \in [Writers -> {"ready", "locked", "applied", "stale"}]
  /\ roster \in [Entries -> Teams \cup {"none"}]
  /\ revision \in [Teams -> 0..2]
  /\ result \in [Writers -> {"none", "applied", "stale_revision"}]
  /\ auditCount \in 0..1
  /\ replayObserved \in [Writers -> BOOLEAN]
  /\ writes \in [Writers -> 0..1]
SingleLockOwner == IF lockOwner = 0 THEN TRUE ELSE status[lockOwner] = "locked"
SingleTeamPerEntry == \A e \in Entries : roster[e] \in Teams \cup {"none"}
AtomicAuditCount ==
  /\ auditCount = Cardinality({w \in Writers : writes[w] = 1})
  /\ \A w \in Writers : (status[w] = "applied") = (writes[w] = 1)
AtMostOneWinner == Cardinality({w \in Writers : status[w] = "applied"}) <= 1
StaleHasNoWrite ==
  \A w \in Writers : status[w] = "stale" => result[w] = "stale_revision" /\ writes[w] = 0
ReplayIsIdempotent == \A w \in Writers : replayObserved[w] => status[w] = "applied" /\ result[w] = "applied"
EventuallyResolved == <>\A w \in Writers : status[w] \in {"applied", "stale"}

===============================================================================================
