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
type PublicReportRequest = {
  entryId: string | null;
  organizationId: string | null;
  view: string | null;
  offset: number;
  pageSize: number;
};

const directoryContributionPageSchema = z.object({
  totals: z.object({
    actionCount: z.number().int().nonnegative(),
    wasteKg: z.object({ value: z.number().nonnegative().nullable(), known: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
    cigaretteButts: z.object({ value: z.number().nonnegative().nullable(), known: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
    participants: z.object({ value: z.number().nonnegative().nullable(), known: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
    period: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
  }),
  actions: z.array(z.object({
    id: z.string().uuid(),
    date: z.string(),
    titleKey: z.enum(["citizen", "company", "school", "general"]),
    territory: z.string().nullable(),
    role: z.enum(["organizer", "coorganizer"]),
    measures: z.object({
      wasteKg: z.number().nonnegative().nullable(),
      cigaretteButts: z.number().nonnegative().nullable(),
      participants: z.number().nonnegative().nullable(),
    }),
    provenance: z.literal("real"),
    status: z.literal("approved"),
  }).strict()).max(50),
  offset: z.number().int().nonnegative(),
  pageSize: z.number().int().positive().max(50),
  hasMore: z.boolean(),
}).strict();
const publicDirectoryParams = z.object({
  offset: z.coerce.number().int().min(0).max(10000).default(0),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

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
  const pagination = publicDirectoryParams.safeParse({
    offset: params.get("offset") ?? undefined,
    pageSize: params.get("pageSize") ?? undefined,
  });
  if (!pagination.success) {
    return NextResponse.json({ error: "Pagination invalide." }, { status: 400, headers: PUBLIC_NO_STORE_HEADERS });
  }
  return {
    entryId,
    organizationId: organization.success ? organization.data : null,
    view: params.get("view"),
    ...pagination.data,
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
    const result = await client.rpc("public_environmental_reports_by_entry", { p_entry: entryId });
    const data: unknown = result.data;
    const { error } = result;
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

async function loadDirectoryContributions(
  client: ReturnType<typeof getSupabaseServerClient>,
  entryId: string,
  offset: number,
  pageSize: number,
): Promise<Response> {
  const [{ data, error }, { data: managed, error: managedError }] = await Promise.all([
    client.rpc("public_organization_directory_contribution_page", {
      p_entry: entryId,
      p_offset: offset,
      p_page_size: pageSize,
    }),
    client.rpc("public_organization_directory_managed", { p_entry: entryId }),
  ]);
  if (error || managedError || typeof managed !== "boolean") {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  }
  const projection = directoryContributionPageSchema.safeParse(data);
  if (!projection.success || projection.data.offset !== offset || projection.data.pageSize !== pageSize) {
    return NextResponse.json({ error: "Actions indisponibles." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  }
  return NextResponse.json({ managed, ...projection.data }, { headers: PUBLIC_NO_STORE_HEADERS });
}

async function loadDirectoryManaged(
  client: ReturnType<typeof getSupabaseServerClient>,
  entryId: string,
): Promise<Response> {
  const { data, error } = await client.rpc("public_organization_directory_managed", { p_entry: entryId });
  if (error || typeof data !== "boolean") {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503, headers: PUBLIC_NO_STORE_HEADERS });
  }
  return NextResponse.json({ managed: data }, { headers: PUBLIC_NO_STORE_HEADERS });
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
  if (parsed.view === "directory" || parsed.view === "directory_contributions") {
    if (!parsed.entryId) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers: PUBLIC_NO_STORE_HEADERS });
    return loadDirectoryContributions(client, parsed.entryId, parsed.offset, parsed.pageSize);
  }
  if (parsed.view === "directory_managed") {
    if (!parsed.entryId) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers: PUBLIC_NO_STORE_HEADERS });
    return loadDirectoryManaged(client, parsed.entryId);
  }
  return loadPublicReports(client, parsed);
}
