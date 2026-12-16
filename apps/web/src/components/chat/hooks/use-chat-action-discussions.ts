"use client";

import { useMemo } from "react";
import useSWR from "swr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isActionStartInFuture } from "@/lib/actions/temporal";
import type { ActionListItem, ActionStatus } from "@/lib/actions/types";
import { useChatSurfaceActivity } from "../chat-surface-activity-context";

export const ACTION_CONVERSATIONS_PAGE_SIZE = 50;
export const ACTION_CONVERSATIONS_MAX_PAGES = 10;

const ACTION_CONVERSATION_SELECT =
  "action_id, updated_at, action:actions(id, created_at, actor_name, action_date, location_label, status, published_at, moderation_visibility, event_start_time, event_end_time, action_timezone, event_start_at)";

type ProjectedActionRow = {
  id: string;
  created_at: string;
  actor_name: string | null;
  action_date: string;
  location_label: string;
  status: ActionStatus;
  published_at: string | null;
  moderation_visibility?: "visible" | "hidden" | null;
  event_start_time?: string | null;
  event_end_time?: string | null;
  action_timezone?: string | null;
  event_start_at?: string | null;
};

type ActionConversationRow = {
  action_id: string;
  updated_at?: string | null;
  action?: ProjectedActionRow | ProjectedActionRow[] | null;
};

export type ActionDiscussionsResult = {
  items: ActionListItem[];
  isTruncated: boolean;
};

function toMinimalActionListItem(row: ProjectedActionRow): ActionListItem {
  const hasDates =
    row.event_start_time != null ||
    row.event_end_time != null ||
    row.action_timezone != null ||
    row.event_start_at != null;

  return {
    id: row.id,
    created_at: row.created_at,
    actor_name: row.actor_name ?? null,
    action_date: row.action_date,
    location_label: row.location_label,
    latitude: null,
    longitude: null,
    waste_kg: null,
    cigarette_butts: null,
    volunteers_count: null,
    duration_minutes: 0,
    notes: null,
    status: row.status,
    published_at: row.published_at ?? null,
    ...(hasDates
      ? {
          contract: {
            id: row.id,
            type: "action",
            status: row.status,
            source: "action_conversations",
            location: { label: row.location_label, latitude: null, longitude: null },
            geometry: {
              kind: "point",
              coordinates: [],
              geojson: null,
              confidence: null,
              geometrySource: "fallback_point",
              origin: "fallback_point",
            },
            dates: {
              observedAt: row.action_date,
              createdAt: row.created_at,
              importedAt: null,
              validatedAt: null,
              eventStartTime: row.event_start_time ?? null,
              eventEndTime: row.event_end_time ?? null,
              actionTimezone: row.action_timezone ?? null,
              eventStartAt: row.event_start_at ?? null,
            },
            metadata: {
              actorName: row.actor_name ?? null,
              notes: null,
              notesPlain: null,
              groupJoinEnabled: null,
              wasteKg: null,
              cigaretteButts: null,
              volunteersCount: null,
              durationMinutes: 0,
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

export async function loadAuthorizedActionDiscussions(
  supabase: SupabaseClient,
): Promise<ActionDiscussionsResult> {
  const collected: ActionListItem[] = [];
  let isTruncated = false;

  for (let page = 0; page < ACTION_CONVERSATIONS_MAX_PAGES; page += 1) {
    const fromIndex = page * ACTION_CONVERSATIONS_PAGE_SIZE;
    const toIndex = fromIndex + ACTION_CONVERSATIONS_PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("action_conversations")
      .select(ACTION_CONVERSATION_SELECT)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .range(fromIndex, toIndex);

    if (error) throw error;

    const rows = (data ?? []) as ActionConversationRow[];
    for (const row of rows) {
      const action = Array.isArray(row.action) ? row.action[0] ?? null : row.action ?? null;
      if (!action || !action.published_at || action.moderation_visibility === "hidden") {
        continue;
      }
      collected.push(toMinimalActionListItem(action));
    }

    if (rows.length < ACTION_CONVERSATIONS_PAGE_SIZE) {
      break;
    }

    if (page === ACTION_CONVERSATIONS_MAX_PAGES - 1) {
      isTruncated = true;
    }
  }

  return {
    items: mergePublishedActionItems([collected]),
    isTruncated,
  };
}

export function useChatActionDiscussions(enabled: boolean, userId: string | undefined, role: string | null, supabase: SupabaseClient | null) {
  const surfaceActive = useChatSurfaceActivity();
  const key = useMemo(
    () => enabled && surfaceActive && userId && role && supabase ? ["chat-action-discussions", userId, role] as const : null,
    [enabled, role, supabase, surfaceActive, userId],
  );
  const { data, error, isLoading, mutate } = useSWR<ActionDiscussionsResult, unknown>(
    key,
    async () => {
      if (!supabase) return { items: [], isTruncated: false };
      return loadAuthorizedActionDiscussions(supabase);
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

  return useMemo(
    () => ({
      items: key && !error ? data?.items ?? [] : [],
      isTruncated: key && !error ? data?.isTruncated ?? false : false,
      error: error instanceof Error ? error.message : error ? "Impossible de charger les actions." : null,
      isLoading,
      refresh: mutate,
    }),
    [data, error, isLoading, mutate, key],
  );
}
