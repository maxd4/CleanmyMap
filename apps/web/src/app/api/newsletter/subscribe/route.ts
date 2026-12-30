import { auth } from "@clerk/nextjs/server";
import { NextResponse } from"next/server";
import { z } from"zod";
import { hasClerkSessionSignal } from "@/lib/auth/clerk-session-signal";
import { getSupabaseServerClient } from"@/lib/supabase/server";
import { verifyRateLimit, createServerRateLimitResponse } from"@/lib/rate-limit/server";
import { requireBotIdHuman } from "@/lib/botid/server";
import { isOptionalConsentTreatmentAllowedForUser } from "@/lib/minor-consent-server";
import { parseAgeBand } from "@/lib/minor-consent";

const subscribeSchema = z.object({
 email: z.string().trim().email("Format d'email invalide"),
 gdprConsent: z.literal(true,"Le consentement RGPD est obligatoire"),
  ageBand: z.enum(["under_15", "15_or_over", "unknown"]),
 source: z.string().optional().default("landing"),
});

const SUBSCRIPTION_ACKNOWLEDGEMENT = "Votre demande a bien été prise en compte.";

export async function POST(request: Request) {
  try {
    const botIdResponse = await requireBotIdHuman();
    if (botIdResponse) return botIdResponse;

    const rateLimit = await verifyRateLimit(request, {
      limit: 5,
      window: 60,
    });
    const rateLimitResponse = createServerRateLimitResponse(
      rateLimit.allowed,
      rateLimit.retryAfter,
      rateLimit,
    );
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    let rawData: unknown;
    try {
      rawData = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const validated = subscribeSchema.safeParse(rawData);

    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const { email, gdprConsent, ageBand, source } = validated.data;

    let userId: string | null = null;
    if (hasClerkSessionSignal(request.headers)) {
      try {
        userId = (await auth()).userId;
      } catch {
        return NextResponse.json(
          { error: "Vérification de la session indisponible." },
          { status: 503 },
        );
      }
    }
    const optionalTreatmentAllowed = await isOptionalConsentTreatmentAllowedForUser(
      userId,
      parseAgeBand(ageBand),
    );
    if (!optionalTreatmentAllowed) {
      return NextResponse.json(
        { error: "Cette inscription nécessite une tranche d’âge autorisée pour ce traitement." },
        { status: 403 },
      );
    }

    const normalizedEmail = email.toLowerCase();
    const supabase = getSupabaseServerClient(true); // Use service role for subscription

    const { data: existing, error: lookupError } = await supabase
      .from("newsletter_subscriptions")
      .select("email, status")
      .eq("email", normalizedEmail)
      .maybeSingle();

    if (lookupError) {
      console.error("[Newsletter API] Lookup error:", lookupError);
      return NextResponse.json(
        { error:"Impossible de s'abonner pour le moment" },
        { status: 500 }
      );
    }

    if (existing?.status === "active") {
      return NextResponse.json({
        status:"ok",
        message: SUBSCRIPTION_ACKNOWLEDGEMENT,
      });
    }

    const { error } = await supabase
      .from("newsletter_subscriptions")
      .upsert(
        { email: normalizedEmail, gdpr_consent: gdprConsent, source, status:"active" },
        { onConflict:"email" }
      );

    if (error) {
      console.error("[Newsletter API] Database error:", error);
      return NextResponse.json(
        { error:"Impossible de s'abonner pour le moment" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      status:"ok",
      message: SUBSCRIPTION_ACKNOWLEDGEMENT,
    });
  } catch (error) {
    console.error("[Newsletter API] Runtime error:", error);
    return NextResponse.json({ error:"Internal Server Error" }, { status: 500 });
  }
}
