import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { sendCreatorInboxEmail } from "@/lib/community/creator-inbox-email";
import { readBoundedRequestJson } from "@/lib/http/bounded-request-body";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { parseUptimeRobotAlertEvent, sanitizeMonitoringText, verifyUptimeRobotWebhookSecret } from "@/lib/monitoring/alert-webhook";

// Justification Vercel: authenticated monitoring events require fresh bounded processing and private email delivery.
export async function POST(request: Request) {
  const rateLimitResponse = await enforceServerRateLimit(request, { limit: 30, window: 60 });
  if (rateLimitResponse) return rateLimitResponse;
  if (!env.UPTIMEROBOT_WEBHOOK_SECRET?.trim()) {
    return NextResponse.json({ error: "Webhook unavailable" }, { status: 503 });
  }
  const authorization = request.headers.get("authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/iu)?.[1] ?? null;
  const suppliedSecret = request.headers.get("x-uptimerobot-webhook-secret") ?? bearer;
  if (!verifyUptimeRobotWebhookSecret(suppliedSecret, env.UPTIMEROBOT_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await readBoundedRequestJson(request, 16 * 1024);
  } catch {
    return NextResponse.json({ error: "Invalid webhook body" }, { status: 400 });
  }
  const event = parseUptimeRobotAlertEvent(payload);
  if (!event) return NextResponse.json({ error: "Invalid webhook event" }, { status: 400 });

  try {
    const sent = await sendCreatorInboxEmail({
      category: "uptimerobot",
      subject: `[UptimeRobot] ${sanitizeMonitoringText(event.monitorName, 120)} — ${sanitizeMonitoringText(event.alertType, 80)}`,
      title: "Alerte UptimeRobot",
      intro: "Une alerte de disponibilité signée a été reçue.",
      lines: [
        { label: "Moniteur", value: sanitizeMonitoringText(event.monitorName, 200) },
        { label: "Identifiant", value: sanitizeMonitoringText(event.monitorId, 80) },
        { label: "État", value: sanitizeMonitoringText(event.alertType, 80) },
        ...(event.alertDetails ? [{ label: "Détails", value: sanitizeMonitoringText(event.alertDetails, 1000) }] : []),
        ...(event.alertDateTime ? [{ label: "Date", value: sanitizeMonitoringText(event.alertDateTime, 80) }] : []),
        ...(event.monitorUrl ? [{ label: "Lien", value: sanitizeMonitoringText(event.monitorUrl, 2048) }] : []),
      ],
      meta: { source: "uptimerobot_webhook" },
    });
    return NextResponse.json({ accepted: true }, { status: sent ? 202 : 503 });
  } catch {
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 503 });
  }
}
