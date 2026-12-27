import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { previewRosterFile } from "./preparation";
import type { SpogomiDivisionType, SpogomiEventMode, SpogomiRosterColumnMapping, SpogomiRosterPreview } from "../types";
import type { SpogomiRosterPreviewOptions } from "./preparation-import";
import { hasProtectedSpogomiHumanDecision, isCancelledCachanTicket, readCachanCommercialWithdrawalProofs, reconcileCachanTicketRows } from "../ticket-reconciliation";
import { isCancelledCachanTicketStatus } from "../ticket-status";
import { verifyImportedRosterCompleteness, verifyImportedRosterSelection } from "./import-completeness";
import { assertSelectedImportRowsAllowed, importMappingMatches, selectImportRows } from "./preparation-import-selection";
export { verifyImportedRosterCompleteness, verifyImportedRosterSelection } from "./import-completeness";
export {
  SpogomiCompositionProtectionError,
  createSpogomiManualPlace,
  createSpogomiTeam,
  lockSpogomiTeams,
  moveParticipantToTeam,
  updateSpogomiParticipantPrivateLabel,
} from "./composition-mutation-service";
export { createSpogomiEvent } from "./preparation-creation-service";
export { attachOfficialGpx, buildManualRouteInput, upsertPlannedRoute } from "./preparation-route-service";
export { updateSpogomiEvent } from "./preparation-event-service";
export { loadSpogomiRegistrationReadiness, openSpogomiRegistration, updateSpogomiRegistrationPolicy } from "./registration-readiness-service";
export { canManageEvent, loadSpogomiEventForOrganizer, loadSpogomiEventBySlugForOrganizer, loadSpogomiEventBySlugForCurrentOrganizer, SPOGOMI_ORGANIZER_EVENT_SELECT } from "./preparation-event-access";

export type EventRow = {
  id: string;
  action_id: string;
  created_by_clerk_id: string;
  name: string;
  location_label: string;
  mode: SpogomiEventMode;
  state: string;
  starts_at: string;
  ends_at: string | null;
  official_timezone: string;
  team_size_config: { casual?: { minMembers?: number | null; maxMembers?: number | null } };
  creation_state: string;
  event_slug: string | null;
  public_visibility: "private" | "published";
  public_results_visibility: "hidden" | "provisional" | "certified";
  composition_revision?: number;
};

export type SpogomiDivisionContext = { id: string; division_type: SpogomiDivisionType };

const IMPORT_LEASE_MS = 2 * 60 * 1000;

type RosterImport = Record<string, unknown> & {
  id: string;
  status: string;
  source_row_count: number;
  column_mapping: SpogomiRosterColumnMapping;
  processing_token: string | null;
  processing_started_at: string | null;
  source_proof_status?: "pending" | "complete" | "legacy_unavailable" | "incomplete";
};

type ConfirmRosterImportParams = {
  supabase: SupabaseClient;
  event: EventRow;
  userId: string;
  file: File;
  mapping?: SpogomiRosterColumnMapping;
  importOptions?: Pick<SpogomiRosterPreviewOptions, "sheetName" | "headerRow">;
  acceptedRowNumbers?: number[];
  divisionId?: string;
};

function assertImportMappingMatches(imported: RosterImport, preview: SpogomiRosterPreview): void {
  if (!importMappingMatches(imported.column_mapping ?? {}, preview)) throw conflict("le même fichier a déjà été présenté avec une autre correspondance de colonnes.");
}

async function reserveRosterImport(params: {
  supabase: SupabaseClient;
  event: EventRow;
  userId: string;
  preview: SpogomiRosterPreview;
  eligibleRows: SpogomiRosterPreview["rows"];
  token: string;
  divisionId?: string;
}): Promise<{ imported: RosterImport; ownsInitialReservation: boolean }> {
  const { supabase, event, userId, preview, eligibleRows, token, divisionId } = params;
  const imported = await findRosterImport(supabase, event.id, preview.contentHash, divisionId);
  if (imported) assertImportMappingMatches(imported, preview);
  if (imported) return { imported, ownsInitialReservation: false };
  const created = await supabase.from("spogomi_roster_imports").insert({
    event_id: event.id,
    ...(divisionId ? { division_id: divisionId } : {}),
    content_sha256: preview.contentHash,
    import_key: preview.importKey,
    file_name: preview.fileName,
    format: preview.format,
    column_mapping: { ...preview.mapping, __sheetName: preview.sheetName, __headerRow: String(preview.headerRow) },
    source_row_count: eligibleRows.length,
    imported_by_clerk_id: userId,
    status: "processing",
    processing_token: token,
    processing_started_at: new Date().toISOString(),
  }).select("*").maybeSingle();
  if (!created.error && created.data) return { imported: created.data as RosterImport, ownsInitialReservation: true };
  if (created.error?.code === "23505") {
    const raced = await findRosterImport(supabase, event.id, preview.contentHash, divisionId, true);
    if (!raced) throw conflict("l'import n'a pas pu être réservé.");
    assertImportMappingMatches(raced, preview);
    return { imported: raced, ownsInitialReservation: false };
  }
  if (created.error) throw created.error;
  throw conflict("l'import n'a pas pu être réservé.");
}

async function findRosterImport(supabase: SupabaseClient, eventId: string, contentHash: string, divisionId?: string, requireSingle = false): Promise<RosterImport | null> {
  let query = supabase.from("spogomi_roster_imports").select("*").eq("event_id", eventId).eq("content_sha256", contentHash);
  if (divisionId) query = query.eq("division_id", divisionId);
  const result = await (requireSingle ? query.single() : query.maybeSingle());
  if (result.error) throw result.error;
  return result.data as RosterImport | null;
}

async function claimRosterImport(params: { supabase: SupabaseClient; imported: RosterImport; preview: SpogomiRosterPreview; eligibleRows: SpogomiRosterPreview["rows"]; token: string; ownsInitialReservation: boolean }): Promise<void> {
  const { supabase, imported, preview, eligibleRows, token, ownsInitialReservation } = params;
  const activeSince = imported.processing_started_at ? Date.parse(imported.processing_started_at) : 0;
  if (imported.processing_token && imported.processing_token !== token && activeSince > Date.now() - IMPORT_LEASE_MS) throw conflict("un import est déjà en cours pour ce fichier.");
  if (ownsInitialReservation) return;
  const claimed = await supabase.from("spogomi_roster_imports").update({ status: "processing", processing_token: token, processing_started_at: new Date().toISOString(), source_row_count: eligibleRows.length, column_mapping: { ...preview.mapping, __sheetName: preview.sheetName, __headerRow: String(preview.headerRow) }, file_name: preview.fileName, format: preview.format }).eq("id", imported.id).or(`processing_token.is.null,processing_started_at.is.null,processing_started_at.lt.${new Date(Date.now() - IMPORT_LEASE_MS).toISOString()}`).select("id").maybeSingle();
  if (claimed.error) throw claimed.error;
  if (!claimed.data) throw conflict("un import concurrent est déjà en cours pour ce fichier.");
}

function participantRowsForImport(preview: SpogomiRosterPreview, eventId: string, importId: string, selectedRows: SpogomiRosterPreview["rows"], divisionId?: string) {
  return selectedRows.map((row) => ({
    event_id: eventId,
    ...(divisionId ? { division_id: divisionId } : {}),
    roster_import_id: importId,
    source_row_number: row.rowNumber,
    source_row_id: row.sourceRowId,
    source_fingerprint: row.sourceFingerprint,
    group_preference: row.groupPreference,
    external_reference: row.externalReference ?? row.sourceRowId,
    order_reference: row.orderReference,
    order_alternative_reference: row.orderAlternativeReference,
    source_system: row.sourceSystem,
    ticket_status: row.ticketStatus,
    ticket_deleted: row.ticketDeleted,
    identity_status: preview.sourceSystem === "cachan_ticketing" ? "unknown" : row.name ? "identified" : "unknown",
    display_name: row.name,
    registration_status: isCancelledCachanTicket(row.ticketStatus, row.ticketDeleted) ? "withdrawn" : "registered",
    attendance_status: "unknown",
    account_link_status: "unlinked",
  }));
}

async function persistConfirmedRosterImport(params: {
  supabase: SupabaseClient;
  event: EventRow;
  preview: SpogomiRosterPreview;
  reservedImport: RosterImport;
  selectedRows: SpogomiRosterPreview["rows"];
  eligibleRows: SpogomiRosterPreview["rows"];
  participantRows: ReturnType<typeof participantRowsForImport>;
  token: string;
  divisionId?: string;
}): Promise<{ importId: string; importedRows: number; alreadyImported: boolean }> {
  const { supabase, event, preview, reservedImport, selectedRows, eligibleRows, participantRows, token, divisionId } = params;
  try {
    await persistRosterRows({ supabase, event, preview, reservedImport, selectedRows, participantRows });
    const sourceIsCachan = preview.sourceSystem === "cachan_ticketing";
    const selected = await verifyImportedRosterSelection(supabase, event.id, reservedImport.id, selectedRows, selectedRows.length, sourceIsCachan, divisionId);
    if (!selected) throw conflict("l'import n'a pas produit toutes les lignes attendues.");
    const completeProof = await verifyImportedRosterCompleteness(supabase, event.id, reservedImport.id, eligibleRows, eligibleRows.length, sourceIsCachan, divisionId);
    await finalizeRosterImport(supabase, reservedImport.id, token, completeProof);
    return { importId: reservedImport.id, importedRows: participantRows.length, alreadyImported: false };
  } catch (error) {
    await supabase.from("spogomi_roster_imports").update({ status: "failed_recoverable", processing_token: null, processing_started_at: null }).eq("id", reservedImport.id).eq("processing_token", token);
    throw error instanceof Error && error.message.startsWith("Conflict:") ? error : new Error("Conflict: import non finalisé, reprise possible avec le même fichier et la même correspondance.");
  }
}

async function persistRosterRows(params: {
  supabase: SupabaseClient;
  event: EventRow;
  preview: SpogomiRosterPreview;
  reservedImport: RosterImport;
  selectedRows: SpogomiRosterPreview["rows"];
  participantRows: ReturnType<typeof participantRowsForImport>;
}): Promise<void> {
  if (params.preview.sourceSystem === "cachan_ticketing") {
    const reconciliation = await reconcileCachanTicketRows({ supabase: params.supabase, eventId: params.event.id, rosterImport: params.reservedImport, rows: params.selectedRows });
    if (reconciliation.conflictRows.length) throw conflict(`les lignes ${reconciliation.conflictRows.join(", ")} nécessitent une résolution organisateur avant confirmation.`);
    return;
  }
  const inserted = await params.supabase.from("spogomi_participants").upsert(params.participantRows, { onConflict: "event_id,roster_import_id,source_row_number", ignoreDuplicates: false });
  if (inserted.error) throw inserted.error;
}

async function finalizeRosterImport(supabase: SupabaseClient, importId: string, token: string, completeProof: boolean): Promise<void> {
  const confirmed = await supabase.from("spogomi_roster_imports").update({ status: "confirmed", source_proof_status: completeProof ? "complete" : "incomplete", processing_token: null, processing_started_at: null }).eq("id", importId).eq("processing_token", token).select("id").maybeSingle();
  if (confirmed.error) throw confirmed.error;
  if (!confirmed.data) throw conflict("la confirmation de l'import a été reprise par une autre opération.");
}

function conflict(message: string): Error {
  return new Error(`Conflict: ${message}`);
}


type CachanPreviewContext = Awaited<ReturnType<typeof loadCachanPreviewContext>>;

function cachanRowChanged(current: ExistingCachanParticipant, row: SpogomiRosterPreview["rows"][number]): boolean {
  return current.order_reference !== row.orderReference || current.order_alternative_reference !== row.orderAlternativeReference || current.ticket_status !== row.ticketStatus || Boolean(current.ticket_deleted) !== row.ticketDeleted || (current.display_name ?? null) !== row.name;
}

function cachanCancellationChanged(current: ExistingCachanParticipant, row: SpogomiRosterPreview["rows"][number]): boolean {
  return Boolean(current.ticket_deleted) !== row.ticketDeleted || isCancelledCachanTicketStatus(current.ticket_status) !== isCancelledCachanTicketStatus(row.ticketStatus);
}

function cachanRowHasProtectedConflict(current: ExistingCachanParticipant, row: SpogomiRosterPreview["rows"][number], context: CachanPreviewContext): boolean {
  const hasHumanDecision = hasProtectedSpogomiHumanDecision({ attendanceStatus: current.attendance_status, accountLinkStatus: current.account_link_status, clerkId: current.clerk_id, identityStatus: current.identity_status, teamId: current.team_id, registrationStatus: current.registration_status, sourceWithdrawalProven: context.sourceWithdrawalIds.has(String(current.id)) });
  return (cachanCancellationChanged(current, row) && hasHumanDecision) || context.protectedCancellationIds.has(String(current.id));
}

function classifyCachanPreviewRow(row: SpogomiRosterPreview["rows"][number], context: CachanPreviewContext, errorsByRow: Set<number>) {
  if (errorsByRow.has(row.rowNumber)) return { effect: "excluded" as const, changed: false, conflict: false };
  const current = row.externalReference ? context.byReference.get(row.externalReference) : undefined;
  if (!current) return { effect: "created" as const, changed: false, conflict: false };
  const changed = cachanRowChanged(current, row);
  const conflictDetected = cachanRowHasProtectedConflict(current, row, context);
  return { effect: conflictDetected ? "conflict" as const : changed ? "changed" as const : "unchanged" as const, changed, conflict: conflictDetected };
}

function previewNonCachanChanges(preview: SpogomiRosterPreview): SpogomiRosterPreview {
  const errorsByRow = new Set(preview.errors.map((error) => error.rowNumber));
  const rowEffects: NonNullable<SpogomiRosterPreview["rowEffects"]> = Object.fromEntries(preview.rows.map((row) => [String(row.rowNumber), errorsByRow.has(row.rowNumber) ? "excluded" : "created"]));
  return { ...preview, rowEffects, importSummary: { created: preview.rows.filter((row) => !errorsByRow.has(row.rowNumber)).length, unchanged: 0, changed: 0, conflicts: preview.errors.length, excluded: preview.ignoredRowNumbers.length } };
}

type ExistingCachanParticipant = {
  id: string;
  external_reference: string | null;
  order_reference: string | null;
  order_alternative_reference: string | null;
  ticket_status: string | null;
  ticket_deleted: boolean | null;
  display_name: string | null;
  identity_status: string | null;
  attendance_status: string | null;
  account_link_status: string | null;
  clerk_id: string | null;
  team_id: string | null;
  registration_status: string | null;
};

async function loadCachanPreviewContext(supabase: SupabaseClient, event: EventRow, preview: SpogomiRosterPreview, references: string[], divisionId?: string) {
  const existingQuery = supabase.from("spogomi_participants")
    .select("id, external_reference, source_system, order_reference, order_alternative_reference, ticket_status, ticket_deleted, display_name, identity_status, attendance_status, account_link_status, clerk_id, team_id, registration_status")
    .eq("event_id", event.id)
    .eq("source_system", preview.sourceSystem)
    .in("external_reference", references);
  const existing = await (divisionId ? existingQuery.eq("division_id", divisionId) : existingQuery);
  if (existing.error) throw existing.error;
  const byReference = new Map((existing.data as ExistingCachanParticipant[] ?? []).map((row) => [String(row.external_reference), row]));
  const existingParticipantIds = [...byReference.values()].map((row) => String(row.id));
  const protectedCancellations = existingParticipantIds.length
    ? await supabase.from("spogomi_roster_import_changes")
      .select("participant_id")
      .eq("event_id", event.id)
      .in("change_kind", ["ticket_cancellation_conflict", "ticket_composition_lock_conflict"])
      .in("participant_id", existingParticipantIds)
    : { data: [], error: null };
  if (protectedCancellations.error) throw protectedCancellations.error;
  const protectedCancellationIds = new Set((protectedCancellations.data ?? []).map((row) => String(row.participant_id)));
  const sourceWithdrawalIds = await readCachanCommercialWithdrawalProofs({
    supabase,
    eventId: event.id,
    participants: [...byReference.values()].map((row) => ({ id: String(row.id), ticket_status: row.ticket_status, ticket_deleted: Boolean(row.ticket_deleted) })),
  });
  return { byReference, protectedCancellationIds, sourceWithdrawalIds };
}

function classifyCachanPreviewRows(
  preview: SpogomiRosterPreview,
  context: Awaited<ReturnType<typeof loadCachanPreviewContext>>,
) {
  const changedRowNumbers: number[] = [];
  const conflictRowNumbers: number[] = [];
  const errorsByRow = new Set(preview.errors.map((error) => error.rowNumber));
  const rowEffects: Record<string, "created" | "unchanged" | "changed" | "conflict" | "excluded"> = {};
  let unchanged = 0;
  let created = 0;
  for (const row of preview.rows) {
    const classification = classifyCachanPreviewRow(row, context, errorsByRow);
    rowEffects[String(row.rowNumber)] = classification.effect;
    if (classification.effect === "excluded") continue;
    if (classification.effect === "created") { created += 1; continue; }
    if (classification.changed) changedRowNumbers.push(row.rowNumber);
    else unchanged += 1;
    if (classification.conflict) conflictRowNumbers.push(row.rowNumber);
  }
  const conflicts = preview.errors.filter((error) => error.code === "ticket_reference_collision" || error.code === "ambiguous_identifier" || error.code === "ambiguous_mapping").length + conflictRowNumbers.length;
  return { changedRowNumbers, conflictRowNumbers, rowEffects, importSummary: { created, unchanged, changed: changedRowNumbers.length, conflicts, excluded: preview.ignoredRowNumbers.length } };
}

export async function previewRosterImportChanges(
  supabase: SupabaseClient,
  event: EventRow,
  preview: SpogomiRosterPreview,
  divisionId?: string,
): Promise<SpogomiRosterPreview> {
  if (preview.sourceSystem !== "cachan_ticketing") return previewNonCachanChanges(preview);
  const references = preview.rows.map((row) => row.externalReference).filter((reference): reference is string => Boolean(reference));
  if (!references.length) return { ...preview, rowEffects: {}, importSummary: { created: 0, unchanged: 0, changed: 0, conflicts: preview.errors.length, excluded: preview.ignoredRowNumbers.length } };
  if (event.mode === "mixed" && !divisionId) throw new Error("Validation: une division explicite est requise pour prévisualiser un événement mixte.");
  const context = await loadCachanPreviewContext(supabase, event, preview, references, divisionId);
  return { ...preview, ...classifyCachanPreviewRows(preview, context) };
}

export async function confirmRosterImport(params: ConfirmRosterImportParams) {
  const { supabase, event, userId } = params;
  if (event.mode === "mixed" && !params.divisionId) throw new Error("Validation: une division explicite est requise pour importer un événement mixte.");
  const preview = await previewRosterImportChanges(supabase, event, await previewRosterFile(params.file, params.importOptions ? { mapping: params.mapping, ...params.importOptions } : params.mapping), params.divisionId);
  if (preview.requiresExplicitSelection) throw new Error("Validation: sélectionnez explicitement la feuille et les correspondances ambiguës avant confirmation.");
  const { eligibleRows, selectedRows } = selectImportRows(preview, params.acceptedRowNumbers);
  assertSelectedImportRowsAllowed(preview, selectedRows);
  const token = randomUUID();
  const { imported: reservedImport, ownsInitialReservation } = await reserveRosterImport({ supabase, event, userId, preview, eligibleRows, token, divisionId: params.divisionId });
  const allowsPartialProof = reservedImport.source_proof_status === "incomplete";
  if (reservedImport.status === "confirmed") {
    const selectedAlreadyImported = await verifyImportedRosterSelection(supabase, event.id, reservedImport.id, selectedRows, selectedRows.length, preview.sourceSystem === "cachan_ticketing", params.divisionId);
    if (selectedAlreadyImported) return { importId: reservedImport.id, importedRows: selectedRows.length, alreadyImported: true };
    if (!allowsPartialProof) throw conflict("l'import confirmé est incomplet et doit être repris.");
  }
  await claimRosterImport({ supabase, imported: reservedImport, preview, eligibleRows, token, ownsInitialReservation });
  const participantRows = participantRowsForImport(preview, event.id, reservedImport.id, selectedRows, params.divisionId);
  return persistConfirmedRosterImport({ supabase, event, preview, reservedImport, selectedRows, eligibleRows, participantRows, token, divisionId: params.divisionId });
}

export function hashRosterPreview(preview: SpogomiRosterPreview): string {
  return createHash("sha256").update(JSON.stringify({ contentHash: preview.contentHash, mapping: preview.mapping, rows: preview.rows })).digest("hex");
}

export { autoComposeTeams, confirmSpogomiTeams, previewSpogomiTeams } from "./team-composition-workflow-service";
export type { SpogomiTeamCompositionPreview } from "./team-composition-workflow-service";
