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
  );
  lines.push("", "## Comparison", "");
  if (!report.comparison) {
    lines.push("Comparison unavailable: the selected current ref has no parent.");
  } else {
    lines.push("| Scope | Files | Bytes | Physical lines |", "| --- | ---: | ---: | ---: |");
    lines.push(`| Total | ${formatDelta(report.comparison.delta.files)} | ${formatDelta(report.comparison.delta.bytes)} | ${formatDelta(report.comparison.delta.physicalLines)} |`);
    for (const category of categoryOrder) {
      const delta = report.comparison.delta.categories[category];
      lines.push(`| ${report.current.inventory.categories[category].label} | ${formatDelta(delta.files)} | ${formatDelta(delta.bytes)} | ${formatDelta(delta.physicalLines)} |`);
    }
  }
  lines.push(
    "",
    "## Tests / runtime volume ratio",
    "",
    `- Web tests / web runtime: **${formatPercent(report.current.ratios.web.testRuntimeRatio)}** `
      + `(${formatInteger(report.current.ratios.web.testLines)} / ${formatInteger(report.current.ratios.web.runtimeLines)} lignes)`,
    `- Mobile tests / mobile runtime: **${formatPercent(report.current.ratios.mobile.testRuntimeRatio)}** `
      + `(${formatInteger(report.current.ratios.mobile.testLines)} / ${formatInteger(report.current.ratios.mobile.runtimeLines)} lignes)`,
    `- Monorepo tests / Web + Mobile runtime: **${formatPercent(report.current.ratios.monorepo.testRuntimeRatio)}** `
      + `(${formatInteger(report.current.ratios.monorepo.testLines)} / ${formatInteger(report.current.ratios.monorepo.runtimeLines)} lignes)`,
    `- Monorepo test lines: Web/Mobile ${formatInteger(report.current.ratios.monorepo.appTestLines)}, `
      + `E2E ${formatInteger(report.current.ratios.monorepo.e2eTestLines)}, scripts ${formatInteger(report.current.ratios.monorepo.scriptTestLines)}`,
    "",
    "These ratios describe repository volume only; they are not coverage.",
    "",
    "## Quality evidence",
    "",
    `- Top-heavy: **${report.current.quality.topHeavy.status}** — `
      + `${formatInteger(report.current.quality.topHeavy.filesOverReview)} REVIEW, `
      + `${formatInteger(report.current.quality.topHeavy.filesOverHard)} HARD, `
      + `${formatInteger(report.current.quality.topHeavy.filesPreventive)} preventive.`,
    `- Complexity: **${report.current.quality.complexity.status}** — ${report.current.quality.complexity.reason}`,
    `- Cycles: **${report.current.quality.cycles.status}** — ${report.current.quality.cycles.reason}`,
    `- Duplication: **${report.current.quality.duplication.status}** — ${report.current.quality.duplication.reason}`,
    `- Dead code: **${report.current.quality.deadCode.status}** — ${report.current.quality.deadCode.reason}`,
    "",
    "## Monthly history",
    "",
    "| Month | Status | Commit SHA | Web runtime/tests | Mobile runtime/tests | E2E/script tests | Docs lines | Top-heavy REVIEW/HARD |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | --- |",
  );
  for (const point of report.monthly.points) {
    if (!point.inventory) {
      lines.push(`| ${point.month} | ${point.status} | n/a | n/a | n/a | n/a | n/a | n/a |`);
      continue;
    }
    const categories = point.inventory.categories;
    const web = `${formatInteger(categories.web_runtime.physicalLines)} / ${formatInteger(categories.web_tests.physicalLines)}`;
    const mobile = `${formatInteger(categories.mobile_runtime.physicalLines)} / ${formatInteger(categories.mobile_tests.physicalLines)}`;
    const transverseTests = `${formatInteger(categories.e2e_tests.physicalLines)} / ${formatInteger(categories.script_tests.physicalLines)}`;
    const docs = categories.documentation.physicalLines;
    const topHeavy = `${formatInteger(point.quality.topHeavy.filesOverReview)} / `
      + formatInteger(point.quality.topHeavy.filesOverHard);
    lines.push(
      `| ${point.month} | ${point.status} | \`${point.commit.sha}\` | ${web} | ${mobile} | `
        + `${transverseTests} | ${formatInteger(docs)} | ${topHeavy} |`,
    );
  }
  lines.push("", "## 30 / 90 day changes", "", "| Window | Base commit | Base date | Files | Bytes | Physical lines |", "| --- | --- | --- | ---: | ---: | ---: |");
  for (const window of [30, 90]) {
    const point = report.windows[String(window)];
    if (!point || point.status !== "MEASURED") {
      lines.push(`| ${window} days | n/a | n/a | n/a | n/a | n/a |`);
      continue;
    }
    lines.push(`| ${window} days | \`${point.base.resolved}\` | ${point.base.committedAtUtc} | ${formatDelta(point.delta.files)} | ${formatDelta(point.delta.bytes)} | ${formatDelta(point.delta.physicalLines)} |`);
  }
  lines.push("", "## Definitions and limits", "", `- Physical lines: ${definitions.physicalLines}`, `- Bytes: ${definitions.bytes}`, `- Monthly point: ${definitions.monthlyPoint}`, "- Missing months and insufficient history are reported explicitly; no estimate is substituted.", "- Complexity, cycles, duplication and dead-code are not projected across history. They remain NOT_MEASURED unless an exact-SHA compatible proof is available.", "- No threshold, baseline, coverage result or automatic repository change is created by this report.", "");
  return `${lines.join("\n")}\n`;
}
