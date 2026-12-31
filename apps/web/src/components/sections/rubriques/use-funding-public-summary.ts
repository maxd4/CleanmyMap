"use client";

import { useEffect, useState } from "react";
import { parseFundingAggregate, type FundingAggregateResponse } from "@/lib/funding/public-aggregate";

type AggregateRead = { revision: number; data: FundingAggregateResponse | null };

export function useFundingPublicSummary() {
  const [revision, setRevision] = useState(0);
  const [read, setRead] = useState<AggregateRead | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      let data: FundingAggregateResponse | null = null;
      try {
        const response = await fetch("/api/funding/aggregate", { cache: "no-store", signal: controller.signal });
        if (response.ok) data = parseFundingAggregate(await response.json());
      } catch { /* A failed request is represented as unavailable. */ }
      if (!controller.signal.aborted) setRead({ revision, data });
    }
    void load();
    return () => controller.abort();
  }, [revision]);

  const currentRead = read?.revision === revision ? read : null;
  return {
    aggregate: currentRead?.data ?? null,
    aggregateState: !currentRead ? "loading" as const : currentRead.data ? "ready" as const : "error" as const,
    retry: () => setRevision(current => current + 1),
  };
}
