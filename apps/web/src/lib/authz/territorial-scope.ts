import { getSupabaseAdminClient } from "@/lib/supabase/server";

export type TerritorialAssignment = {
  territoryType: "paris_arrondissement";
  territoryCode: string;
};

export type RequestedDossierScope = {
  kind: "global" | "account" | "association" | "arrondissement";
  value: string | null;
};

type TerritorialAssignmentRow = {
  territory_type: string;
  territory_code: string;
};

export type TerritorialScopeDecision =
  | {
      ok: true;
      scope: RequestedDossierScope;
      privateResponse: boolean;
    }
  | { ok: false; status: 403 | 503 };

export function normalizeParisArrondissementCode(
  value: string | null,
): string | null {
  const normalized = (value ?? "").trim();
  if (!/^\d{1,2}$/.test(normalized)) {
    return null;
  }
  const parsed = Number(normalized);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) {
    return null;
  }
  return String(parsed);
}

export async function listActiveTerritorialAssignments(
  clerkUserId: string,
  now: Date = new Date(),
): Promise<TerritorialAssignment[]> {
  if (!clerkUserId.trim()) {
    return [];
  }

  const nowIso = now.toISOString();
  const { data, error } = await getSupabaseAdminClient()
    .from("territorial_assignments")
    .select("territory_type, territory_code")
    .eq("clerk_user_id", clerkUserId)
    .eq("territory_type", "paris_arrondissement")
    .lte("valid_from", nowIso)
    .is("revoked_at", null)
    .or("valid_until.is.null,valid_until.gt." + nowIso);

  if (error) {
    throw error;
  }

  return ((data ?? []) as TerritorialAssignmentRow[])
    .filter((row) => row.territory_type === "paris_arrondissement")
    .map((row) => ({
      territoryType: "paris_arrondissement" as const,
      territoryCode: normalizeParisArrondissementCode(row.territory_code) ?? "",
    }))
    .filter((assignment) => assignment.territoryCode.length > 0);
}

export async function resolveTerritorialScopeAccess(params: {
  clerkUserId: string;
  activeRole: string;
  requestedScope: RequestedDossierScope;
  now?: Date;
}): Promise<TerritorialScopeDecision> {
  if (params.activeRole !== "elu") {
    return {
      ok: true,
      scope: params.requestedScope,
      privateResponse: false,
    };
  }

  const requestedCode =
    params.requestedScope.kind === "arrondissement"
      ? normalizeParisArrondissementCode(params.requestedScope.value)
      : null;
  if (!requestedCode) {
    return { ok: false, status: 403 };
  }

  let assignments: TerritorialAssignment[];
  try {
    assignments = await listActiveTerritorialAssignments(
      params.clerkUserId,
      params.now,
    );
  } catch {
    return { ok: false, status: 503 };
  }

  const isAssigned = assignments.some(
    (assignment) =>
      assignment.territoryType === "paris_arrondissement" &&
      assignment.territoryCode === requestedCode,
  );
  return isAssigned
    ? {
        ok: true,
        scope: { kind: "arrondissement", value: requestedCode },
        privateResponse: true,
      }
    : { ok: false, status: 403 };
}
