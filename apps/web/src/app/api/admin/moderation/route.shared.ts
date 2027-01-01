import { z } from "zod";
import type { appendAdminOperationAudit } from "@/lib/admin/audit/operation-audit";
import {
  actionEditsSchema,
  cleanPlaceEditsSchema,
} from "@/lib/admin/moderation/action-moderation-edits";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const MODERATION_CONFIRM_PHRASE = "CONFIRMER MODERATION";

const actionPayloadSchema = z.object({
  entityType: z.literal("action"),
  id: z.string().trim().min(1),
  status: z.enum(["pending", "approved", "rejected"]),
  moderationVisibility: z.enum(["visible", "hidden"]).optional(),
  collaborationOperation: z.enum(["confirm", "revoke"]).optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
  confirmPhrase: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(500).optional(),
  edits: actionEditsSchema,
});

const cleanPlacePayloadSchema = z.object({
  entityType: z.literal("clean_place"),
  id: z.string().trim().min(1),
  status: z.enum(["new", "validated", "cleaned"]),
  sourceTable: z.literal("trash_spotter_spots").optional(),
  confirmPhrase: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(500).optional(),
  edits: cleanPlaceEditsSchema,
});

export const moderationPayloadSchema = z.union([
  actionPayloadSchema,
  cleanPlacePayloadSchema,
]);

export type ActionModerationPayload = z.infer<typeof actionPayloadSchema>;
export type CleanPlaceModerationPayload = z.infer<typeof cleanPlacePayloadSchema>;
export type ActionEdits = z.infer<typeof actionEditsSchema>;

export type ModerationSupabaseClient = ReturnType<
  typeof getSupabaseServerClient
>;

export type ModerationErrorStage =
  | "lookup"
  | "update"
  | "post_update"
  | "local_sync";

export type ActionModerationOperation =
  | "reject_action"
  | "hide_action"
  | "restore_after_sanction"
  | "correct_impact"
  | "confirm_cleanmymap_collaboration"
  | "revoke_cleanmymap_collaboration";

export type ActionImpactValues = {
  createdByClerkId: string | null;
  wasteKg: number | null;
  cigaretteButts: number | null;
  volunteersCount: number | null;
  durationMinutes: number | null;
  wasteBreakdown: unknown;
};

export type ActionAuditState = ActionImpactValues & {
  status: "pending" | "approved" | "rejected" | "unknown";
  moderationVisibility: "visible" | "hidden" | "unknown";
};

export type ActionAuditSnapshot = {
  status: ActionAuditState["status"];
  moderationVisibility: ActionAuditState["moderationVisibility"];
  wasteKg: number | null;
  cigaretteButts: number | null;
  volunteersCount: number | null;
  durationMinutes: number | null;
  wasteBreakdownPresent: boolean;
};

export type AppendModerationAuditOnce = (
  entry: Parameters<typeof appendAdminOperationAudit>[0],
) => Promise<void>;

export function isValidModerationConfirmationPhrase(
  value: string | null | undefined,
): boolean {
  return (value ?? "").trim().toUpperCase() === MODERATION_CONFIRM_PHRASE;
}

export function hasSensitiveImpactEdit(edits: ActionEdits | undefined): boolean {
  if (!edits) {
    return false;
  }

  return [
    "wasteKg",
    "cigaretteButts",
    "volunteersCount",
    "durationMinutes",
    "wasteBreakdown",
  ].some((field) => edits[field as keyof ActionEdits] !== undefined);
}

export function resolveActionModerationOperation(
  payload: ActionModerationPayload,
): ActionModerationOperation | null {
  if (payload.collaborationOperation === "confirm") return "confirm_cleanmymap_collaboration";
  if (payload.collaborationOperation === "revoke") return "revoke_cleanmymap_collaboration";
  if (payload.moderationVisibility === "hidden") {
    return "hide_action";
  }
  if (payload.moderationVisibility === "visible") {
    return "restore_after_sanction";
  }
  if (payload.status === "rejected") {
    return "reject_action";
  }
  if (hasSensitiveImpactEdit(payload.edits)) {
    return "correct_impact";
  }
  return null;
}

export function canonicalTargetUserId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.trim();
  return normalized && normalized !== "unknown" ? normalized : undefined;
}

export type CleanPlaceAuditSnapshot = {
  status: string;
  spotType: string | null;
  observedAt: string | null;
  geometryKind: string | null;
  geometrySource: string | null;
  geometryConfidence: number | null;
  labelChanged: boolean;
  coordinatesChanged: boolean;
  notesChanged: boolean;
};

export function toCleanPlaceAuditSnapshot(
  signalement: {
    status?: string | null;
    spot_type?: string | null;
    observed_at?: string | null;
    derived_geometry_kind?: string | null;
    geometry_source?: string | null;
    geometry_confidence?: number | null;
    label?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    notes?: string | null;
  } | null,
  comparison: {
    status?: string | null;
    spot_type?: string | null;
    observed_at?: string | null;
    derived_geometry_kind?: string | null;
    geometry_source?: string | null;
    geometry_confidence?: number | null;
    label?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    notes?: string | null;
  } | null,
): CleanPlaceAuditSnapshot {
  return {
    status: signalement?.status ?? "unknown",
    spotType: signalement?.spot_type ?? null,
    observedAt: signalement?.observed_at ?? null,
    geometryKind: signalement?.derived_geometry_kind ?? null,
    geometrySource: signalement?.geometry_source ?? null,
    geometryConfidence: signalement?.geometry_confidence ?? null,
    labelChanged: Boolean(
      signalement && comparison && signalement.label !== comparison.label,
    ),
    coordinatesChanged: Boolean(
      signalement &&
        comparison &&
        (signalement.latitude !== comparison.latitude ||
          signalement.longitude !== comparison.longitude),
    ),
    notesChanged: Boolean(
      signalement && comparison && signalement.notes !== comparison.notes,
    ),
  };
}
