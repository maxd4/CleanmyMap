import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { hasValidationIssue, RequiredMark } from "./section-contract";

describe("before action section contract", () => {
  it("distinguishes absent, matching and non-matching validation fields", () => {
    expect(hasValidationIssue(undefined, "actionTitle")).toBe(false);
    expect(hasValidationIssue(["actionDate"], "actionTitle")).toBe(false);
    expect(hasValidationIssue(["actionTitle"], "actionTitle")).toBe(true);
  });

  it("renders the required-field mark for accessible form labels", () => {
    expect(renderToStaticMarkup(createElement(RequiredMark))).toContain("Obligatoire");
  });
});
