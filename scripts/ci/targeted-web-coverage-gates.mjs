import { runCoverageCheck } from "../checks/check-coverage.mjs";

export function createCoverageGateHandlers({
  context, root, candidateSha, baseSha, coveragePolicy, fullSuite, existingDeficit,
  runCoveragePublicationGateFn, readCoverageInsightsFn, persistDiagnosticFn,
}) {
  const runGate = () => {
    const gateStartedAt = performance.now();
    context.gateStatus = "RUNNING";
    try {
      const gateResult = runCoveragePublicationGateFn({
        repositoryRoot: root, candidateSha, baseRef: baseSha, currentRef: candidateSha,
        policy: coveragePolicy, forceFullWeb: fullSuite,
        priorDeficitResolver: () => existingDeficit,
        onCoverageResult: ({ result }) => { context.coverageResult = result; },
        coverageCheck: (options) => runCoverageCheck(options),
      });
      context.proofStatus = gateResult.status === "EXEMPT_SMALL_DIFF" ? "EXEMPT_SMALL_DIFF"
        : ["NOT_REQUIRED", "OBSERVE"].includes(gateResult.status)
          ? (gateResult.status === "OBSERVE" ? "SUSPENDED" : "NOT_REQUIRED") : "VALID";
      context.gateStatus = gateResult.status === "EXEMPT_SMALL_DIFF" ? "EXEMPT_SMALL_DIFF" : "PASS";
      return gateResult;
    } catch (error) {
      context.gateStatus = "FAIL";
      context.proofStatus = context.coverageResult ? "VALID" : "INVALID";
      context.failureCode = context.coverageResult ? "COVERAGE_GATE_FAILED" : "COVERAGE_PROOF_INVALID";
      context.error = error;
      return null;
    } finally {
      console.log(`COVERAGE_PUBLICATION_GATE_SECONDS: ${((performance.now() - gateStartedAt) / 1000).toFixed(3)} status=${context.gateStatus}`);
    }
  };
  const persistResult = () => {
    const reportRoot = ["PASS", "EXEMPT_SMALL_DIFF"].includes(context.gateStatus) ? context.reportRoot : root;
    try { context.insightScope = readCoverageInsightsFn(reportRoot, candidateSha, root); } catch { /* Keep the primary gate result. */ }
    const diagnosticPath = persistDiagnosticFn(context);
    if (diagnosticPath) console.log(`COVERAGE_DIAGNOSTICS_WRITTEN: ${diagnosticPath}`);
  };
  return { runGate, persistResult };
}
