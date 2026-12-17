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

type ActionListContract = NonNullable<ActionListItem["contract"]>;

export type ActionDiscussionItem = Omit<ActionListItem, "duration_minutes" | "contract"> & {
  duration_minutes: number | null;
  contract?: Omit<ActionListContract, "metadata"> & {
    metadata: Omit<ActionListContract["metadata"], "durationMinutes"> & {
      durationMinutes: number | null;
    };
  };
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
  items: ActionDiscussionItem[];
  nextCursor: ActionDiscussionCursor | null;
};

function toProjectedActionListItem(row: ProjectedActionDiscussionRow): ActionDiscussionItem {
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
    duration_minutes: row.durationMinutes ?? null,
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
              durationMinutes: row.durationMinutes ?? null,
              manualDrawing: null,
            },
          },
        }
      : {}),
  };
}

export function mergePublishedActionItems(
  groups: readonly (readonly ActionDiscussionItem[])[],
): ActionDiscussionItem[] {
  const byId = new Map<string, ActionDiscussionItem>();
  for (const item of groups.flat()) {
    if (!item.published_at) continue;
    byId.set(item.id, item);
  }
  const now = new Date();
  const nowMs = now.getTime();
  const twoDaysMs = 2 * 86_400_000;
  const entries = [...byId.values()].map((item) => {
    const parsedDayMs = Date.parse(`${item.action_date}T00:00:00Z`);
    const future =
      Number.isFinite(parsedDayMs) && Math.abs(parsedDayMs - nowMs) > twoDaysMs
        ? parsedDayMs > nowMs
        : isActionStartInFuture(
            {
              action_date: item.action_date,
              event_start_time: item.contract?.dates.eventStartTime ?? null,
              action_timezone: item.contract?.dates.actionTimezone,
              event_start_at: item.contract?.dates.eventStartAt,
            },
            now,
          );
    return { item, future };
  });
  entries.sort((left, right) => {
    if (left.future !== right.future) return left.future ? -1 : 1;
    return right.item.action_date.localeCompare(left.item.action_date);
  });
  return entries.map(({ item }) => item);
}

export function filterAccessibleActionDiscussionItems(
  actions: readonly ActionDiscussionItem[],
  conversations: readonly { action_id: string }[],
): ActionDiscussionItem[] {
  const visibleActionIds = new Set(conversations.map(({ action_id }) => action_id));
  return actions.filter(({ id }) => visibleActionIds.has(id));
}

function mapAuthorizedActionDiscussionsPayload(data: unknown): ActionDiscussionsPage {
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

export async function loadAuthorizedActionDiscussionsPage(
  supabase: SupabaseClient,
  cursor: ActionDiscussionCursor | null = null,
  limit: number = ACTION_CONVERSATIONS_PAGE_SIZE,
  options?: { role?: string | null },
): Promise<ActionDiscussionsPage> {
  if (options?.role === "admin" || options?.role === "max") {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) {
      params.set("beforeUpdatedAt", cursor.updatedAt);
      params.set("beforeId", cursor.id);
    }
    const response = await fetch(`/api/chat/action-discussions?${params.toString()}`, {
      method: "GET",
      credentials: "same-origin",
    });
    if (!response.ok) {
      throw new Error("Impossible de charger les discussions.");
    }
    return mapAuthorizedActionDiscussionsPayload(await response.json());
  }

  const { data, error } = await supabase.rpc("list_authorized_action_discussions", {
    p_before_updated_at: cursor?.updatedAt ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: limit,
  });

  if (error) throw error;
  return mapAuthorizedActionDiscussionsPayload(data);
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
  const [epoch, setEpoch] = useState(0);

  const [continuation, setContinuation] = useState<{
    scopeKey: string;
    baseData: ActionDiscussionsPage | undefined;
    epoch: number;
    items: ActionDiscussionItem[];
    nextCursor: ActionDiscussionCursor | null;
    loadingMore: boolean;
    loadMoreError: string | null;
  } | null>(null);

  const { data, error, isLoading, mutate } = useSWR<ActionDiscussionsPage, unknown>(
    key,
    async () => {
      if (!supabase) return { items: [], nextCursor: null };
      return loadAuthorizedActionDiscussionsPage(supabase, null, ACTION_CONVERSATIONS_PAGE_SIZE, { role });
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

  const activeContinuation =
    continuation &&
    continuation.scopeKey === scopeKey &&
    continuation.baseData === data &&
    continuation.epoch === epoch
      ? continuation
      : null;
  const effectiveCursor = activeContinuation ? activeContinuation.nextCursor : data?.nextCursor ?? null;

  const loadMore = useCallback(async () => {
    if (!supabase || !scopeKey || !effectiveCursor || activeContinuation?.loadingMore) {
      return;
    }
    const requestEpoch = epoch;
    const requestScopeKey = scopeKey;
    const requestBaseData = data;
    const existingExtraItems = activeContinuation?.items ?? [];
    setContinuation({
      scopeKey: requestScopeKey,
      baseData: requestBaseData,
      epoch: requestEpoch,
      items: existingExtraItems,
      nextCursor: effectiveCursor,
      loadingMore: true,
      loadMoreError: null,
    });
    try {
      const nextPage = await loadAuthorizedActionDiscussionsPage(
        supabase,
        effectiveCursor,
        ACTION_CONVERSATIONS_PAGE_SIZE,
        { role },
      );
      setContinuation((current) => {
        if (
          !current ||
          current.epoch !== requestEpoch ||
          current.scopeKey !== requestScopeKey ||
          current.baseData !== requestBaseData
        ) {
          return current;
        }
        return {
          scopeKey: requestScopeKey,
          baseData: requestBaseData,
          epoch: requestEpoch,
          items: mergePublishedActionItems([existingExtraItems, nextPage.items]),
          nextCursor: nextPage.nextCursor,
          loadingMore: false,
          loadMoreError: null,
        };
      });
    } catch (loadError) {
      setContinuation((current) => {
        if (
          !current ||
          current.epoch !== requestEpoch ||
          current.scopeKey !== requestScopeKey ||
          current.baseData !== requestBaseData
        ) {
          return current;
        }
        return {
          scopeKey: requestScopeKey,
          baseData: requestBaseData,
          epoch: requestEpoch,
          items: existingExtraItems,
          nextCursor: effectiveCursor,
          loadingMore: false,
          loadMoreError:
            loadError instanceof Error ? loadError.message : "Impossible de charger la suite des discussions.",
        };
      });
    }
  }, [activeContinuation, data, effectiveCursor, epoch, role, scopeKey, supabase]);

  const items = useMemo(() => {
    if (!key || error) return [];
    const baseItems = data?.items ?? [];
    if (!activeContinuation) return baseItems;
    // Append continuation pages after baseItems so refreshed page-0 data always takes precedence.
    return mergePublishedActionItems([activeContinuation.items, baseItems]);
  }, [activeContinuation, data?.items, error, key]);

  const refresh = useCallback(async () => {
    setEpoch((current) => current + 1);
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
