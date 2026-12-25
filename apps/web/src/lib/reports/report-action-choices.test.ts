import { describe, expect, it } from "vitest";
import type { ActionDataContract } from "@/lib/actions/data-contract";
import { buildReportActionChoices } from "./report-action-choices";

function action(id: string, actionDate: string, overrides: Record<string, unknown> = {}): ActionDataContract {
  return {
    id,
    type: "action",
    status: "approved",
    publishedAt: "2026-01-02T00:00:00.000Z",
    moderationVisibility: "visible",
    dates: { observedAt: actionDate },
    location: { label: `Lieu ${id}` },
    metadata: { actionPhase: "post_action_complete", preparationData: { actionTitle: `Action ${id}` } },
    ...overrides,
  } as unknown as ActionDataContract;
}

describe("report action choices", () => {
  it("puts confirmed user participations first, then sorts by business date and removes duplicates", () => {
    const choices = buildReportActionChoices([
      action("other-new", "2026-11-02"),
      action("mine-old", "2026-01-01"),
      action("mine-new", "2026-11-01"),
      action("other-new", "2026-11-02"),
      action("pending", "2026-12-01", { status: "pending" }),
      action("missing-date", "not-a-date"),
    ], new Set(["mine-old", "mine-new"]));

    expect(choices.map(({ actionId, participated }) => [actionId, participated])).toEqual([
      ["mine-new", true],
      ["mine-old", true],
      ["other-new", false],
    ]);
  });
});
