import { describe, expect, it } from "vitest";
import { FORMALITIES_RULE_VERIFIED_ON, qualifyActionFormalities, type ActionFormalitiesFacts } from "./qualification";
import type { AdministrativeFormalityRule } from "./rules";

const parisFacts: ActionFormalitiesFacts = {
  territory: { countryCode: "FR", jurisdictionEvidence: "metropolitan_point", code: "FR-75", label: "Paris" },
  publicSpace: "public_domain", manager: { kind: "paris_city", label: "Ville de Paris" }, isCleanwalk: true,
  isPublicRoadwayActivity: false, isCortegeOrGathering: false, isItinerant: false, isClaiming: false,
  hasInstallations: false, requiresPhysicalOccupation: false, localCustomaryUse: false, largeCrowdOrComplexInstallations: false,
};

function testRule(params: { id: string; scope: AdministrativeFormalityRule["scope"]; formalityId: string }): AdministrativeFormalityRule {
  return {
    id: params.id, scope: params.scope, rulesetVersion: `test-${params.id}`,
    contract: {
      authority: { kind: "unknown", label: "À identifier" }, requirementStatus: "recommended", procedureKind: "information_only",
      officialSource: null, verifiedAt: FORMALITIES_RULE_VERIFIED_ON, deadline: null, destination: null, requiredInformation: [],
    },
    qualifies: () => ({
      formalities: [{
        id: params.formalityId, requirementStatus: "recommended", procedureKind: "information_only",
        competentAuthority: { kind: "unknown", label: "À identifier" }, recipient: null, source: null, supportingSources: [],
        scope: "Test territorial", justification: "Règle de test", deadline: null, officialChannel: null,
        requestedInformation: [], requestedDocuments: [],
      }],
      unresolvedQuestions: [],
    }),
  };
}

describe("national and additional territorial scopes", () => {
  const lyonFacts: ActionFormalitiesFacts = {
    ...parisFacts,
    territory: {
      countryCode: "FR", code: "FR-69", label: "Lyon", jurisdictionEvidence: "metropolitan_point",
      department: { code: "69", label: "Rhône" },
      commune: { codeInsee: "69123", label: "Lyon" },
      arrondissement: { code: "69388", label: "Lyon 8e" },
    },
    manager: { kind: "unknown", label: null },
  };

  it("accumulates demonstrated national obligations while keeping local uncertainty", () => {
    const result = qualifyActionFormalities({
      ...lyonFacts, isPublicRoadwayActivity: true, isCortegeOrGathering: true,
      localCustomaryUse: false, requiresPhysicalOccupation: true,
    });
    expect(result.formalities.filter(item => item.requirementStatus === "required").map(item => item.id))
      .toEqual(["national-public-roadway-declaration", "national-public-domain-occupation-title"]);
    expect(result.formalities.some(item => item.requirementStatus === "unknown")).toBe(true);
  });

  it("does not infer a manifestation from itinerancy or an unknown customary-use exception", () => {
    const result = qualifyActionFormalities({
      ...lyonFacts, isItinerant: true, isPublicRoadwayActivity: true,
      isCortegeOrGathering: true, localCustomaryUse: "unknown",
      requiresPhysicalOccupation: false,
    });
    expect(result.formalities.some(item => item.requirementStatus === "required")).toBe(false);
  });

  it("does not require national procedures without a resolved French department", () => {
    const result = qualifyActionFormalities({
      ...lyonFacts, territory: { countryCode: "FR", code: "FR-unknown", label: "À préciser" },
      requiresPhysicalOccupation: true,
    });
    expect(result.formalities.some(item => item.requirementStatus === "required")).toBe(false);
  });

  it("does not infer a national obligation from a persisted department or route anchor", () => {
    const result = qualifyActionFormalities({
      ...lyonFacts, territory: { ...lyonFacts.territory, jurisdictionEvidence: undefined },
      isPublicRoadwayActivity: true, isCortegeOrGathering: true,
      localCustomaryUse: false, requiresPhysicalOccupation: true,
    });
    expect(result.formalities.some(item => item.requirementStatus === "required")).toBe(false);
  });

  it("matches arrondissement scopes only with the correct parent commune", () => {
    const rule = testRule({
      id: "lyon-8", scope: { kind: "arrondissement", countryCode: "FR", communeCode: "69123", arrondissementCode: "69388" },
      formalityId: "lyon-8-support",
    });
    expect(qualifyActionFormalities(lyonFacts, [rule]).formalities[0].id).toBe("lyon-8-support");
    expect(qualifyActionFormalities({
      ...lyonFacts, territory: { ...lyonFacts.territory, commune: { codeInsee: "75056", label: "Paris" } },
    }, [rule]).formalities[0].id).not.toBe("lyon-8-support");
  });

  it("matches an EPCI independently of the commune name", () => {
    const rule = testRule({
      id: "nantes-metropole", scope: { kind: "epci", countryCode: "FR", epciCode: "244400404" },
      formalityId: "nantes-support",
    });
    expect(qualifyActionFormalities({
      ...lyonFacts, territory: { ...lyonFacts.territory, epci: { code: "244400404", label: "Nantes Métropole" } },
    }, [rule]).formalities[0].id).toBe("nantes-support");
  });
});
