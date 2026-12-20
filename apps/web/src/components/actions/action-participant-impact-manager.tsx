"use client";

import useSWR from "swr";
import { ActionParticipantImpactEditor } from "@/components/actions/action-participant-impact-editor";
import type { ActionParticipationReviewItem } from "@/lib/actions/participation/group-participation";
import type { summarizeCollectionAttributions } from "@/lib/actions/action-collection-balance";
import { ActionCollectionAttributionsView } from "./action-collection-balance";

type QueueResponse = {
  status?: "ok";
  canReview?: boolean;
  confirmedParticipants?: ActionParticipationReviewItem[];
  error?: string;
  collectionAttributions?: ReturnType<typeof summarizeCollectionAttributions>;
};

async function fetchQueue(url: string): Promise<QueueResponse> {
  const response = await fetch(url);
  const payload = (await response.json()) as QueueResponse;
  if (!response.ok) return { error: payload.error };
  return payload;
}

export function ActionParticipantImpactManager({
  actionId,
  fr,
}: {
  actionId: string;
  fr: boolean;
}) {
  const { data, mutate } = useSWR(`/api/actions/${encodeURIComponent(actionId)}/group-join?collectionBalance=1`, fetchQueue);

  if (!data?.canReview) return null;
  return (
    <>
    {data.collectionAttributions && <section aria-label="Attributions de collecte">
      <h3>Attributions de collecte</h3>
      <ActionCollectionAttributionsView shares={data.collectionAttributions} />
    </section>}
    <ActionParticipantImpactEditor
      actionId={actionId}
      participants={data.confirmedParticipants ?? []}
      fr={fr}
      onSaved={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ mutate(); }}
    />
    </>
  );
}
