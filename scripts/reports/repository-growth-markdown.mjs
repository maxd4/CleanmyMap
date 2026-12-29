function formatInteger(value) {
  return value === null || value === undefined ? "n/a" : new Intl.NumberFormat("fr-FR").format(value);
}

function formatPercent(value) {
  return value === null || value === undefined ? "n/a" : `${(value * 100).toFixed(1)} %`;
}

function formatDelta(delta) {
  if (!delta || delta.absolute === null) return "n/a";
  const sign = delta.absolute > 0 ? "+" : "";
  return `${sign}${formatInteger(delta.absolute)} (${formatPercent(delta.relative)})`;
}

function appendDetailedProfiles(lines, report) {
  lines.push(
    "## Detailed non-additive profiles",
    "",
    "These profiles overlap the exclusive inventory categories and must not be summed.",
    "",
    "| Profile | Files | Bytes |",
    "| --- | ---: | ---: |",
  );
  for (const profile of Object.values(report.current.inventory.detailedProfiles.profiles)) {
    lines.push(`| ${profile.label} | ${formatInteger(profile.files)} | ${formatInteger(profile.bytes)} |`);
  }
}

function appendHistoryAndBudgets(lines, report) {
  const history = report.objectHistory;
  const types = ["commit", "tree", "blob"];
  const budget = report.growthBudget;
  const additions = `${formatInteger(budget.addedFileCount)} files / ${formatInteger(budget.addedFileBytes)} bytes`;
  const netGrowth = formatInteger(budget.netGrowthBytes);
  lines.push("", "## Historical Git objects", "", `- Reachable from ${history.ref}: ${formatInteger(history.total.objects)} unique objects / ${formatInteger(history.total.bytes)} bytes.`);
  lines.push(`- Historical blobs absent from the current tree: ${formatInteger(history.historicalOnlyBlobs.objects)} / ${formatInteger(history.historicalOnlyBlobs.bytes)} bytes.`);
  for (const type of types) {
    const size = history.byType[type];
    lines.push(`- ${type}: ${formatInteger(size.objects)} objects / ${formatInteger(size.bytes)} bytes.`);
  }
  lines.push(
    "",
    "## Growth budgets",
    "",
    `- Status: **${budget.status}**; new-file limit ${formatInteger(budget.budgets.maxNewFileBytes)} bytes; net-growth limit ${formatInteger(budget.budgets.maxNetGrowthBytes)} bytes.`,
    `- Compared additions: ${additions}; net tree growth: ${netGrowth} bytes.`,
  );
  if (report.growthBudget.alerts.length === 0) lines.push("- No budget alert.");
  else for (const alert of report.growthBudget.alerts) appendBudgetAlert(lines, alert);
}

function appendBudgetAlert(lines, alert) {
  const subject = alert.path ?? "net tree growth";
  const size = alert.sizeBytes ?? alert.netGrowthBytes;
  lines.push(`- **${alert.code}** ${subject}: ${formatInteger(size)} bytes over ${formatInteger(alert.limitBytes)}.`);
}

function appendReviewSignals(lines, report) {
  const consumed = report.candidateConsumption;
  const generated = report.generatedFileReview;
  const generatedSummary = `- Versioned generated paths without an exact literal path reference: ${formatInteger(generated.reviewCandidates.length)}; `
    + `checked ${formatInteger(generated.candidatesChecked)} candidates and scanned ${formatInteger(generated.filesScanned)} text blobs.`;
  lines.push(
    "",
    "## Review signals",
    "",
    `- Candidate outputs matching exact target fingerprints: ${formatInteger(consumed.candidates.length)}; status **${consumed.status}**.`,
    generatedSummary,
    "- These are review hints only. Dynamic references may not contain a literal repository path; no deletion is proposed or performed.",
  );
  for (const candidate of consumed.candidates) {
    lines.push(`- Candidate ${candidate.candidateId} (${candidate.file}): exact fingerprints match; review consumption.`);
  }
  for (const candidate of generated.reviewCandidates) {
    lines.push(`- Generated path ${candidate.path} (${formatInteger(candidate.sizeBytes)} bytes): no exact literal reference found.`);
  }
}

function appendComparison(lines, report, categoryOrder) {
  lines.push("", "## Comparison", "");
  if (!report.comparison) {
    lines.push("Comparison unavailable: the selected current ref has no parent.");
    return;
  }
  lines.push("| Scope | Files | Bytes | Physical lines |", "| --- | ---: | ---: | ---: |");
  const total = report.comparison.delta;
  lines.push(`| Total | ${formatDelta(total.files)} | ${formatDelta(total.bytes)} | ${formatDelta(total.physicalLines)} |`);
  for (const category of categoryOrder) {
    const delta = report.comparison.delta.categories[category];
    const label = report.current.inventory.categories[category].label;
    lines.push(`| ${label} | ${formatDelta(delta.files)} | ${formatDelta(delta.bytes)} | ${formatDelta(delta.physicalLines)} |`);
  }
}

function appendRatios(lines, report) {
  const ratios = report.current.ratios;
  lines.push(
    "",
    "## Tests / runtime volume ratio",
    "",
    `- Web tests / web runtime: **${formatPercent(ratios.web.testRuntimeRatio)}** `
      + `(${formatInteger(ratios.web.testLines)} / ${formatInteger(ratios.web.runtimeLines)} lignes)`,
    `- Mobile tests / mobile runtime: **${formatPercent(ratios.mobile.testRuntimeRatio)}** `
      + `(${formatInteger(ratios.mobile.testLines)} / ${formatInteger(ratios.mobile.runtimeLines)} lignes)`,
    `- Monorepo tests / Web + Mobile runtime: **${formatPercent(ratios.monorepo.testRuntimeRatio)}** `
      + `(${formatInteger(ratios.monorepo.testLines)} / ${formatInteger(ratios.monorepo.runtimeLines)} lignes)`,
    `- Monorepo test lines: Web/Mobile ${formatInteger(ratios.monorepo.appTestLines)}, `
      + `E2E ${formatInteger(ratios.monorepo.e2eTestLines)}, scripts ${formatInteger(ratios.monorepo.scriptTestLines)}`,
    "",
    "These ratios describe repository volume only; they are not coverage.",
  );
}

function appendQuality(lines, report) {
  const quality = report.current.quality;
  lines.push(
    "",
    "## Quality evidence",
    "",
    `- Top-heavy: **${quality.topHeavy.status}** — ${formatInteger(quality.topHeavy.filesOverReview)} REVIEW, `
      + `${formatInteger(quality.topHeavy.filesOverHard)} HARD, ${formatInteger(quality.topHeavy.filesPreventive)} preventive.`,
    `- Complexity: **${quality.complexity.status}** — ${quality.complexity.reason}`,
    `- Cycles: **${quality.cycles.status}** — ${quality.cycles.reason}`,
    `- Duplication: **${quality.duplication.status}** — ${quality.duplication.reason}`,
    `- Dead code: **${quality.deadCode.status}** — ${quality.deadCode.reason}`,
  );
}

function appendMonthlyHistory(lines, report) {
  lines.push(
    "",
    "## Monthly history",
    "",
    "| Month | Status | Commit SHA | Web runtime/tests | Mobile runtime/tests | E2E/script tests | Docs lines | Top-heavy REVIEW/HARD |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | --- |",
  );
  for (const point of report.monthly.points) appendMonthlyPoint(lines, point);
}

function appendMonthlyPoint(lines, point) {
  if (!point.inventory) {
    lines.push(`| ${point.month} | ${point.status} | n/a | n/a | n/a | n/a | n/a | n/a |`);
    return;
  }
  const categories = point.inventory.categories;
  const web = `${formatInteger(categories.web_runtime.physicalLines)} / ${formatInteger(categories.web_tests.physicalLines)}`;
  const mobile = `${formatInteger(categories.mobile_runtime.physicalLines)} / ${formatInteger(categories.mobile_tests.physicalLines)}`;
  const transverse = `${formatInteger(categories.e2e_tests.physicalLines)} / ${formatInteger(categories.script_tests.physicalLines)}`;
  const topHeavy = `${formatInteger(point.quality.topHeavy.filesOverReview)} / ${formatInteger(point.quality.topHeavy.filesOverHard)}`;
  lines.push(`| ${point.month} | ${point.status} | ${point.commit.sha} | ${web} | ${mobile} | ${transverse} | ${formatInteger(categories.documentation.physicalLines)} | ${topHeavy} |`);
}

function appendWindows(lines, report) {
  lines.push("", "## 30 / 90 day changes", "", "| Window | Base commit | Base date | Files | Bytes | Physical lines |", "| --- | --- | --- | ---: | ---: | ---: |");
  for (const window of [30, 90]) {
    const point = report.windows[String(window)];
    if (!point || point.status !== "MEASURED") {
      lines.push(`| ${window} days | n/a | n/a | n/a | n/a | n/a |`);
      continue;
    }
    const values = [point.delta.files, point.delta.bytes, point.delta.physicalLines].map(formatDelta);
    lines.push(`| ${window} days | ${point.base.resolved} | ${point.base.committedAtUtc} | ${values.join(" | ")} |`);
  }
}

function appendDefinitions(lines, definitions) {
  lines.push(
    "",
    "## Definitions and limits",
    "",
    `- Physical lines: ${definitions.physicalLines}`,
    `- Bytes: ${definitions.bytes}`,
    `- Monthly point: ${definitions.monthlyPoint}`,
    "- Missing months and insufficient history are reported explicitly; no estimate is substituted.",
    "- Complexity, cycles, duplication and dead-code are not projected across history. They remain NOT_MEASURED unless an exact-SHA compatible proof is available.",
    "- Growth budgets are configurable descriptive alerts; this report creates no baseline and performs no repository mutation.",
  );
}

export function buildMarkdown(report, { categoryOrder, definitions }) {
  const lines = [
    "# Repository growth — CleanMyMap",
    "",
    `- Current ref: \`${report.current.ref.resolved}\` (${report.current.ref.committedAtUtc})`,
    `- Comparison ref: ${report.comparison ? `\`${report.comparison.base.resolved}\` (${report.comparison.base.committedAtUtc})` : "not available"}`,
    `- Monthly branch: \`${report.monthly.branch.resolved}\``,
    `- Monthly anchor: ${report.monthly.anchorUtc}; points are complete UTC months only`,
    "",
    "This report is generated from Git trees by SHA. It does not measure executable LOC and it does not commit, push, checkout or mutate a repository ref.",
    "",
    "## Current inventory",
    "",
    "| Category | Files | Bytes | Physical lines |",
    "| --- | ---: | ---: | ---: |",
  ];
  for (const category of categoryOrder) {
    const measure = report.current.inventory.categories[category];
    lines.push(`| ${measure.label} | ${formatInteger(measure.files)} | ${formatInteger(measure.bytes)} | ${formatInteger(measure.physicalLines)} |`);
  }
  const total = report.current.inventory.totals;
  lines.push(
    `| **Monorepo total (all categories)** | **${formatInteger(total.files)}** | **${formatInteger(total.bytes)}** | **${formatInteger(total.physicalLines)}** |`,
    "",
  );
  appendDetailedProfiles(lines, report);
  appendHistoryAndBudgets(lines, report);
  appendReviewSignals(lines, report);
  appendComparison(lines, report, categoryOrder);
  appendRatios(lines, report);
  appendQuality(lines, report);
  appendMonthlyHistory(lines, report);
  appendWindows(lines, report);
  appendDefinitions(lines, definitions);
  return `${lines.join("\n")}\n`;
}
