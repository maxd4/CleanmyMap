import { NextResponse } from "next/server";
import { buildReportScientificExport } from "@/lib/reports/report-scientific-export";
import {
  buildReportGenerationExportHeaders,
  executeReportGenerationRoute,
  requireReportGenerationAccess,
} from "../route-helpers";

export const runtime = "nodejs";
// Cache justification: private report JSON exports contain confidential organization data
// and require fresh authorization checks on every request before delivery (Cache-Control: private, no-store).

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const access = await requireReportGenerationAccess();
  if (access instanceof Response) return access;

  const { id } = await params;
  return executeReportGenerationRoute(id, access.userId, (generation) => {
    const exportData = buildReportScientificExport(generation);
    return new NextResponse(JSON.stringify(exportData, null, 2), {
      status: 200,
      headers: buildReportGenerationExportHeaders(generation, "json"),
    });
  });
}
