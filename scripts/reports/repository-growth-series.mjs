function monthEndEpochSeconds(year, monthIndex) {
  return Math.floor(Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999) / 1000);
}

function monthLabel(year, monthIndex) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

function completeMonthAnchor(epochSeconds) {
  const date = new Date(epochSeconds * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const end = monthEndEpochSeconds(year, month);
  if (epochSeconds < end) {
    return month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 };
  }
  return { year, month };
}

export function buildMonthlySeries({ commits, anchorEpochSeconds, months, measureRef, selectCommitAtOrBefore }) {
  const anchor = completeMonthAnchor(anchorEpochSeconds);
  const points = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(anchor.year, anchor.month - offset, 1));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const endEpochSeconds = monthEndEpochSeconds(year, month);
    const point = {
      month: monthLabel(year, month),
      monthEndUtc: new Date(endEpochSeconds * 1000).toISOString(),
    };
    const selected = selectCommitAtOrBefore(commits, endEpochSeconds);
    if (!selected) {
      point.status = "MISSING_HISTORY";
      point.commit = null;
      point.inventory = null;
      point.quality = null;
      points.push(point);
      continue;
    }
    const measured = measureRef(selected.sha);
    points.push({
      ...point,
      status: "MEASURED",
      commit: { sha: selected.sha, committedAtUtc: new Date(selected.epochSeconds * 1000).toISOString() },
      inventory: measured.inventory,
      quality: measured.quality,
    });
  }
  return points;
}

function metricDelta(current, base) {
  if (current === null || base === null || current === undefined || base === undefined) {
    return { absolute: null, relative: null };
  }
  return {
    absolute: current - base,
    relative: base === 0 ? null : (current - base) / base,
  };
}

export function compareMeasures(current, base, categoryOrder) {
  const categories = {};
  for (const category of categoryOrder) {
    const currentCategory = current.categories[category];
    const baseCategory = base.categories[category];
    categories[category] = {
      files: metricDelta(currentCategory.files, baseCategory.files),
      bytes: metricDelta(currentCategory.bytes, baseCategory.bytes),
      physicalLines: metricDelta(currentCategory.physicalLines, baseCategory.physicalLines),
    };
  }
  return {
    files: metricDelta(current.totals.files, base.totals.files),
    bytes: metricDelta(current.totals.bytes, base.totals.bytes),
    physicalLines: metricDelta(current.totals.physicalLines, base.totals.physicalLines),
    categories,
  };
}

function ratio(numerator, denominator) {
  return denominator === 0 ? null : numerator / denominator;
}

export function testRuntimeRatio(inventory, interpretation) {
  const web = inventory.categories.web_runtime.physicalLines;
  const mobile = inventory.categories.mobile_runtime.physicalLines;
  const webTests = inventory.categories.web_tests.physicalLines;
  const mobileTests = inventory.categories.mobile_tests.physicalLines;
  const e2e = inventory.categories.e2e_tests.physicalLines;
  const scriptTests = inventory.categories.script_tests.physicalLines;
  const appRuntimeLines = (web ?? 0) + (mobile ?? 0);
  const appTestLines = (webTests ?? 0) + (mobileTests ?? 0);
  const monorepoTestLines = appTestLines + (e2e ?? 0) + (scriptTests ?? 0);
  return {
    web: {
      runtimeFiles: inventory.categories.web_runtime.files,
      runtimeLines: web,
      testFiles: inventory.categories.web_tests.files,
      testLines: webTests,
      testRuntimeRatio: ratio(webTests, web),
    },
    mobile: {
      runtimeFiles: inventory.categories.mobile_runtime.files,
      runtimeLines: mobile,
      testFiles: inventory.categories.mobile_tests.files,
      testLines: mobileTests,
      testRuntimeRatio: ratio(mobileTests, mobile),
    },
    monorepo: {
      runtimeFiles: inventory.categories.web_runtime.files + inventory.categories.mobile_runtime.files,
      runtimeLines: appRuntimeLines,
      testFiles: inventory.categories.web_tests.files + inventory.categories.mobile_tests.files + inventory.categories.e2e_tests.files + inventory.categories.script_tests.files,
      testLines: monorepoTestLines,
      testRuntimeRatio: ratio(monorepoTestLines, appRuntimeLines),
      appTestLines,
      e2eTestLines: e2e,
      scriptTestLines: scriptTests,
    },
    // Compatibility alias for consumers that predate the explicit monorepo key.
    allRuntime: ratio(monorepoTestLines, appRuntimeLines),
    transverse: {
      e2e: inventory.categories.e2e_tests,
      scriptTests: inventory.categories.script_tests,
      scriptsCi: inventory.categories.scripts_ci,
      sharedInfrastructure: inventory.categories.shared_infrastructure,
    },
    interpretation,
  };
}
