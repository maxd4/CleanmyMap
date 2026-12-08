import { describe, expect, it } from "vitest";
import { buildAnnuaireViewHref, resolveAnnuaireView } from "./annuaire-view";

describe("annuaire URL contract", () => {
  it("keeps the canonical three views and default", () => {
    expect(resolveAnnuaireView(undefined)).toBe("organization");
    expect(resolveAnnuaireView("directory")).toBe("directory");
    expect(resolveAnnuaireView("map")).toBe("map");
    expect(resolveAnnuaireView("unknown")).toBe("organization");
    expect(resolveAnnuaireView(["map", "directory"])).toBe("organization");
  });
  it("opens legacy map anchors without overriding an explicit tab", () => {
    expect(resolveAnnuaireView(null, "#reseau-cleanwalks")).toBe("map");
    expect(resolveAnnuaireView("directory", "#actors")).toBe("directory");
  });
  it("keeps unrelated parameters and drops incompatible anchors", () => {
    const url = new URL("https://example.test/sections/annuaire?source=legacy&tab=map#actors");
    expect(buildAnnuaireViewHref(url, "directory")).toBe("/sections/annuaire?source=legacy&tab=directory");
    expect(buildAnnuaireViewHref(url, "map")).toBe("/sections/annuaire?source=legacy&tab=map#actors");
  });
});
