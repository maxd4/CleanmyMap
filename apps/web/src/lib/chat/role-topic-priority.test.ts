import { describe, expect, it } from "vitest";
import { getChatTopicPresentationGroups } from "./topic-presentation";
import { prioritizeChatTopics } from "./role-topic-priority";
import { canAccessChatChannel } from "./channels";

const cases = [
  ["benevole", ["relais_associatif", "besoin_ressources", "coordination_secteur"], false],
  ["coordinateur", ["coordination_secteur", "relais_associatif", "besoin_ressources"], false],
  ["scientifique", ["besoin_ressources", "coordination_secteur", "relais_associatif"], false],
  ["entreprise", ["besoin_ressources", "relais_associatif", "coordination_secteur"], false],
  ["elu", ["coordination_secteur", "besoin_ressources", "relais_associatif"], true],
  ["admin", ["coordination_secteur", "relais_associatif", "besoin_ressources"], true],
  ["max", ["coordination_secteur", "relais_associatif", "besoin_ressources"], true],
] as const;

describe("messaging role presentation", () => {
  it.each(cases)("orders all three community groups for %s without widening permissions", (role, expectedOrder, institutional) => {
    const groups = getChatTopicPresentationGroups("community");
    const result = prioritizeChatTopics(groups, role, "community");
    expect(result.map(group => group.id)).toEqual(expectedOrder);
    expect(result.flatMap(group => group.topicIds).sort()).toEqual(groups.flatMap(group => group.topicIds).sort());
    expect(result.flatMap(group => group.topicIds)).not.toContain("spogomi");
    expect(canAccessChatChannel("admin_elu", { roleLabel: role, hasArrondissement: false, hasGreaterParisZone: false, zoneContext: null })).toBe(institutional);
  });

  it("preserves original order for non-community channels, unknown/null roles, and unmapped groups", () => {
    const communityGroups = getChatTopicPresentationGroups("community");
    const territoryGroups = getChatTopicPresentationGroups("territory");

    expect(prioritizeChatTopics(territoryGroups, "benevole", "territory")).toBe(territoryGroups);
    expect(prioritizeChatTopics(communityGroups, null, "community")).toBe(communityGroups);
    expect(prioritizeChatTopics(communityGroups, "unknown_role", "community")).toBe(communityGroups);

    const withExtra = [
      ...communityGroups,
      { ...communityGroups[0], id: "custom" as never, label: "Extra", description: "Extra", topicIds: ["custom_topic" as never] },
    ];
    const ordered = prioritizeChatTopics(withExtra, "benevole", "community");
    expect(ordered.at(-1)?.id).toBe("custom");
  });
});
