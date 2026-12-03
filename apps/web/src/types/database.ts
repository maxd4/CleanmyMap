import type {
  ActionAccessMode,
  ActionGeometrySource,
  ActionPhase,
  ActionPreparationData,
} from "@/lib/actions/types";
import type { CommunityEventLocationSource } from "@/lib/community/event-location";
import type { OrganizerType } from "@/lib/actions/organizer-type";
import type { ActionContext, ActionContextSource } from "@/lib/actions/action-context";

/**
 * Raw Row Types from Supabase (matching database schema)
 */

export type CommunityEventRow = {
  id: string;
  created_at: string;
  organizer_clerk_id: string;
  title: string;
  event_date: string;
  location_label: string;
  latitude: number | null;
  longitude: number | null;
  location_source: CommunityEventLocationSource | null;
  description: string | null;
};
export type ActionParticipantRow = {
  id: string;
  created_at: string;
  updated_at?: string;
  action_id: string;
  user_id: string;
  joined_at: string;
  participation_status: "pending" | "confirmed" | "cancelled";
  participation_source:
    | "group_form"
    | "manual_add"
    | "admin"
    | "admin_override"
    | "import"
    | "action_creator"
    | "action_organizer"
    | "post_action_claim";
  attendance_entry_id?: string | null;
  attendance_claim_reviewed_by_clerk_id?: string | null;
  individual_waste_kg?: number | null;
  collection_status?: "collected" | "not_collected" | null;
  individual_waste_condition?: "sec" | "humide" | "mouille" | null;
  individual_waste_measurement_method?: string | null;
  individual_waste_normalization_version?: string | null;
  individual_cigarette_butts_count?: number | null;
  individual_cigarette_butts_mass_kg?: number | null;
  individual_cigarette_butts_condition?: "propre" | "humide" | "mouille" | null;
  individual_cigarette_butts_provenance?: "counted" | "measured" | "derived" | null;
  individual_cigarette_butts_conversion_version?: string | null;
  individual_cigarette_butts_lots?: unknown | null;
  individual_impact_measured_by?: string | null;
  individual_impact_measured_at?: string | null;
};

export type ActionRegistrationRow = {
  id: string;
  created_at: string;
  updated_at: string;
  action_id: string;
  user_id: string;
  registered_at: string;
  registration_status: "pending" | "confirmed" | "cancelled";
  registration_source:
    | "group_form"
    | "manual_add"
    | "admin"
    | "admin_override"
    | "import"
    | "invite_link";
  registration_cancellation_reason?:
    | "recipient_rejected"
    | "organizer_withdrawn"
    | "accepted_cancelled"
    | null;
  manual_invitation_version?: number;
};

export type ActionAttendanceEntryRow = {
  id: string;
  action_id: string;
  display_label: string;
  clerk_user_id: string | null;
  provenance: "confirmed_registration" | "organizer_entry" | "organizer_link" | "member_claim" | "planned_slot";
  attendance_status: "unknown" | "present" | "absent";
  observed_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  updated_by: string;
  revision: number;
  planning_structure_key: string | null;
  planning_slot_ordinal: number | null;
  is_planned_slot: boolean;
  demographic_category?: string | null;
  demographic_category_source?: "forecast_default" | "organizer" | "account_preference" | null;
  field_role_codes?: string[];
  deleted_at: string | null;
  deleted_by: string | null;
};

export type ActionParticipantVisibilityConsentRow = {
  action_id: string;
  user_id: string;
  consented_at: string | null;
  revoked_at: string | null;
  age_eligible: boolean;
  updated_at: string;
};

export type ActionAttendanceTeamRow = {
  id: string;
  action_id: string;
  name: string;
  normalized_name: string;
  planning_structure_key?: string | null;
  planning_team_ordinal?: number | null;
  leader_entry_id: string | null;
  revision: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};

export type ActionAttendanceTeamMembershipRow = {
  action_id: string;
  entry_id: string;
  team_id: string;
  is_leader: boolean;
  revision: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};

export type ActionAttendanceTeamSnapshot = ActionAttendanceTeamRow & {
  member_entry_ids: string[];
  leader_entry_ids: string[];
};

export type ActionBuddyAvailabilityRow = {
  action_id: string;
  mentor_user_id: string;
  created_at: string;
  updated_at: string;
};

export type ActionBuddyRequestRow = {
  id: string;
  action_id: string;
  requester_user_id: string;
  status: "open" | "matched" | "cancelled";
  matched_mentor_user_id: string | null;
  created_at: string;
  updated_at: string;
  matched_at: string | null;
};

export type ActionBuddyProposalRow = {
  id: string;
  request_id: string;
  mentor_user_id: string;
  status: "pending" | "accepted" | "declined" | "withdrawn";
  created_at: string;
  resolved_at: string | null;
};

export type ActionRow = {
  id: string;
  created_at: string;
  updated_at?: string;
  created_by_clerk_id: string;
  client_request_id?: string | null;
  client_request_fingerprint?: string | null;
  data_provenance?: "unknown" | "real" | "test";
  actor_name: string | null;
  organizer_type?: OrganizerType | null;
  organizer_id?: string | null;
  organizer_name?: string | null;
  action_context?: ActionContext | null;
  action_context_source?: ActionContextSource | null;
  school_context_confirmed?: boolean | null;
  school_context_confirmed_at?: string | null;
  school_context_confirmed_by_clerk_id?: string | null;
  action_date: string;
  location_label: string;
  department_code?: string | null;
  department_name?: string | null;
  latitude: number | null;
  longitude: number | null;
  derived_geometry_kind: "point" | "polyline" | "polygon" | "multiline" | null;
  derived_geometry_geojson: string | null;
  geometry_confidence: number | null;
  waste_kg: number | null;
  territorial_legend_attribution?: Record<string, unknown> | null;
  cigarette_butts: number | null;
  volunteers_count: number | null;
  collectors_count?: number | null;
  children_count?: number | null;
  adult_count?: number | null;
  retired_count?: number | null;
  duration_minutes: number;
  event_start_time?: string | null;
  event_end_time?: string | null;
  /** IANA timezone for the action's local wall-clock fields. Legacy rows default to Europe/Paris. */
  action_timezone?: string | null;
  /** Canonical UTC instants derived from action_date and local event times. */
  event_start_at?: string | null;
  event_end_at?: string | null;
  notes: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  review_state?:
    | "not_required"
    | "draft"
    | "pending_review"
    | "approved"
    | "rejected";
  review_submitted_at?: string | null;
  review_decided_at?: string | null;
  review_decided_by_clerk_id?: string | null;
  review_reason?: string | null;
  review_operation_id?: string | null;
  cancelled_at?: string | null;
  cancelled_by_clerk_id?: string | null;
  cancellation_reason?:
    | "weather"
    | "organizer_unavailable"
    | "authorization_logistics"
    | "insufficient_participants"
    | "moved"
    | "other"
    | null;
  cancelled_from_status?: "pending" | "approved" | null;
  published_at?: string | null;
  public_visibility_started_at?: string | null;
  results_published_at?: string | null;
  moderation_visibility?: "visible" | "hidden";
  access_mode?: ActionAccessMode;
  hidden_at?: string | null;
  hidden_by_clerk_id?: string | null;
  hidden_reason?: string | null;
  action_phase: ActionPhase;
  preparation_data: ActionPreparationData;
  geometry_source?: ActionGeometrySource | null;
};
