import { describe, expect, it } from "vitest";
import {
  FEEDBACK_PAGE_TARGETS,
  FEEDBACK_PAGE_TARGETS_REVISION,
  resolveFeedbackPageTarget,
  resolveFeedbackPageTargetFromPath,
} from "./feedback-page-targets";

describe("controlled feedback page targets", () => {
  it("resolves only stable ids from the supported target set", () => {
    expect(FEEDBACK_PAGE_TARGETS_REVISION).toBe("act026-feedback-targets-v1");
    expect(resolveFeedbackPageTarget("page-sections-feedback")).toMatchObject({
      route: "/sections/feedback",
    });
    expect(resolveFeedbackPageTarget("page-actions-new")).toMatchObject({
      route: "/actions/new",
    });
    for (const forged of ["/actions/new", "https://evil.example/", "Action map", "page-admin", null]) {
      expect(resolveFeedbackPageTarget(forged)).toBeNull();
    }
    expect(new Set(FEEDBACK_PAGE_TARGETS.map((target) => target.pageId)).size).toBe(
      FEEDBACK_PAGE_TARGETS.length,
    );
  });

  it("maps only a known same-site route and drops arbitrary or dynamic URLs", () => {
    expect(resolveFeedbackPageTargetFromPath("/actions/new?tab=prepare#idea")?.pageId).toBe("page-actions-new");
    expect(resolveFeedbackPageTargetFromPath("https://evil.example/actions/new")).toBeNull();
    expect(resolveFeedbackPageTargetFromPath("/actions/unknown/123")).toBeNull();
  });
});
