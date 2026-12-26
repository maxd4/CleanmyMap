import { randomUUID } from "node:crypto";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { buildAiMarkdownExport, MAX_AI_MARKDOWN_EXPORT_BYTES } from "@/lib/reports/ai-markdown-export";
import { REPORT_API_RATE_LIMIT } from "@/lib/reports/report-export-quota-contract";
import { getReportExportDailyLimit } from "@/lib/reports/report-export-quota-contract";
import { loadReportAiOwnerContext } from "@/lib/reports/report-ai-owner-context";
import { releaseReportExportSlot, reserveReportExportSlot, resolveReportExportRole } from "@/lib/reports/report-export-quota";
import { createServerRateLimitResponse, verifyRateLimit } from "@/lib/rate-limit/server";
import {
  parseReportGenerationRequest,
  resolveReportGenerationInput,
} from "../generations/route.input";

export const runtime = "nodejs";

function privateResponse(body: BodyInit | null, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  // Justification no-store: generated report content is private and must not persist in shared caches.
  headers.set("Cache-Control", "private, no-store");
  return new Response(body, { ...init, headers });
}

export async function POST(request: Request): Promise<Response> {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    const response = unauthorizedJsonResponse({ hint: access.error });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const rateLimit = await verifyRateLimit(request, {
    limit: REPORT_API_RATE_LIMIT.limit,
    window: REPORT_API_RATE_LIMIT.windowSeconds,
  });
  const rateLimitResponse = createServerRateLimitResponse(
    rateLimit.allowed,
    rateLimit.retryAfter,
    rateLimit,
  );
  if (rateLimitResponse) {
    rateLimitResponse.headers.set("Cache-Control", "private, no-store");
    return rateLimitResponse;
  }

  const operationId = `report-ai-export-${randomUUID()}`;
  const parsed = await parseReportGenerationRequest(request, operationId, access.userId, { auditFailures: false });
  if ("response" in parsed) {
    parsed.response.headers.set("Cache-Control", "private, no-store");
    return parsed.response;
  }

  const resolved = await resolveReportGenerationInput(
    parsed.request,
    operationId,
    access.userId,
    randomUUID(),
    { auditFailures: false },
  );
  if ("response" in resolved) {
    resolved.response.headers.set("Cache-Control", "private, no-store");
    return resolved.response;
  }

  const role = await resolveReportExportRole(access.userId);
  const dailyLimit = getReportExportDailyLimit("markdown", role);
  const reservation = dailyLimit === null
    ? null
    : await reserveReportExportSlot(access.userId, "markdown", dailyLimit).catch((error: unknown) => {
      console.error("Markdown report quota reservation failed", {
        userId: access.userId,
        error: error instanceof Error ? error.message : "unknown_error",
      });
      return null;
    });
  if (dailyLimit !== null && !reservation) {
    return privateResponse(JSON.stringify({ error: "Quota journalier Markdown temporairement indisponible." }), {
      status: 503,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  if (reservation && !reservation.allowed) {
    return privateResponse(JSON.stringify({
      error: "Le quota journalier Markdown est épuisé.",
      limit: dailyLimit,
      remaining: "remaining" in reservation ? reservation.remaining : 0,
      quotaDay: reservation.quotaDay,
    }), {
      status: 429,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  let markdown: string;
  try {
    const ownerContext = await loadReportAiOwnerContext(
      access.userId,
      resolved.input.payload.data.generatedAt,
    );
    markdown = buildAiMarkdownExport(
      resolved.input,
      parsed.request.request.aiPresentation,
      ownerContext,
    );
  } catch (error) {
    if (reservation?.allowed) {
      await releaseReportExportSlot({ userId: access.userId, reservation }).catch(() => undefined);
    }
    console.error("Markdown report export generation failed", {
      userId: access.userId,
      error: error instanceof Error ? error.message : "unknown_error",
    });
    return privateResponse(JSON.stringify({ error: "L’export Markdown n’a pas pu être généré." }), {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  if (Buffer.byteLength(markdown, "utf8") > MAX_AI_MARKDOWN_EXPORT_BYTES) {
    if (reservation?.allowed) {
      await releaseReportExportSlot({ userId: access.userId, reservation }).catch(() => undefined);
    }
    return privateResponse(JSON.stringify({ error: "L’export Markdown dépasse la taille maximale autorisée." }), {
      status: 413,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  const requestInput = parsed.request.request.input;
  const filename = requestInput.type === "single_action"
    ? `cleanmymap-action-${requestInput.actionId}-rapport-ia.md`
    : "cleanmymap-multi-action-rapport-ia.md";
  const headers = new Headers({
    "Content-Type": "text/markdown; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "X-Content-Type-Options": "nosniff",
  });
  if (reservation?.allowed) {
    headers.set("X-Report-Daily-Limit", String(dailyLimit));
    headers.set("X-Report-Daily-Remaining", String("remaining" in reservation ? reservation.remaining : 0));
    headers.set("X-Report-Quota-Day", reservation.quotaDay);
  }
  return privateResponse(markdown, {
    status: 200,
    headers,
  });
}
