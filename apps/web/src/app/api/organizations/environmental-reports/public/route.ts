import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { projectEnvironmentalContributions } from "@/lib/organizations/environmental-contributions";
import { fetchActionRows } from "@/lib/actions/persistence/queries";
import { toActionContract } from "@/lib/actions/unified-source/contracts";
import { toPublicActionListItem } from "@/lib/actions/public-dto";
export const runtime = "nodejs";
// no-store and force-dynamic ensure revocation and membership changes take effect on the next request.
export const dynamic = "force-dynamic";

const PUBLIC_NO_STORE_HEADERS = { "Cache-Control": "no-store" };
type PublicReportRequest = { entryId: string | null; organizationId: string | null; view: string | null };

function parsePublicReportRequest(request: Request): PublicReportRequest | Response {
  const params = new URL(request.url).searchParams;
  const entryId = params.get("entryId");
  if (entryId !== null && (entryId.length < 1 || entryId.length > 255 || params.has("organizationId"))) {
    return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers: PUBLIC_NO_STORE_HEADERS });
  }
  const organizationValue = params.get("organizationId");
  const organization = z.string().uuid().safeParse(organizationValue);
  if (organizationValue !== null && !organization.success) {
    return NextResponse.json({ error: "Organisation invalide." }, { status: 400, headers: PUBLIC_NO_STORE_HEADERS });
  }
  return {
    entryId,
    organizationId: organization.success ? organization.data : null,
    view: params.get("view"),
  };
}

function publicActionSummaries(rows: Awaited<ReturnType<typeof fetchActionRows>>) {
  return rows.map((row) => toPublicActionListItem(toActionContract(row)))
    .map((row) => ({ id: row.id, date: row.action_date, location: row.location_label }));
}

async function loadContributionActions(
  client: ReturnType<typeof getSupabaseServerClient>,
  entryId: string,
): Promise<Response> {
  const reportIds = async () => {
    const { data, error } = await client.rpc("public_environmental_reports_by_entry", { p_entry: entryId });
    if (error) throw Error();
    return z.array(z.object({ id: z.string().uuid() })).max(100).parse(data).map((row) => row.id);
  };
  try {
    const reports = await reportIds();
    if (!reports.length) return NextResponse.json({ actions: [] }, { headers: PUBLIC_NO_STORE_HEADERS });
    const scope = async () => {
      const { data, error } = await client.rpc("environmental_report_contribution_ids", { p_reports: reports, p_public: true });
      if (error) throw Error();
      return z.array(z.object({
        report_id: z.string().uuid(),
        action_id: z.string().uuid(),
        phase: z.enum(["pre_action", "post_action_complete"]),
      })).max(500).parse(data);
    };
    const initial = await scope();
    const ids = initial.map((row) => row.action_id);
    const rows = [];
    for (let offset = 0; offset < ids.length; offset += 50) {
      const batch = ids.slice(offset, offset + 50);
      rows.push(...await fetchActionRows(client, {
        actionIds: batch,
        limit: batch.length,
        status: "approved",
        includeFuturePublicActions: true,
      }));
    }
    if (JSON.stringify(initial) !== JSON.stringify(await scope()) || JSON.stringify(reports) !== JSON.stringify(await reportIds())) throw Error();
    return NextResponse.json({ actions: publicActionSummaries(rows) }, { headers: PUBLIC_NO_STORE_HEADERS });
  } catch {
    return NextResponse.json({ error: "Actions indisponibles." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  }
}

async function loadDirectoryActions(
  client: ReturnType<typeof getSupabaseServerClient>,
  entryId: string,
): Promise<Response> {
  const [{ data: ids, error: idsError }, { data: managed, error: managedError }] = await Promise.all([
    client.rpc("public_organization_directory_action_ids", { p_entry: entryId }),
    client.rpc("public_organization_directory_managed", { p_entry: entryId }),
  ]);
  if (idsError || managedError) return NextResponse.json({ error: "Service indisponible." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  const parsed = z.array(z.object({ action_id: z.string().uuid() })).max(100).safeParse(ids);
  if (!parsed.success) return NextResponse.json({ error: "Actions indisponibles." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  try {
    const actionIds = parsed.data.map((row) => row.action_id);
    const rows = actionIds.length
      ? await fetchActionRows(client, { actionIds, limit: actionIds.length, status: "approved", requirePublicCompletedActions: true })
      : [];
    return NextResponse.json({ managed: managed === true, actions: publicActionSummaries(rows) }, { headers: PUBLIC_NO_STORE_HEADERS });
  } catch {
    return NextResponse.json({ error: "Actions indisponibles." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  }
}

async function loadPublicReports(
  client: ReturnType<typeof getSupabaseServerClient>,
  request: PublicReportRequest,
): Promise<Response> {
  const result = request.entryId !== null
    ? await client.rpc("public_environmental_reports_by_entry", { p_entry: request.entryId })
    : request.organizationId
      ? await client.rpc("public_organization_environmental_reports", { p_org: request.organizationId })
      : await client.rpc("list_public_organization_environmental_reports");
  if (result.error) return NextResponse.json({ error: "Service indisponible." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  try {
    const reports = z.array(z.object({ id: z.string().uuid() }).passthrough()).parse(result.data);
    const goals = await client.rpc("read_public_environmental_goals", { p_org: request.organizationId, p_entry: request.entryId });
    if (goals.error) throw Error();
    return NextResponse.json({ reports: await projectEnvironmentalContributions(reports, true), goals: goals.data }, { headers: PUBLIC_NO_STORE_HEADERS });
  } catch {
    return NextResponse.json({ error: "Contributions indisponibles." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  }
}

export async function GET(request: Request): Promise<Response> {
  // Justification: no-store makes publication revocation effective on the next read.
  const parsed = parsePublicReportRequest(request);
  if (parsed instanceof Response) return parsed;
  const client = getSupabaseServerClient(true);
  if (parsed.view === "contributions") {
    if (!parsed.entryId) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers: PUBLIC_NO_STORE_HEADERS });
    return loadContributionActions(client, parsed.entryId);
  }
  if (parsed.view === "directory") {
    if (!parsed.entryId) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers: PUBLIC_NO_STORE_HEADERS });
    return loadDirectoryActions(client, parsed.entryId);
  }
  return loadPublicReports(client, parsed);
}
