"use client";

import { useCallback, useMemo, useState } from "react";
import useSWR from "swr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isActionStartInFuture } from "@/lib/actions/temporal";
import type { ActionListItem, ActionStatus } from "@/lib/actions/types";
import { useChatSurfaceActivity } from "../chat-surface-activity-context";

export const ACTION_CONVERSATIONS_PAGE_SIZE = 50;

export type ActionDiscussionCursor = {
  updatedAt: string;
  id: string;
};

type ProjectedActionDiscussionRow = {
  conversationId?: string;
  updatedAt?: string;
  id: string;
  createdAt: string;
  actorName: string | null;
  associationName?: string | null;
  organizerType?: ActionListItem["organizer_type"];
  actionDate: string;
  locationLabel: string;
  status: ActionStatus;
  publishedAt: string | null;
  volunteersCount?: number | null;
  durationMinutes?: number | null;
  eventStartTime?: string | null;
  eventEndTime?: string | null;
  actionTimezone?: string | null;
  eventStartAt?: string | null;
  actionTitle?: string | null;
};

/** Keyset-paginated response returned by list_authorized_action_discussions. */
export type ActionDiscussionsPage = {
  items: ActionListItem[];
  nextCursor: ActionDiscussionCursor | null;
};

function toProjectedActionListItem(row: ProjectedActionDiscussionRow): ActionListItem {
  const hasTemporalOrTitle =
    row.eventStartTime != null ||
    row.eventEndTime != null ||
    row.actionTimezone != null ||
    row.eventStartAt != null ||
    (row.actionTitle != null && row.actionTitle.trim().length > 0);

  return {
    id: row.id,
    created_at: row.createdAt,
    actor_name: row.actorName ?? null,
    association_name: row.associationName ?? null,
    organizer_type: row.organizerType ?? null,
    action_date: row.actionDate,
    location_label: row.locationLabel,
    latitude: null,
    longitude: null,
    waste_kg: null,
    cigarette_butts: null,
    volunteers_count: row.volunteersCount ?? null,
    duration_minutes: (row.durationMinutes ?? null) as never,
    notes: null,
    status: row.status,
    published_at: row.publishedAt ?? null,
    ...(hasTemporalOrTitle
      ? {
          contract: {
            id: row.id,
            type: "action",
            status: row.status,
            source: "action_conversations",
            location: { label: row.locationLabel, latitude: null, longitude: null },
            geometry: {
              kind: "point",
              coordinates: [],
              geojson: null,
              confidence: null,
              geometrySource: "fallback_point",
              origin: "fallback_point",
            },
            dates: {
              observedAt: row.actionDate,
              createdAt: row.createdAt,
              importedAt: null,
              validatedAt: null,
              eventStartTime: row.eventStartTime ?? null,
              eventEndTime: row.eventEndTime ?? null,
              actionTimezone: row.actionTimezone ?? null,
              eventStartAt: row.eventStartAt ?? null,
            },
            metadata: {
              actorName: row.actorName ?? null,
              associationName: row.associationName ?? null,
              organizerType: row.organizerType ?? null,
              notes: null,
              notesPlain: null,
              groupJoinEnabled: null,
              preparationData: row.actionTitle
                ? { actionTitle: row.actionTitle }
                : null,
              wasteKg: null,
              cigaretteButts: null,
              volunteersCount: row.volunteersCount ?? null,
              durationMinutes: row.durationMinutes ?? 0,
              manualDrawing: null,
            },
          },
        }
      : {}),
  };
}

export function mergePublishedActionItems(
  groups: readonly (readonly ActionListItem[])[],
): ActionListItem[] {
  const byId = new Map<string, ActionListItem>();
  for (const item of groups.flat()) {
    if (!item.published_at) continue;
    byId.set(item.id, item);
  }
  const now = new Date();
  const entries = [...byId.values()].map((item) => ({
    item,
    future: isActionStartInFuture(
      {
        action_date: item.action_date,
        event_start_time: item.contract?.dates.eventStartTime ?? null,
        action_timezone: item.contract?.dates.actionTimezone,
        event_start_at: item.contract?.dates.eventStartAt,
      },
      now,
    ),
  }));
  entries.sort((left, right) => {
    if (left.future !== right.future) return left.future ? -1 : 1;
    return right.item.action_date.localeCompare(left.item.action_date);
  });
  return entries.map(({ item }) => item);
}

export function filterAccessibleActionDiscussionItems(
  actions: readonly ActionListItem[],
  conversations: readonly { action_id: string }[],
): ActionListItem[] {
  const visibleActionIds = new Set(conversations.map(({ action_id }) => action_id));
  return actions.filter(({ id }) => visibleActionIds.has(id));
}

export async function loadAuthorizedActionDiscussionsPage(
  supabase: SupabaseClient,
  cursor: ActionDiscussionCursor | null = null,
  limit: number = ACTION_CONVERSATIONS_PAGE_SIZE,
): Promise<ActionDiscussionsPage> {
  const { data, error } = await supabase.rpc("list_authorized_action_discussions", {
    p_before_updated_at: cursor?.updatedAt ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: limit,
  });

  if (error) throw error;
  if (!data || typeof data !== "object") {
    return { items: [], nextCursor: null };
  }

  const payload = data as {
    items?: ProjectedActionDiscussionRow[] | null;
    nextCursor?: ActionDiscussionCursor | null;
  };
  const rows = Array.isArray(payload.items) ? payload.items : [];
  const mapped = rows
    .filter((row) => Boolean(row && typeof row.id === "string" && row.publishedAt))
    .map(toProjectedActionListItem);

  const nextCursor =
    payload.nextCursor &&
    typeof payload.nextCursor.updatedAt === "string" &&
    typeof payload.nextCursor.id === "string"
      ? payload.nextCursor
      : null;

  return {
    items: mergePublishedActionItems([mapped]),
    nextCursor,
  };
}

export function useChatActionDiscussions(
  enabled: boolean,
  userId: string | undefined,
  role: string | null,
  supabase: SupabaseClient | null,
) {
  const surfaceActive = useChatSurfaceActivity();
  const scopeKey = enabled && surfaceActive && userId && role && supabase ? `${userId}:${role}` : null;
  const key = useMemo(
    () => (scopeKey && userId && role ? (["chat-action-discussions", userId, role] as const) : null),
    [role, scopeKey, userId],
  );
  const [continuation, setContinuation] = useState<{
    scopeKey: string;
    items: ActionListItem[];
    nextCursor: ActionDiscussionCursor | null;
    loadingMore: boolean;
    loadMoreError: string | null;
  } | null>(null);

  const { data, error, isLoading, mutate } = useSWR<ActionDiscussionsPage, unknown>(
    key,
    async () => {
      if (!supabase) return { items: [], nextCursor: null };
      return loadAuthorizedActionDiscussionsPage(supabase, null, ACTION_CONVERSATIONS_PAGE_SIZE);
    },
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: false,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
      refreshInterval: 300_000,
      dedupingInterval: 300_000,
    },
  );

  const activeContinuation = continuation && continuation.scopeKey === scopeKey ? continuation : null;
  const effectiveCursor = activeContinuation ? activeContinuation.nextCursor : data?.nextCursor ?? null;

  const loadMore = useCallback(async () => {
    if (!supabase || !scopeKey || !effectiveCursor || activeContinuation?.loadingMore) {
      return;
    }
    const existingItems = activeContinuation?.items ?? data?.items ?? [];
    setContinuation({
      scopeKey,
      items: existingItems,
      nextCursor: effectiveCursor,
      loadingMore: true,
      loadMoreError: null,
    });
    try {
      const nextPage = await loadAuthorizedActionDiscussionsPage(
        supabase,
        effectiveCursor,
        ACTION_CONVERSATIONS_PAGE_SIZE,
      );
      setContinuation({
        scopeKey,
        items: mergePublishedActionItems([existingItems, nextPage.items]),
        nextCursor: nextPage.nextCursor,
        loadingMore: false,
        loadMoreError: null,
      });
    } catch (loadError) {
      setContinuation({
        scopeKey,
        items: existingItems,
        nextCursor: effectiveCursor,
        loadingMore: false,
        loadMoreError:
          loadError instanceof Error ? loadError.message : "Impossible de charger la suite des discussions.",
      });
    }
  }, [activeContinuation, data?.items, effectiveCursor, scopeKey, supabase]);

  const items = useMemo(() => {
    if (!key || error) return [];
    const baseItems = data?.items ?? [];
    if (!activeContinuation) return baseItems;
    return mergePublishedActionItems([baseItems, activeContinuation.items]);
  }, [activeContinuation, data?.items, error, key]);

  const refresh = useCallback(async () => {
    setContinuation(null);
    return mutate();
  }, [mutate]);

  return useMemo(
    () => ({
      items,
      hasMore: Boolean(key && !error && effectiveCursor),
      isTruncated: Boolean(key && !error && effectiveCursor),
      loadingMore: Boolean(activeContinuation?.loadingMore),
      loadMore,
      error: error instanceof Error
        ? error.message
        : error
          ? "Impossible de charger les actions."
          : activeContinuation?.loadMoreError ?? null,
      isLoading,
      refresh,
    }),
    [activeContinuation?.loadMoreError, activeContinuation?.loadingMore, effectiveCursor, error, isLoading, items, key, loadMore, refresh],
  );
}
