import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";

const WCAG_22_AA_TAGS = Object.freeze([
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
]);

const MAX_NODES_PER_RULE = 8;

function describeRule(rule: {
  id: string;
  impact?: string | null;
  help: string;
  helpUrl: string;
  nodes: Array<{ target: unknown }>;
}) {
  return {
    id: rule.id,
    impact: rule.impact,
    help: rule.help,
    helpUrl: rule.helpUrl,
    targets: rule.nodes.slice(0, MAX_NODES_PER_RULE).map((node) => node.target),
    omittedNodes: Math.max(0, rule.nodes.length - MAX_NODES_PER_RULE),
  };
}

export async function assertWcag22Aa(
  page: Page,
  testInfo: TestInfo,
  renderedState: string,
): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags([...WCAG_22_AA_TAGS])
    .analyze();

  const violations = results.violations.map(describeRule);
  const needsHumanReview = results.incomplete.map(describeRule);
  const attachmentName = `axe-wcag22aa-${renderedState.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

  await testInfo.attach(attachmentName, {
    body: JSON.stringify({
      standard: "WCAG 2.2 AA automated axe rules",
      tags: WCAG_22_AA_TAGS,
      renderedState,
      violations,
      needsHumanReview,
      limits: "Axe does not establish full WCAG conformance; incomplete rules and criteria without reliable automation need human review.",
    }, null, 2),
    contentType: "application/json",
  });

  if (needsHumanReview.length > 0) {
    testInfo.annotations.push({
      type: "axe-human-review",
      description: `${renderedState}: ${needsHumanReview.length} axe rule(s) require manual review; see ${attachmentName}.`,
    });
  }

  const ruleIds = [...new Set(violations.map(({ id }) => id))].sort().join(",") || "none";
  expect(
    violations,
    `AXE_WCAG22_AA_VIOLATION renderedState=${renderedState} axeRules=${ruleIds}`,
  ).toEqual([]);
}
