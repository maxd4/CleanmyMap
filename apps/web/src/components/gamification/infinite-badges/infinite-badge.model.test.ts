import { describe, expect, it } from "vitest";
import { buildInfiniteBadgeModel } from "./infinite-badge.model";
import { projectEconomyVisualGrades } from "@/lib/gamification/progression/economy-badge-grades";

describe("InfiniteBadge view model", () => {
  it("preserves generic levels, ranks, state, thresholds and progress", () => {
    const model = buildInfiniteBadgeModel({ icon: "star", title: "Étoile", total: 15, step: 10 });

    expect(model.level).toBe(1);
    expect(model.displayTitle).toBe("Étoile");
    expect(model.displayIcon).toBe("star");
    expect(model.next).toBe(20);
    expect(model.progress).toBe(0.5);
    expect(model.state).toBe("actif");
  });

  it("uses the canonical action progression and family labels", () => {
    const model = buildInfiniteBadgeModel({ icon: "star", title: "Actions", total: 3, step: 100, family: "actions" });

    const grades = projectEconomyVisualGrades("organisation", "organisation", 3);
    expect(model.level).toBe(grades.current?.rank);
    expect(model.displayTitle).toBe(grades.current?.label);
    expect(model.next).toBe(grades.next.threshold);
  });

  it("converts the canonical action percentage to the badge ring fraction", () => {
    const model = buildInfiniteBadgeModel({ icon: "star", title: "Actions", total: 4, step: 100, family: "actions" });

    const grades = projectEconomyVisualGrades("organisation", "organisation", 4);
    expect(model.progress).toBeCloseTo((4 - (grades.current?.threshold ?? 0)) / (grades.next.threshold - (grades.current?.threshold ?? 0)));
  });

  it("uses the qualified V3 exploration grade for the place alias", () => {
    const model = buildInfiniteBadgeModel({ icon: "star", title: "Lieux", total: 50, step: 5, family: "lieux" });
    const grades = projectEconomyVisualGrades("exploration", "exploration", 50);
    expect(model.displayTitle).toBe(grades.current?.label);
    expect(model.next).toBe(grades.next.threshold);
  });

  it("uses the same explorer grade as the V3 catalog", () => {
    const model = buildInfiniteBadgeModel({
      icon: "star",
      title: "Exploration",
      total: 15,
      step: 5,
      family: "explorer",
    });

    const grades = projectEconomyVisualGrades("exploration", "exploration", 15);
    expect(model.displayTitle).toBe(grades.current?.label);
    expect(model.displayRank).toBe(grades.current?.label);
    expect(model.currentBadgeId).toBe(grades.current?.id);
    expect(model.nextBadgeId).toBe(grades.next.id);
  });

  it("uses the common gem scale for moderation", () => {
    const model = buildInfiniteBadgeModel({
      icon: "shield-check",
      title: "Modération",
      total: 3,
      step: 1,
      family: "moderation",
    });

    const grades = projectEconomyVisualGrades("moderation", "moderation", 3);
    expect(model.level).toBe(grades.current?.rank);
    expect(model.displayRank).toBe(grades.current?.label);
    expect(model.next).toBe(grades.next.threshold);
  });

  it("keeps an unstarted grade distinct from an acquired grade", () => {
    const model = buildInfiniteBadgeModel({ icon: "star", title: "Participation", total: 0, step: 1, family: "participant" });
    expect(model.currentBadgeId).toBeNull();
    expect(model.next).toBe(1);
    expect(model.progress).toBe(0);
    expect(model.displayTitle).toBe("Participation");
  });

  it("handles a generic display without a usable step", () => {
    expect(buildInfiniteBadgeModel({ icon: "star", title: "Impact", total: 0, step: 0 }).progress).toBe(0);
  });
});
