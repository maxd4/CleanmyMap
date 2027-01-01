import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IdentityName } from "./identity-name";

describe("IdentityName", () => {
  it("renders the previous handle as a separate presentation element", () => {
    const markup = renderToStaticMarkup(createElement(IdentityName, { label: "Nouveau", previousHandle: "ancien_1" }));

    expect(markup).toContain("Nouveau");
    expect(markup).toContain("<span class=\"ml-1 text-slate-500\">[ex ancien_1]</span>");
  });

  it("omits the suffix when there is no active previous handle", () => {
    const markup = renderToStaticMarkup(createElement(IdentityName, { label: "Nouveau", previousHandle: null }));

    expect(markup).toContain("Nouveau");
    expect(markup).not.toContain("[ex ");
  });
});
