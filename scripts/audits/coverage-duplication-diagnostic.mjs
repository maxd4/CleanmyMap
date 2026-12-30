#!/usr/bin/env node

export { resolveSelectedFiles, mergeDuplicationIntervals, loadDuplicationFromProof } from "./coverage-duplication-evidence.mjs";
export { runCoverageDuplicationDiagnostic, formatCoverageDuplicationReport } from "./coverage-duplication-run.mjs";
