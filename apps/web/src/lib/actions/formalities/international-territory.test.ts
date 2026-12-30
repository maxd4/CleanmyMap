import { describe, expect, it } from "vitest";
import type { ResolvedActionTerritory } from "@/lib/geo/action-territory-resolver";
import type { CountryCode } from "@/lib/user-location-preference";
import { deriveActionFormalitiesFacts } from "./facts";
import { resolvedParisTerritory } from "./formalities-territory.test-fixtures";
import { qualifyActionFormalities } from "./qualification";

const otherCountryCodes: readonly CountryCode[] = ["BE", "CH", "CA", "SN", "PF"];
const nonMetropolitanTerritories: readonly (readonly [string, ResolvedActionTerritory | null])[] = [
  ["Réunion", { commune: { code: "97411", name: "Saint-Denis" }, department: { code: "974", name: "La Réunion" }, region: { code: "04", name: "La Réunion" }, specialTerritory: null, source: "geo.api.gouv.fr" }],
  ["Papeete", null],
];

function expectUnknownFormalities(result: ReturnType<typeof qualifyActionFormalities>) {
  expect(result.formalities).toHaveLength(1);
  const formality = result.formalities[0];
  if (!formality) throw new Error("An unknown jurisdiction must retain one unknown formalities result.");
  expect(formality.id).toBe("territory-formality-ruleset-unavailable");
  expect(formality.requirementStatus).toBe("unknown");
  expect(formality.source).toBeNull();
  expect(formality.scope).toBe("Réglementation locale non documentée.");
  expect(formality.justification).toContain("Vérifiez auprès de l’autorité compétente du lieu");
  expect(result.formalities.some((item) => item.requirementStatus === "required" || item.requirementStatus === "not_required")).toBe(false);
}

function deriveUnknownCountryFacts(
  countryCode: CountryCode,
  resolvedTerritory?: ResolvedActionTerritory | null,
) {
  const facts = deriveActionFormalitiesFacts({
    actionCountryCode: countryCode,
    resolvedPoint: Boolean(resolvedTerritory),
    resolvedTerritory,
  });
  expect(facts.territory.countryCode).toBe(countryCode);
  expectUnknownFormalities(qualifyActionFormalities(facts));
  return facts;
}

describe("international action territories", () => {
  for (const countryCode of otherCountryCodes) {
    it(`does not infer French formalities for ${countryCode}`, () => {
      const facts = deriveUnknownCountryFacts(countryCode);
      const country = facts.territory.administrativeAreas?.[0];
      expect(country).toMatchObject({
        source: "organizer_selected",
        type: "country",
        code: countryCode,
        parentCode: null,
      });
    });
  }

  it("keeps an unknown country unknown and rejects a conflicting French geocoder result", () => {
    const unknown = deriveActionFormalitiesFacts({});
    const conflict = deriveActionFormalitiesFacts({
      actionCountryCode: "BE",
      resolvedPoint: true,
      resolvedTerritory: {
        commune: { code: "75056", name: "Paris" },
        department: { code: "75", name: "Paris" },
        region: { code: "11", name: "Île-de-France" },
        specialTerritory: { code: "FR-PARIS", name: "Paris" },
        source: "geo.api.gouv.fr",
      },
    });

    expect(unknown.territory).toMatchObject({ countryCode: null, locationStatus: "unknown", code: "unknown" });
    expect(conflict.territory).toMatchObject({ countryCode: "BE", locationStatus: "uncertain" });
    expect(conflict.territory.jurisdictionEvidence).toBeUndefined();
    expect(conflict.territory.administrativeAreas).toEqual([
      expect.objectContaining({ source: "organizer_selected", type: "country", code: "BE" }),
    ]);
    expect(qualifyActionFormalities(conflict).formalities[0]?.requirementStatus).toBe("unknown");
  });

  it("preserves French metropolitan evidence and administrative identifiers", () => {
    const facts = deriveActionFormalitiesFacts({
      actionCountryCode: "FR",
      resolvedPoint: true,
      resolvedTerritory: resolvedParisTerritory(),
    });

    expect(facts.territory.countryCode).toBe("FR");
    expect(facts.territory.jurisdictionEvidence).toBe("metropolitan_point");
    const commune = facts.territory.administrativeAreas?.find((area) => area.type === "commune");
    const department = facts.territory.administrativeAreas?.find((area) => area.type === "department");
    expect(commune).toEqual({
      source: "geo.api.gouv.fr",
      type: "commune",
      code: "75056",
      label: "Paris",
      parentCode: "75",
    });
    expect(department).toEqual({
      source: "geo.api.gouv.fr",
      type: "department",
      code: "75",
      label: "Paris",
      parentCode: "11",
    });
  });

  for (const [label, resolvedTerritory] of nonMetropolitanTerritories) {
    it(`does not inherit metropolitan rules for ${label}`, () => {
      const facts = deriveUnknownCountryFacts("FR", resolvedTerritory);
      expect(facts.territory.jurisdictionEvidence).toBeUndefined();
    });
  }
});
