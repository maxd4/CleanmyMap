import { describe, expect, it } from "vitest";
import { ReportsServiceQuotas } from "./reports-service-quotas";

describe("ReportsServiceQuotas", () => {
  it("shows unavailable projection and keeps the visualization in quota-only mode", () => {
    const element = ReportsServiceQuotas({ data: { available: false, services: [], impactTotals: null } as never, isFrench: true });
    expect(element.props.children[0].props.children[0].props.children).toBe("Quotas des services");
    expect(element.props.children[1].props.role).toBe("alert");
    expect(element.props.children[2].props).toMatchObject({ githubStats: null, initialTab: "quota", displayMode: "quota" });
  });

  it("uses English copy when the public projection is available", () => {
    const element = ReportsServiceQuotas({ data: { available: true, services: [], impactTotals: null } as never, isFrench: false });
    expect(element.props.children[0].props.children[0].props.children).toBe("Service quotas");
    expect(element.props.children[1]).toBeNull();
  });
});
