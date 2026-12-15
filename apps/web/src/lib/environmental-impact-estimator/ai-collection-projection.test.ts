import { describe, expect, it } from "vitest";
import { resolveAiCollectionProjection } from "./ai-collection-projection";
import { personalAiSnapshotIdentity } from "./personal-ai-snapshot-identity";
import type { PersonalAiFootprintEstimate } from "./personal-ai-estimator";

describe("AI collection projection", () => {
  it("preserves unknown targets and provides only conditional V2 quantities", () => {
    expect(resolveAiCollectionProjection(null)).toBeNull();
    expect(resolveAiCollectionProjection(-1)).toBeNull();
    const projection = resolveAiCollectionProjection(1);
    expect(projection).not.toBeNull();
    expect(projection?.realizableTarget.carbon).toBeNull();
    expect(projection?.wasteKg).toBeGreaterThanOrEqual(0);
    expect(projection?.requiredPersonHours).toBeGreaterThanOrEqual(0);
  });
  it("binds results and qualifications while ignoring calculation time", async () => {
    const snapshot = { generatedAt: "first", version: "v1", physicalTotals: { operationalKgCo2e: 1 } } as PersonalAiFootprintEstimate;
    const same = { ...snapshot, generatedAt: "second" };
    const changed = { ...snapshot, version: "v2" };
    expect(await personalAiSnapshotIdentity(snapshot)).toBe(await personalAiSnapshotIdentity(same));
    expect(await personalAiSnapshotIdentity(snapshot)).not.toBe(await personalAiSnapshotIdentity(changed));
  });
});
