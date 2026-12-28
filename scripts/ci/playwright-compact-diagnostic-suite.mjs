export function visitSuiteTests(suite, visitor) {
  if (!suite || typeof suite.allTests !== "function") return;
  for (const test of suite.allTests()) visitor(test);
}

export function suiteTestOutcome(test) {
  return typeof test.outcome === "function" ? test.outcome() : test.status;
}

export function passedSuiteScenarioNames(suite, clean) {
  const scenarios = [];
  visitSuiteTests(suite, (test) => {
    const outcome = suiteTestOutcome(test);
    const result = Array.isArray(test.results) ? test.results.at(-1) : null;
    if (outcome !== "expected" || test.expectedStatus !== "passed" || result?.status !== "passed") return;
    const project = test.parent?.project?.()?.name;
    const titles = typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean);
    const scenario = clean([...titles, project].filter(Boolean).join(" › "));
    if (scenario) scenarios.push(scenario);
  });
  return scenarios;
}

export function visitReportSuiteTests(report, visitor) {
  const visit = (node, nodeParents = [], suiteParents = []) => {
    for (const spec of node?.specs ?? []) {
      for (const test of spec.tests ?? []) visitor({ node, spec, test, nodeParents, suiteParents });
    }
    for (const child of node?.suites ?? []) {
      visit(child, [...nodeParents, node.title].filter(Boolean), [...suiteParents, child.title].filter(Boolean));
    }
  };
  for (const root of report?.suites ?? []) visit(root);
}
