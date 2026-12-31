import { env } from "@/lib/env";
import {
  resolveContactEmail,
  resolveEmailFrom,
  resolveEmailReplyTo,
} from "@/lib/email-config";
import { sendEmail, type EmailPayload } from "@/lib/services/email";

type CreatorInboxEmailCategory =
  | "feedback"
  | "contact"
  | "erasure_rgpd"
  | "legal_report"
  | "sentry"
  | "uptimerobot"
  | "promotion"
  | "partner"
  | "other";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resolveCreatorInboxRecipients(extraRecipients: string[] = []): string[] {
  const candidates = [
    env.CREATOR_INBOX_EMAIL,
    resolveContactEmail(),
    ...extraRecipients,
  ]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));

  return Array.from(new Set(candidates));
}

function resolveCreatorReplyTo(): string | undefined {
  return resolveEmailReplyTo();
}

export async function sendCreatorInboxEmail(params: {
  subject: string;
  title: string;
  intro: string;
  lines: Array<{ label: string; value: string }>;
  footer?: string;
  extraRecipients?: string[];
  actorUserId?: string | null;
  quotaPolicy?: EmailPayload["quotaPolicy"];
  replyTo?: string;
  meta?: Record<string, unknown>;
  category?: CreatorInboxEmailCategory;
}): Promise<boolean> {
  const from = resolveEmailFrom();
  const to = resolveCreatorInboxRecipients(params.extraRecipients);
  if (!from || to.length === 0) {
    return false;
  }

  const html = [
    `<h2>${escapeHtml(params.title)}</h2>`,
    `<p>${escapeHtml(params.intro)}</p>`,
    `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:16px;">`,
    ...params.lines.map(
      (line) =>
        `<tr><td style="padding:4px 12px 4px 0;font-weight:700;vertical-align:top;">${escapeHtml(line.label)}</td><td style="padding:4px 0;vertical-align:top;">${escapeHtml(line.value)}</td></tr>`,
    ),
    `</table>`,
    params.footer ? `<p style="margin-top:16px;">${escapeHtml(params.footer)}</p>` : "",
  ].join("");
  const categoryPrefix = params.category ? `[CMM:${params.category.toUpperCase()}]` : null;
  const subject = categoryPrefix
    ? `${categoryPrefix} ${params.subject.replace(/^\[CMM:[A-Z0-9_]+\]\s*/iu, "")}`
    : params.subject;

  await sendEmail({
    to,
    from,
    replyTo: params.replyTo?.trim() || resolveCreatorReplyTo(),
    subject,
    html,
    actorUserId: params.actorUserId ?? null,
    quotaPolicy: params.quotaPolicy,
    ...(params.category
      ? {
          headers: { "X-CleanMyMap-Category": params.category },
          meta: { ...(params.meta ?? {}), category: params.category },
        }
      : { meta: params.meta ?? {} }),
  });
  return true;
}
