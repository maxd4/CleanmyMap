import fs from "node:fs";
import path from "node:path";

export function registerAuditExportInputs({ files = [], metadata = null } = {}) {
  const index = process.env.CMM_AUDIT_EXPORT_INDEX;
  if (!index) return;
  fs.appendFileSync(index, `${JSON.stringify({ files: files.filter(Boolean), metadata })}\n`, { mode: 0o600 });
}

export function registerQualityAuditExport(result) {
  const paths = [result?.paths, result?.allPaths, result?.projectionPaths, ...(result?.results ?? []).map((entry) => entry.paths), result?.exportPaths];
  const files = paths.flatMap((entry) => entry ? [entry.report, entry.manifest, entry.summary, entry.index, entry.bundle] : [])
    .filter((file) => typeof file === "string" && path.extname(file) !== ".zip");
  const contract = result?.orchestration?.contract;
  registerAuditExportInputs({ files, metadata: { status: result?.status, projectionStatus: result?.projectionStatus,
    ...(contract ? { requestedScope: contract.requestedScope, analyzedScope: contract.analyzedScope,
      executionStatus: contract.executionStatus, policyStatus: contract.policyStatus, completeness: contract.completeness,
      provenance: contract.provenance, limits: contract.limits, exclusions: contract.exclusions } : { scope: result?.scope }) } });
}
