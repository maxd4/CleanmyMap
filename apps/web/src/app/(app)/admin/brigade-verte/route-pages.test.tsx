import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checkCreatorAccess: vi.fn(),
  searchEligibleActions: vi.fn(),
  isActionEligibleForBrigadeVerte: vi.fn(),
  getQualificationWithHistory: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock("@/lib/admin/access", () => ({ checkCreatorAccess: mocks.checkCreatorAccess }));
vi.mock("@/lib/brigade-verte/brigade-verte-service", () => ({
  searchEligibleActions: mocks.searchEligibleActions,
  isActionEligibleForBrigadeVerte: mocks.isActionEligibleForBrigadeVerte,
  getQualificationWithHistory: mocks.getQualificationWithHistory,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));

import BrigadePage, { metadata as brigadeMetadata } from "./page";
import ActionDetailPage, { metadata as detailMetadata } from "./[actionId]/page";

describe("Brigade Verte admin routes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("checks creator access before loading the route queue", async () => {
    mocks.checkCreatorAccess.mockRejectedValue(new Error("access denied"));
    await expect(BrigadePage({})).rejects.toThrow("access denied");
    expect(mocks.searchEligibleActions).not.toHaveBeenCalled();
  });

  it("checks creator access before loading an action detail", async () => {
    mocks.checkCreatorAccess.mockRejectedValue(new Error("access denied"));
    await expect(ActionDetailPage({ params: Promise.resolve({ actionId: "action-1" }) })).rejects.toThrow("access denied");
    expect(mocks.isActionEligibleForBrigadeVerte).not.toHaveBeenCalled();
  });

  it("retains route metadata for both pages", () => {
    expect(brigadeMetadata.title).toContain("Brigade Verte");
    expect(detailMetadata.title).toContain("Brigade Verte");
  });
});
