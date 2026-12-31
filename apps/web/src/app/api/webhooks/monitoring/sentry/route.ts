import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { sendCreatorInboxEmail } from "@/lib/community/creator-inbox-email";
import { readBoundedRequestBody } from "@/lib/http/bounded-request-body";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { parseSentryAlertEvent, sanitizeMonitoringText, verifySentryWebhookSignature } from "@/lib/monitoring/alert-webhook";

// Justification Vercel: authenticated monitoring events require fresh bounded processing and private email delivery.
export async function POST(request: Request) {
  const rateLimitResponse = await enforceServerRateLimit(request, { limit: 30, window: 60 });
  if (rateLimitResponse) return rateLimitResponse;
  if (!env.SENTRY_WEBHOOK_SECRET?.trim()) {
    return NextResponse.json({ error: "Webhook unavailable" }, { status: 503 });
  }

  let rawBody: Uint8Array;
  try {
    rawBody = await readBoundedRequestBody(request, 64 * 1024);
  } catch {
    return NextResponse.json({ error: "Invalid webhook body" }, { status: 400 });
  }
  if (!verifySentryWebhookSignature(rawBody, request.headers.get("sentry-hook-signature"), env.SENTRY_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)) as unknown;
  } catch {
    return NextResponse.json({ error: "Invalid webhook body" }, { status: 400 });
  }
  const event = parseSentryAlertEvent(payload);
  if (!event) return NextResponse.json({ error: "Invalid webhook event" }, { status: 400 });

  try {
    const sent = await sendCreatorInboxEmail({
      category: "sentry",
      subject: `[Sentry] ${sanitizeMonitoringText(event.title ?? event.shortId ?? event.issueId ?? "Issue", 160)}`,
      title: "Alerte Sentry",
      intro: "Un événement Sentry signé a été reçu.",
      lines: [
        { label: "Action", value: sanitizeMonitoringText(event.action ?? "Événement", 80) },
        { label: "Issue", value: sanitizeMonitoringText(event.shortId ?? event.issueId ?? "Non précisé", 120) },
        { label: "Niveau", value: sanitizeMonitoringText(event.level ?? "Non précisé", 40) },
        { label: "Projet", value: sanitizeMonitoringText(event.project ?? "Non précisé", 120) },
        ...(event.permalink ? [{ label: "Lien", value: sanitizeMonitoringText(event.permalink, 2048) }] : []),
      ],
      meta: { source: "sentry_webhook" },
    });
    return NextResponse.json({ accepted: true }, { status: sent ? 202 : 503 });
  } catch {
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 503 });
  }
}
