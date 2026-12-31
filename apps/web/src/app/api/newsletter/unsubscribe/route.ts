import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { requireBotIdHuman } from "@/lib/botid/server";
import { resolveEmailFrom } from "@/lib/email-config";
import { sendEmail } from "@/lib/services/email";
import { verifyRateLimit, createServerRateLimitResponse } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  createNewsletterUnsubscribeToken,
  newsletterUnsubscribeTokenMatchesEmail,
  verifyNewsletterUnsubscribeToken,
} from "@/lib/newsletter/unsubscribe-token";

const unsubscribeSchema = z.object({
  email: z.string().trim().email().max(254),
  token: z.string().max(256).optional(),
}).strict();

const ACKNOWLEDGEMENT = "Si une inscription correspond à cette adresse, un lien de confirmation a été envoyé.";

function limited(request: Request): Promise<Response | null> {
  return verifyRateLimit(request, { limit: 5, window: 60 }).then((result) =>
    createServerRateLimitResponse(result.allowed, result.retryAfter, result),
  );
}

function getUnsubscribeSecret(): string | null {
  const dedicated = env.NEWSLETTER_UNSUBSCRIBE_SECRET?.trim();
  if (dedicated) return dedicated;
  const identitySecret = env.CLERK_SECRET_KEY?.trim();
  return identitySecret && identitySecret.length >= 32 ? identitySecret : null;
}

function getApplicationOrigin(): string {
  const configured = env.NEXT_PUBLIC_APP_URL ?? "https://cleanmymap.fr";
  const origin = new URL(configured).origin;
  if (process.env.NODE_ENV === "production" && !origin.startsWith("https://")) {
    throw new Error("Newsletter unsubscribe requires an HTTPS application URL.");
  }
  return origin;
}

function confirmationEmailHtml(token: string): string {
  const link = new URL("/api/newsletter/unsubscribe", getApplicationOrigin());
  link.searchParams.set("token", token);
  return `<p>Vous avez demandé à vous désinscrire de la newsletter CleanMyMap.</p><p><a href="${link.toString()}">Confirmer la désinscription</a></p><p>Ce lien expire dans 30 minutes. Ouvrez-le puis saisissez à nouveau votre adresse e-mail pour confirmer.</p>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function confirmationPage(token: string, message: string, status = 200): Response {
  const safeToken = escapeHtml(token);
  const safeMessage = escapeHtml(message);
  const html = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Désinscription newsletter</title>
  </head>
  <body>
    <main>
      <h1>Désinscription de la newsletter</h1>
      <p>${safeMessage}</p>
      <form method="post" action="/api/newsletter/unsubscribe">
        <label for="email">Adresse e-mail</label>
        <input id="email" name="email" type="email" autocomplete="email" maxlength="254" required>
        <input type="hidden" name="token" value="${safeToken}">
        <button type="submit">Confirmer ma désinscription</button>
      </form>
    </main>
  </body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      // Justification: keep this private response out of shared cache.
      "Cache-Control": "no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

type ParsedRequest =
  | { ok: true; value: unknown }
  | { ok: false; response: Response };

async function readRequestBody(request: Request): Promise<ParsedRequest> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      return { ok: true, value: await request.json() };
    } catch {
      return {
        ok: false,
        response: NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 }),
      };
    }
  }
  if (contentType.includes("application/x-www-form-urlencoded")) {
    try {
      const form = await request.formData();
      return {
        ok: true,
        value: { email: form.get("email"), token: form.get("token") ?? undefined },
      };
    } catch {
      return {
        ok: false,
        response: NextResponse.json({ error: "Requête invalide." }, { status: 400 }),
      };
    }
  }
  return {
    ok: false,
    response: NextResponse.json({ error: "Requête invalide." }, { status: 400 }),
  };
}

async function confirmUnsubscribe(email: string, token: string, secret: string): Promise<Response> {
  const verified = verifyNewsletterUnsubscribeToken(token, secret);
  if (!verified || !newsletterUnsubscribeTokenMatchesEmail(verified.emailFingerprint, email, secret)) {
    return NextResponse.json({ error: "Lien de confirmation invalide ou expiré." }, { status: 422 });
  }
  const supabase = getSupabaseServerClient(true);
  const { error } = await supabase
    .from("newsletter_subscriptions")
    .update({ status: "unsubscribed" })
    .eq("email", email)
    .eq("status", "active");
  if (error) {
    return NextResponse.json({ error: "Service temporairement indisponible." }, { status: 503 });
  }
  return NextResponse.json({ status: "ok", message: "Votre demande a bien été prise en compte." });
}

async function sendConfirmationIfSubscribed(email: string, secret: string): Promise<Response> {
  if (!env.RESEND_API_KEY || !resolveEmailFrom()) {
    return NextResponse.json({ error: "Service temporairement indisponible." }, { status: 503 });
  }
  const supabase = getSupabaseServerClient(true);
  const { data: subscription, error } = await supabase
    .from("newsletter_subscriptions")
    .select("email, status")
    .eq("email", email)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "Service temporairement indisponible." }, { status: 503 });
  }
  if (subscription?.status === "active") {
    const token = createNewsletterUnsubscribeToken(email, secret);
    try {
      await sendEmail({
        to: email,
        subject: "Confirmez votre désinscription de la newsletter CleanMyMap",
        html: confirmationEmailHtml(token),
        quotaPolicy: "none",
        idempotencyKey: `newsletter-unsubscribe:${token.slice(0, 40)}`,
      });
    } catch {
      // Keep the response neutral; delivery details must not expose subscription state.
    }
  }
  return NextResponse.json({ status: "ok", message: ACKNOWLEDGEMENT });
}

export async function GET(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const secret = getUnsubscribeSecret();
  if (!secret || !verifyNewsletterUnsubscribeToken(token, secret)) {
    return confirmationPage("", "Ce lien de confirmation est invalide ou a expiré.", 400);
  }
  return confirmationPage(token, "Saisissez l'adresse e-mail concernée pour confirmer votre demande.");
}

export async function POST(request: Request): Promise<Response> {
  try {
    const botIdResponse = await requireBotIdHuman();
    if (botIdResponse) return botIdResponse;
    const rateLimitResponse = await limited(request);
    if (rateLimitResponse) return rateLimitResponse;

    const body = await readRequestBody(request);
    if (!body.ok) return body.response;
    const parsed = unsubscribeSchema.safeParse(body.value);
    if (!parsed.success) {
      return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
    }
    const email = parsed.data.email.toLowerCase();
    const secret = getUnsubscribeSecret();
    if (!secret) return NextResponse.json({ error: "Service temporairement indisponible." }, { status: 503 });

    return parsed.data.token
      ? confirmUnsubscribe(email, parsed.data.token, secret)
      : sendConfirmationIfSubscribed(email, secret);
  } catch {
    return NextResponse.json({ error: "Service temporairement indisponible." }, { status: 503 });
  }
}
