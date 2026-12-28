import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { measureArtifactRunBytes, reserveArtifactFamily } from "../ci/candidate-lifecycle.mjs";
import { pruneArtifactRetention } from "../dev/artifact-retention.mjs";

const ARCHITECTURE_AUDIT_ROOT = "artifacts/reports";

export function writeArchitectureAuditArtifact({ root, artifact, outputPath = null } = {}) {
  if (!/^[a-f0-9]{40}$/i.test(artifact?.sourceSha ?? "")) throw new Error("Architecture audit requires an exact source SHA.");
  const runId = artifact.sourceSha.toLowerCase();
  const runRoot = path.join(ARCHITECTURE_AUDIT_ROOT, "architecture", runId);
  const absoluteRunRoot = path.resolve(root, runRoot);
  const output = path.resolve(root, outputPath ?? path.join(runRoot, "architecture.json"));
  if (output !== path.join(absoluteRunRoot, "architecture.json")) throw new Error("Architecture audit output must use its canonical artifacts/reports path.");
  const contents = `${JSON.stringify(artifact, null, 2)}\n`;
  const existing = fs.existsSync(absoluteRunRoot)
    ? measureArtifactRunBytes(absoluteRunRoot, { limitBytes: 768 * 1024 ** 2 })
    : { bytes: 0, error: null, exceeded: false };
  if (existing.error || existing.exceeded) throw new Error(`Architecture audit existing run cannot be measured: ${existing.error ?? existing.bytes}`);
  const outputStat = fs.existsSync(output) ? fs.lstatSync(output) : null;
  if (outputStat?.isSymbolicLink() || (outputStat && !outputStat.isFile())) throw new Error("Architecture audit output is not a regular file.");
  const outputSize = outputStat?.size ?? 0;
  const reservationOptions = { repositoryRoot: root, family: "reports", type: "architecture", runId,
    outputPath: absoluteRunRoot, maximumBytes: existing.bytes - outputSize + Buffer.byteLength(contents) + 4096 };
  let reservation;
  try { reservation = reserveArtifactFamily(reservationOptions); }
  catch (error) {
    if (!/ARTIFACT_FAMILY_RUN_LIMIT_REACHED|ARTIFACT_FAMILY_BUDGET_EXCEEDED/.test(error?.message ?? "")) throw error;
    pruneArtifactRetention({ root, apply: true, scope: "architecture", keepRecentShaCount: 2, logger: () => {} });
    reservation = reserveArtifactFamily(reservationOptions);
  }
  const temporary = `${output}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(temporary, contents, { encoding: "utf8", flag: "wx" });
    fs.renameSync(temporary, output);
    reservation.check();
    return output;
  } finally {
    fs.rmSync(temporary, { force: true });
    reservation.release();
  }
}
