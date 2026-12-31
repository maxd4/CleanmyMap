import { clerkClient, reverificationErrorResponse } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { confirmAccountErasureConfirmation } from "@/lib/account-erasure/confirmation";
import { resolveAccountErasureActor } from "@/lib/account-erasure/request-access";
import { sendCreatorInboxEmail } from "@/lib/community/creator-inbox-email";
import { appendContactRequest, updateContactRequestStatus } from "@/lib/contact/contact-requests-store";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { logWarning } from "@/lib/logging/failure-log";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { parseJsonBodyWithSchema } from "@/lib/security/validation";

export const runtime = "nodejs";

const requestSchema = z.object({
  confirmation: z.enum(["SUPPRIMER MON COMPTE", "DELETE MY ACCOUNT"]),
  token: z.string().min(40).max(64).regex(/^[A-Za-z0-9_-]+$/u),
}).strict();

export async function POST(request: Request) {
  const access = await resolveAccountErasureActor(request);
  if (!access.ok) return access.response;
  const rateLimitResponse = await enforceServerRateLimitForAuthenticatedUser(request, access.actor.userId, { limit: 3, window: 3600 });
  if (rateLimitResponse) return rateLimitResponse;
  if (!access.actor.recentlyReverified) return reverificationErrorResponse("strict");

  const parsed = await parseJsonBodyWithSchema(request, requestSchema);
  if (!parsed.ok) return validationErrorResponse({ confirmation: ["Confirmation invalide ou expirée."] });

  try {
    const client = await clerkClient();
    const user = await client.users.getUser(access.actor.userId);
    const verifiedEmails = user.emailAddresses.filter((address) => address.verification?.status === "verified");
    const email = verifiedEmails.find((address) => address.id === user.primaryEmailAddressId)?.emailAddress ?? verifiedEmails[0]?.emailAddress;
    if (!email) return NextResponse.json({ error: "Une adresse email vérifiée est requise pour traiter cette demande." }, { status: 422 });

    const result = await confirmAccountErasureConfirmation({
      userClerkId: access.actor.userId,
      sessionId: access.actor.sessionId,
      token: parsed.data.token,
      source: access.actor.source,
    });

    if (!result.created) {
      return NextResponse.json({
        status: "queued",
        requestId: result.requestId,
        notificationStatus: "not_retried",
        deletionProcessed: false,
        message: "La demande était déjà enregistrée. Son traitement doit encore être confirmé séparément.",
// Justification: keep this private response out of shared cache.
      }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }

    let notificationStatus: "sent" | "failed" = "failed";
    try {
      const contact = await appendContactRequest({
        submittedByUserId: access.actor.userId,
        input: {
          submittedByEmail: email.trim().toLowerCase(),
          requestType: "erasure",
          subject: "Demande de suppression du compte",
          message: `Demande d’effacement ${result.requestId} authentifiée et enregistrée. La suppression n’est pas automatique et reste à traiter séparément.`,
          pagePath: "/reglages",
        },
      });
      await sendCreatorInboxEmail({
        actorUserId: access.actor.userId,
        category: "erasure_rgpd",
        subject: `[CleanMyMap] Demande d'effacement ${result.requestId}`,
        title: "Demande de suppression de compte",
        intro: "Une demande authentifiée de suppression de compte doit être traitée.",
        lines: [
          { label: "Identifiant de demande", value: result.requestId },
          { label: "Email de suivi", value: email.trim().toLowerCase() },
          { label: "Page d’origine", value: "/reglages" },
        ],
        footer: "Demande enregistrée. Aucune suppression automatique n’a été effectuée.",
        replyTo: email.trim().toLowerCase(),
      });
      await updateContactRequestStatus({ requestId: contact.id, status: "sent" });
      notificationStatus = "sent";
    } catch (error) {
      const reason = error instanceof Error ? error.message : "notification_failed";
      logWarning("Account deletion", "Notification failed", { requestId: result.requestId, reason });
    }

    return NextResponse.json({
      status: "queued",
      requestId: result.requestId,
      notificationStatus,
      deletionProcessed: false,
      message: notificationStatus === "sent"
        ? "Demande enregistrée. La suppression n’a pas été effectuée et doit être traitée séparément."
        : "Demande enregistrée. La notification a échoué et un traitement manuel est nécessaire. Aucune suppression n’a été effectuée.",
// Justification: keep this private response out of shared cache.
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error, "POST /api/account/deletion-request/confirm");
  }
}
