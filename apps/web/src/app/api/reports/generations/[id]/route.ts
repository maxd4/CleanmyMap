import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { OrganizationServiceError } from "@/lib/organizations/service";
import { InvalidReportGenerationIdError } from "@/lib/reports/report-generation-history-store";
import { getAccessibleReportGenerationSnapshot } from "@/lib/reports/organization-report-history-access";
import { InvalidReportGenerationSnapshotError } from "@/lib/reports/report-generation-payload";
import { createServerRateLimitResponse, verifyRateLimit } from "@/lib/rate-limit/server";
import { withPrivateNoStore } from "../route-cache";
import { deriveReportGeneration, type DerivationFailure } from "./route.derivation";

export const runtime = "nodejs";

type ReportGenerationRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(
  _request: Request,
  { params }: ReportGenerationRouteContext,
) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return withPrivateNoStore(unauthorizedJsonResponse({ hint: access.error }));
  const { id } = await params;
  try {
    const generation = await getAccessibleReportGenerationSnapshot(access.userId, id);
    if (!generation) {
      return NextResponse.json({ error: "Rapport historique introuvable." }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({ generation }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof OrganizationServiceError && (error.status === 403 || error.status === 409)) {
      return NextResponse.json(
        { error: error.status === 403 ? "Le périmètre n'est plus autorisé." : "Le périmètre a changé pendant la lecture du rapport." },
        { status: error.status, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof InvalidReportGenerationIdError) {
      return NextResponse.json({ error: "Identifiant de rapport invalide." }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    }
    if (error instanceof InvalidReportGenerationSnapshotError) {
      return NextResponse.json(
        { error: "Le snapshot historique est invalide ou incompatible." },
        { status: 422, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json(
      { error: "Impossible de charger le rapport historique." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

function mapDerivationFailure(failure: DerivationFailure) {
  // Cache justification: private report snapshots and derivation errors contain confidential
  // organization data and require fresh authorization checks on every request before delivery.
  const headers = { "Cache-Control": "private, no-store" };
  if (failure.kind === "forbidden") {
    return NextResponse.json({ error: "Le périmètre n'est plus autorisé." }, { status: 403, headers });
  }
  if (failure.kind === "scope_changed") {
    return NextResponse.json({ error: "Le périmètre a changé pendant la lecture du rapport." }, { status: 409, headers });
  }
  if (failure.kind === "invalid_id") {
    return NextResponse.json({ error: "Identifiant de rapport invalide." }, { status: 400, headers });
  }
  if (failure.kind === "invalid_snapshot") {
    return NextResponse.json({ error: "Le snapshot historique est invalide ou incompatible." }, { status: 422, headers });
  }
  if (failure.kind === "source_unavailable") {
    return NextResponse.json({ error: "Impossible de charger le rapport historique." }, { status: 503, headers });
  }
  if (failure.kind === "not_found") {
    return NextResponse.json({ error: "Rapport historique introuvable." }, { status: 404, headers });
  }
  if (failure.kind === "incompatible") {
    return NextResponse.json({ error: "Ce snapshot ne contient pas les versions nécessaires pour créer une nouvelle version." }, { status: 422, headers });
  }
  if (failure.kind === "quota_unavailable") {
    return NextResponse.json({ error: "Quota d'export temporairement indisponible." }, { status: 503, headers });
  }
  if (failure.kind === "quota_exceeded") {
    return NextResponse.json({ error: "Un export détaillé a déjà été utilisé aujourd'hui.", quotaDay: failure.quotaDay }, { status: 429, headers });
  }
  if (failure.kind === "persistence_uncertain") {
    return NextResponse.json({
      error: "Le résultat de l'enregistrement est incertain. Ne relancez pas cette action avant vérification.",
      code: "persistence_uncertain",
      persisted: "unknown",
      generationId: failure.generationId,
    }, { status: 503, headers });
  }
  if (failure.kind === "audit_failed") {
    return NextResponse.json({
      error: "La nouvelle version a été enregistrée, mais son journal d'audit est indisponible. Ne relancez pas cette action.",
      code: "audit_failed_after_persistence",
      persisted: true,
      generationId: failure.generationId,
    }, { status: 503, headers });
  }
  return NextResponse.json({ error: "Impossible d'enregistrer la nouvelle version du rapport." }, { status: 503, headers });
}

export async function POST(
  request: Request,
  { params }: ReportGenerationRouteContext,
) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return withPrivateNoStore(unauthorizedJsonResponse({ hint: access.error }));
  const rateLimit = await verifyRateLimit(request, { limit: 5, window: 60 });
  const rateLimitResponse = createServerRateLimitResponse(rateLimit.allowed, rateLimit.retryAfter, rateLimit);
  if (rateLimitResponse) return withPrivateNoStore(rateLimitResponse);
  const operationId = `report-derivation-${crypto.randomUUID()}`;
  const { id } = await params;
  const result = await deriveReportGeneration({ id, userId: access.userId, operationId });
  if (result.kind === "failure") return withPrivateNoStore(mapDerivationFailure(result.failure));
  return withPrivateNoStore(NextResponse.json({ item: result.item, generation: result.generation }));
}
