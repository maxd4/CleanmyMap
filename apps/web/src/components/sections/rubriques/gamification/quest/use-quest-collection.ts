"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createQuestClient,
  type QuestClientErrorKind,
  type QuestFetch,
} from "@/lib/gamification/quest/quest-client";
import type {
  QuestDiscoveryResultDTO,
  QuestHintLevel,
  QuestHintScope,
  QuestSummaryDTO,
} from "@/lib/gamification/quest/quest-types";

type QuestCollectionError = QuestClientErrorKind;

export function useQuestCollection(authenticated: boolean, fetchImpl?: QuestFetch) {
  const client = useMemo(() => createQuestClient(authenticated, fetchImpl), [authenticated, fetchImpl]);
  const [storedSummary, setSummary] = useState<QuestSummaryDTO | null>(null);
  const [discovery, setDiscovery] = useState<QuestDiscoveryResultDTO | null>(null);
  const [isLoading, setIsLoading] = useState(authenticated);
  const [error, setError] = useState<QuestCollectionError | null>(null);

  const refresh = useCallback(async () => {
    if (!authenticated) {
      setIsLoading(false);
      setSummary(null);
      return;
    }
    setIsLoading(true);
    const result = await client.getSummary();
    if (result.ok) {
      setSummary(result.value);
      setError(null);
    } else {
      setError(result.kind);
    }
    setIsLoading(false);
  }, [authenticated, client]);

  useEffect(() => {
    let active = true;
    if (!authenticated) return () => { active = false; };
    void Promise.resolve().then(() => {
      if (active) setIsLoading(true);
      return client.getSummary();
    }).then((result) => {
      if (!active) return;
      if (result.ok) {
        setSummary(result.value);
        setError(null);
      } else {
        setError(result.kind);
      }
      setIsLoading(false);
    });
    return () => { active = false; };
  }, [authenticated, client]);

  const summary = authenticated ? storedSummary : null;
  const visibleError = authenticated ? error : "unauthenticated";

  const unlockHint = useCallback(
    async (input: { scope: QuestHintScope; itemCode: string; level: QuestHintLevel }) => {
      const result = await client.unlockHint(input);
      if (!result.ok) setError(result.kind);
      return result;
    },
    [client],
  );

  const markIntroSeen = useCallback(async () => {
    const result = await client.markIntroSeen();
    if (result.ok) await refresh();
    else setError(result.kind);
    return result;
  }, [client, refresh]);

  const claimLevelKeys = useCallback(async () => {
    const result = await client.claimLevelKeys();
    if (result.ok) await refresh();
    else setError(result.kind);
    return result;
  }, [client, refresh]);

  const discover = useCallback(async (input: { itemCode: string; proof: string }) => {
    const result = await client.discover(input);
    if (result.ok) {
      setDiscovery(result.value);
      await refresh();
    } else {
      setError(result.kind);
    }
    return result;
  }, [client, refresh]);

  const submitFinalSolution = useCallback(
    async (proof: string) => {
      const result = await client.submitFinalSolution(proof);
      if (result.ok) await refresh();
      else setError(result.kind);
      return result;
    },
    [client, refresh],
  );

  return {
    summary,
    discovery,
    isLoading,
    error: visibleError,
    refresh,
    unlockHint,
    markIntroSeen,
    claimLevelKeys,
    discover,
    submitFinalSolution,
    dismissDiscovery: () => setDiscovery(null),
    clearError: () => setError(null),
  };
}
