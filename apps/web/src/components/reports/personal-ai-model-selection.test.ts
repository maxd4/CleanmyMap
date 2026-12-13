import { describe, expect, it } from "vitest";
import { eligibleAiAccessModes } from "./personal-ai-model-selection";

describe("shared AI selector access modes", () => {
  it("keeps cloud access modes out of local use and local ownership out of cloud use", () => {
    expect(eligibleAiAccessModes("CLOUD")).toEqual(["API", "SUBSCRIPTION", "UNKNOWN"]);
    expect(eligibleAiAccessModes("LOCAL")).toEqual(["LOCAL_OWNED", "UNKNOWN"]);
  });
});
