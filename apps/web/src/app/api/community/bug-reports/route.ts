import { randomUUID } from "node:crypto";
import { auth } from"@clerk/nextjs/server";
import { NextResponse } from"next/server";
import { z } from"zod";
import {
 getCurrentUserActiveRole,
 getCurrentUserIdentity,
 requireAuthenticatedAccess,
} from"@/lib/authz";
import { appendAdminOperationAudit } from"@/lib/admin/audit/operation-audit";
import { unauthorizedJsonResponse } from"@/lib/http/auth-responses";
import {
 appendCommunityBugReport,
  appendIdempotentCommunityBugReport,
 buildCommunityBugReportHistoryCursor,
 clampCommunityBugReportsHistoryLimit,
 getCommunityBugReportById,
 listCommunityBugReportsForUser,
 parseCommunityBugReportHistoryCursor,
  updateCommunityBugReportStatusTransactional,
} from"@/lib/community/bug-reports-store";
import type { BugReportRecord } from "@/lib/community/bug-reports-store";
import type { PersonalFeedbackItem } from "@/lib/community/feedback-history-contract";
import { sendCreatorInboxEmail } from"@/lib/community/creator-inbox-email";
import { getSupabaseServerClient } from"@/lib/supabase/server";
import {
 reserveDiscussionMessageSlot,
 toDiscussionRateLimitErrorPayload,
} from"@/lib/community/discussion-rate-limit";
import { withServerRateLimit } from"@/lib/rate-limit/server";
import {
 parseJsonBodyWithSchema,
 rejectPublicFormAbuse,
} from"@/lib/security/validation";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { logWarning } from "@/lib/logging/failure-log";
import {
  FEEDBACK_PAGE_TARGETS_REVISION,
  resolveFeedbackPageTarget,
} from "@/lib/community/feedback-page-targets";

export const runtime ="nodejs";
// Justification Vercel: cet historique de feedback est authentifié, lié à l'utilisateur courant et doit relire l'état métier à chaque requête.
export const dynamic = "force-dynamic";

const payloadSchema = z.object({
 reportType: z.enum(["bug", "idea", "improvement", "collaboration"]),
 title: z.string().trim().min(4).max(160),
 description: z.string().trim().min(10).max(3000),
 pagePath: z.string().trim().min(1).max(240).optional().nullable(),
 contextPageId: z.string().trim().min(1).max(100).optional(),
 contextRevision: z.string().trim().min(1).max(80).optional(),
 submissionKey: z.string().uuid().optional(),
 source: z.enum(["discussion_form", "feedback_section", "feedback_discussion"]).optional(),
 honeypot: z.string().optional().default(""),
 submittedAt: z.number().int().positive().optional(),
});

const statusUpdateSchema = z.object({
 reportId: z.string().trim().min(1),
 status: z.enum(["open", "treated", "archived"]),
 reason: z.string().trim().min(5).max(500),
});

const historyQuerySchema = z.object({
 limit: z.coerce.number().int().min(1).max(5000).default(20),
 cursor: z.string().trim().min(1).optional(),
});

function projectPersonalFeedback(
 report: BugReportRecord,
): PersonalFeedbackItem {
 const contextPageId = resolveFeedbackPageTarget(report.contextPageId)?.pageId;
 return {
  id: report.id,
  ...(contextPageId ? { contextPageId } : {}),
  title: report.title,
  type: report.reportType,
  createdAt: report.createdAt,
  status: report.creatorState,
   qualificationStatus: report.qualificationStatus ?? "pending",
   qualificationReason: report.qualificationReason ?? null,
  qualificationDecidedByUserId: report.qualificationDecidedByUserId ?? null,
  description: report.description,
  trackingStatus: report.tracking?.status ?? "not_planned",
  trackingPublicSummary: report.tracking?.publicSummary ?? null,
  trackingReference: report.tracking?.reference ?? null,
  trackingShippedOn: report.tracking?.shippedOn ?? null,
 };
}

type BugReportAuditSnapshot = {
 status: "open" | "treated" | "archived" | "unknown";
 creatorState: "new" | "pending" | "responded" | "treated" | "archived" | "unknown";
};

function toBugReportAuditSnapshot(
 report: Awaited<ReturnType<typeof getCommunityBugReportById>>,
): BugReportAuditSnapshot {
 return report
 ? { status: report.status, creatorState: report.creatorState }
 : { status: "unknown", creatorState: "unknown" };
}

function expectedBugReportAuditSnapshot(
 status: "open" | "treated" | "archived",
): BugReportAuditSnapshot {
 return {
 status,
 creatorState: status === "open" ? "new" : status,
 };
}

function canonicalTargetUserId(value: unknown): string | undefined {
 if (typeof value !== "string") {
 return undefined;
 }
 const normalized = value.trim();
 return normalized && normalized !== "unknown" ? normalized : undefined;
}

type BugReportUpdateAuditContext = {
 operationId: string;
 actorUserId: string;
 targetId: string;
 reason: string;
};

type BugReportUpdateAuditDetails = {
 outcome: "success" | "error";
 stage?: "lookup" | "update";
 partialMutation?: boolean;
 previousValue: BugReportAuditSnapshot;
 newValue: BugReportAuditSnapshot;
 targetUserId?: string;
};

async function appendBugReportUpdateAudit(
 context: BugReportUpdateAuditContext,
 details: BugReportUpdateAuditDetails,
): Promise<void> {
 await appendAdminOperationAudit({
  operationId: context.operationId,
  at: new Date().toISOString(),
  actorUserId: context.actorUserId,
  operationType:"admin_operation",
  outcome: details.outcome,
  targetId: context.targetId,
  details: {
   operation:"update_bug_report_status",
   reason: context.reason,
   ...(details.targetUserId ? { targetUserId: details.targetUserId } : {}),
   previousValue: details.previousValue,
   newValue: details.newValue,
   ...(details.stage ? { stage: details.stage } : {}),
   ...(details.partialMutation === undefined
    ? {}
    : { partialMutation: details.partialMutation }),
  },
 });
}

async function notifyBugReportCreated(
 created: Awaited<ReturnType<typeof appendCommunityBugReport>>,
 userId: string,
 identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>,
): Promise<void> {
 try {
 const notificationLabel =
 parsedReportTypeLabel(created.reportType);
 await sendCreatorInboxEmail({
  actorUserId: userId,
  category: "feedback",
 subject: `[CleanMyMap] Nouveau feedback - ${notificationLabel}`,
 title: "Nouveau feedback reçu",
 intro: "Un questionnaire feedback vient d'arriver dans la file créateur.",
 lines: [
 { label:"Type", value: notificationLabel },
 { label:"Source", value: created.source },
 { label:"Auteur", value: identity?.displayName ?? userId },
 { label:"Email", value: identity?.email ?? "non communiqué" },
 { label:"Rôle", value: identity?.role ?? "non communiqué" },
 { label:"Page", value: created.pagePath ?? "non communiquée" },
 { label:"Titre", value: created.title },
 { label:"Statut", value: created.status },
 { label:"Contenu", value: created.description },
 ],
 footer: "Le retour est enregistré dans l'espace créateur avec la date et la source de soumission.",
 });
 } catch (error) {
 logWarning("CommunityBugReports", "Creator inbox notification failed", {
  reportId: created.id,
  reason: error instanceof Error ? error.message : String(error),
 });
 }
}

function parsedReportTypeLabel(
 reportType: "bug" | "idea" | "improvement" | "collaboration",
): string {
 return reportType === "bug"
 ? "Bug"
 : reportType === "improvement"
 ? "Amélioration"
 : reportType === "collaboration"
 ? "Collaboration"
 : "Idée";
}

export async function GET(request: Request) {
 // API_AUTHORIZATION_CONTRACT: the owner is resolved from the authenticated
 // Clerk session and is never accepted from query parameters.
 const access = await requireAuthenticatedAccess();
 if (!access.ok) return unauthorizedJsonResponse();

 const searchParams = Object.fromEntries(new URL(request.url).searchParams.entries());
 const parsed = historyQuerySchema.safeParse(searchParams);
 if (!parsed.success) {
  return validationErrorResponse(
   parsed.error.flatten().fieldErrors as Record<string, string[]>,
  );
 }

 const beforeCursor = parsed.data.cursor
  ? parseCommunityBugReportHistoryCursor(parsed.data.cursor)
  : null;
 if (parsed.data.cursor && !beforeCursor) {
  return validationErrorResponse({ cursor: ["Le curseur de pagination est invalide."] });
 }

 try {
  const page = await listCommunityBugReportsForUser({
   submittedByUserId: access.userId,
   limit: clampCommunityBugReportsHistoryLimit(parsed.data.limit),
   beforeCursor,
  });
  return NextResponse.json(
   {
    status: "ok",
    items: page.items.map(projectPersonalFeedback),
    nextCursor: page.nextCursor
     ? buildCommunityBugReportHistoryCursor(page.nextCursor)
     : null,
    hasMore: page.hasMore,
   },
   // Justification Vercel: la projection d'historique est privée et ne doit jamais être partagée ou servie depuis un cache périmé.
   { headers: { "Cache-Control": "private, no-store" } },
  );
 } catch (error) {
  return handleApiError(error, "GET /api/community/bug-reports");
 }
}

export async function POST(request: Request) {
 return withServerRateLimit(request, { limit: 4, window: 300 }, async () => {

 const { userId } = await auth();
 if (!userId) {
 return unauthorizedJsonResponse();
 }
 const identity = await getCurrentUserIdentity();

 const parsed = await parseJsonBodyWithSchema(request, payloadSchema);
 if (!parsed.ok) return parsed.response;

 const hasContextId = parsed.data.contextPageId !== undefined;
 const hasContextRevision = parsed.data.contextRevision !== undefined;
 if (hasContextId !== hasContextRevision) {
  return validationErrorResponse({ contextPageId: ["La cible contextualisée est incomplète."] });
 }
 const target = hasContextId
  ? resolveFeedbackPageTarget(parsed.data.contextPageId)
  : null;
 const submissionKey = parsed.data.submissionKey;
 if (hasContextId && !target) {
  return validationErrorResponse({ contextPageId: ["La page demandée n’est pas disponible."] });
 }
 if (target && parsed.data.contextRevision !== FEEDBACK_PAGE_TARGETS_REVISION) {
  return NextResponse.json({
   code: "context_changed",
   message: "La cible du retour a changé. Vérifiez la page affichée puis confirmez avant de renvoyer.",
   targetRevision: FEEDBACK_PAGE_TARGETS_REVISION,
   target,
  }, { status: 409 });
 }
 if (target && !parsed.data.submissionKey) {
  return validationErrorResponse({ submissionKey: ["Une clé d’envoi est requise pour un retour contextualisé."] });
 }

 const abuseResponse = rejectPublicFormAbuse(parsed.data);
 if (abuseResponse) return abuseResponse;

 const supabase = getSupabaseServerClient(true);
 const quota = await reserveDiscussionMessageSlot(supabase, {
 userId,
 channel:"bug_report",
 });
 if (!quota.allowed) {
 return NextResponse.json(toDiscussionRateLimitErrorPayload(quota), {
 status: 429,
 });
 }

 const input = {
  reportType: parsed.data.reportType,
  title: parsed.data.title,
  description: parsed.data.description,
  pagePath: target
   ? `${target.route}#${parsed.data.reportType}`
   : parsed.data.pagePath ?? null,
  contextPageId: target?.pageId ?? null,
  contextRevision: target ? FEEDBACK_PAGE_TARGETS_REVISION : null,
  ...(target ? { submissionKey: parsed.data.submissionKey ?? null } : {}),
  source: parsed.data.source,
  submittedByDisplayName: identity?.displayName ?? userId,
  submittedByEmail: identity?.email ?? null,
  submittedByRole: identity?.role ?? null,
 };
 const result = target && submissionKey
  ? await appendIdempotentCommunityBugReport({
     submittedByUserId: userId,
     input: { ...input, submissionKey },
    })
  : { record: await appendCommunityBugReport({ submittedByUserId: userId, input }), created: true };

 if (result.created) await notifyBugReportCreated(result.record, userId, identity);

 return NextResponse.json(
  {
   status: result.created ? "queued" : "already_submitted",
   requestId: result.record.id,
   item: result.record,
  },
  { status: result.created ? 201 : 200 },
 );
 });
}

export async function PATCH(request: Request) {
 // API_AUTHORIZATION_CONTRACT: appendAdminOperationAudit is called by the
 // local status-audit owner below; the handler keeps its role guard visible.
 const role = await getCurrentUserActiveRole().catch(() => "anonymous");
 if (role !== "max") {
 return NextResponse.json({ error:"Forbidden" }, { status: 403 });
 }
 const identity = await getCurrentUserIdentity();
 if (!identity) {
 return unauthorizedJsonResponse();
 }

 const parsed = await parseJsonBodyWithSchema(request, statusUpdateSchema);
 if (!parsed.ok) return parsed.response;

 const reason = parsed.data.reason;
  const operationId = `feedback-status-${randomUUID()}`;
 const auditContext: BugReportUpdateAuditContext = {
  operationId,
  actorUserId: identity.userId,
  targetId: parsed.data.reportId,
  reason,
 };
 let current;
 try {
 current = await getCommunityBugReportById(parsed.data.reportId);
 } catch {
 await appendBugReportUpdateAudit(auditContext, {
  outcome:"error",
  stage:"lookup",
  partialMutation:false,
  previousValue: toBugReportAuditSnapshot(null),
  newValue: expectedBugReportAuditSnapshot(parsed.data.status),
 });
 return NextResponse.json({ error:"Unable to load report" }, { status: 500 });
 }

 if (!current) {
 await appendBugReportUpdateAudit(auditContext, {
  outcome:"error",
  stage:"lookup",
  partialMutation:false,
  previousValue: toBugReportAuditSnapshot(null),
  newValue: expectedBugReportAuditSnapshot(parsed.data.status),
 });
 return NextResponse.json({ error:"Report not found" }, { status: 404 });
 }

 const previousValue = toBugReportAuditSnapshot(current);
 const newValue = expectedBugReportAuditSnapshot(parsed.data.status);
 const targetUserId = canonicalTargetUserId(current.submittedByUserId);
  let mutationResult: Awaited<
   ReturnType<typeof updateCommunityBugReportStatusTransactional>
  >;
 try {
  mutationResult = await updateCommunityBugReportStatusTransactional({
  reportId: parsed.data.reportId,
  status: parsed.data.status,
   reason,
  actorUserId: identity.userId,
  operationId,
  expectedStatus: current.status,
  expectedCreatorState: current.creatorState,
  });
 } catch {
 await appendBugReportUpdateAudit(auditContext, {
  outcome:"error",
  targetUserId,
  previousValue,
  newValue,
  stage:"update",
  partialMutation:false,
 });
 return NextResponse.json({ error:"Unable to update report" }, { status: 500 });
 }

  if (mutationResult.status === "conflict") {
  return NextResponse.json(
   { error:"Feedback state changed concurrently." },
   { status: 409 },
  );
 }

  if (mutationResult.status === "not_found" || !mutationResult.record) {
  return NextResponse.json({ error:"Report not found" }, { status: 404 });
  }

  return NextResponse.json({ status:"ok", item: mutationResult.record });
}
