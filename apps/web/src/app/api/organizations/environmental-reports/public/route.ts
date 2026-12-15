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
export async function GET(request: Request) {
  // Justification: no-store makes publication revocation effective on the next read.
  const headers = { "Cache-Control": "no-store" };
  const params = new URL(request.url).searchParams;
  const entry = params.get("entryId");
  if (entry !== null && (entry.length < 1 || entry.length > 255 || params.has("organizationId"))) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers });
  const value = params.get("organizationId");
  const org = z.string().uuid().safeParse(value);
  if (value !== null && !org.success) return NextResponse.json({ error: "Organisation invalide." }, { status: 400, headers });
  const client = getSupabaseServerClient(true);
  if (params.get("view") === "contributions") {
    if (!entry) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers });
    const reportIds = async () => {
      const { data, error } = await client.rpc("public_environmental_reports_by_entry", { p_entry: entry });
      if (error) throw Error();
      return z.array(z.object({ id: z.string().uuid() })).max(100).parse(data).map(row => row.id);
    };
    try {
      const reports = await reportIds();
      if (!reports.length) return NextResponse.json({ actions: [] }, { headers });
      const scope = async () => {
        const { data, error } = await client.rpc("environmental_report_contribution_ids", { p_reports: reports, p_public: true });
        if (error) throw Error();
        return z.array(z.object({ report_id: z.string().uuid(), action_id: z.string().uuid(),
          phase: z.enum(["pre_action","post_action_complete"]) })).max(500).parse(data);
      };
      const initial = await scope();
      const ids = initial.map(row => row.action_id);
      const rows = [];
      for (let offset = 0; offset < ids.length; offset += 50) {
        const batch = ids.slice(offset, offset + 50);
        rows.push(...await fetchActionRows(client, { actionIds: batch, limit: batch.length, status: "approved", includeFuturePublicActions: true }));
      }
      if (JSON.stringify(initial) !== JSON.stringify(await scope()) || JSON.stringify(reports) !== JSON.stringify(await reportIds())) throw Error();
      const actions = rows.map(row => toPublicActionListItem(toActionContract(row)))
        .map(row => ({ id: row.id, date: row.action_date, location: row.location_label }));
      return NextResponse.json({ actions }, { headers });
    } catch { return NextResponse.json({ error: "Actions indisponibles." }, { status: 503, headers }); }
  }
  if (params.get("view") === "directory") {
    if (!entry) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers });
    const [{ data: ids, error: idsError }, { data: managed, error: managedError }] = await Promise.all([
      client.rpc("public_organization_directory_action_ids", { p_entry: entry }),
      client.rpc("public_organization_directory_managed", { p_entry: entry }),
    ]);
    if (idsError || managedError) return NextResponse.json({ error: "Service indisponible." }, { status: 503, headers });
    const parsed = z.array(z.object({ action_id: z.string().uuid() })).max(100).safeParse(ids);
    if (!parsed.success) return NextResponse.json({ error: "Actions indisponibles." }, { status: 503, headers });
    try {
      const actionIds = parsed.data.map(row => row.action_id);
      const rows = actionIds.length ? await fetchActionRows(client, { actionIds, limit: actionIds.length,
        status: "approved", requirePublicCompletedActions: true }) : [];
      const actions = rows.map(row => toPublicActionListItem(toActionContract(row)))
        .map(row => ({ id: row.id, date: row.action_date, location: row.location_label }));
      return NextResponse.json({ managed: managed === true, actions }, { headers });
    } catch { return NextResponse.json({ error: "Actions indisponibles." }, { status: 503, headers }); }
  }
  const { data, error } = entry !== null ? await client.rpc("public_environmental_reports_by_entry", { p_entry: entry }) : org.success
    ? await client.rpc("public_organization_environmental_reports", { p_org: org.data })
    : await client.rpc("list_public_organization_environmental_reports");
  if (error) return NextResponse.json({ error: "Service indisponible." }, { status: 503, headers });
  try {
    const reports = z.array(z.object({ id: z.string().uuid() }).passthrough()).parse(data);
    const goals = await client.rpc("read_public_environmental_goals", { p_org: org.success ? org.data : null, p_entry: entry });
    if (goals.error) throw Error();
    return NextResponse.json({ reports: await projectEnvironmentalContributions(reports, true), goals: goals.data }, { headers });
  } catch {
    return NextResponse.json({ error: "Contributions indisponibles." }, { status: 503, headers });
  }
}
