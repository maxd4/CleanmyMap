import type { ApiAuthorizationContract } from "./api-authorization-contract.types";

export const collectionDistributionAuthorizationContract = {
  "environmental-goals": {
    GET: {
      expected: "Only the owner or authorized organization manager reads reconciled goal balances",
      dimensions: ["authentication", "ownership", "business permission"],
      actual: "requireAuthenticatedAccess and syncGoalBalance check the actor and reconcile in the SQL RPC",
      evidence: ["requireAuthenticatedAccess", "syncGoalBalance", "private, no-store"], evidenceScope: "module",
    },
    POST: {
      expected: "Only authorized actors adopt, allocate, revoke or publish goals",
      dimensions: ["authentication", "ownership", "business permission", "audit"],
      actual: "requireAuthenticatedAccess gates strict commands; adoptGoal and syncGoalBalance use authorized SQL RPCs",
      evidence: ["requireAuthenticatedAccess", "adoptGoal", "syncGoalBalance", "private, no-store"], evidenceScope: "module",
    },
  },
  "collection-distribution": {
    GET: {
      expected: "A participant reads only their own collection balance",
      dimensions: ["authentication", "ownership"],
      actual: "requireCollectionDistributionAccess supplies the actor to readPersonalCollectionDistribution, which limits actions to the actor",
      evidence: ["requireCollectionDistributionAccess", "readPersonalCollectionDistribution", "private, no-store"],
      evidenceScope: "module",
    },
  },
  "actions/[actionId]/collection-distribution": {
    GET: {
      expected: "Participants read their own allocation; authorized managers and administrators can inspect scoped decision audits",
      dimensions: ["authentication", "ownership", "business permission", "audit"],
      actual: "requireCollectionDistributionAccess supplies the actor to readCollectionDistribution and read_collection_part_audit; only the holder's projection or authorized audit is returned",
      evidence: ["requireCollectionDistributionAccess", "readCollectionDistribution", "read_collection_part_audit", "private, no-store"],
      evidenceScope: "module",
    },
    PUT: {
      expected: "An eligible participant chooses one beneficiary; authorized managers can correct scoped decisions with a reason",
      dimensions: ["authentication", "ownership", "business permission", "audit"],
      actual: "requireCollectionDistributionAccess and setCollectionDistribution delegate to set_collection_part_decision, which checks source and decision revisions, actor, destination and scope under lock",
      evidence: ["requireCollectionDistributionAccess", "setCollectionDistribution", "private, no-store"],
      evidenceScope: "module",
    },
  },
  "organizations/[organizationId]/collection-distribution": {
    GET: {
      expected: "Organization owners and managers read only authorized aggregate distribution and contribution settings",
      dimensions: ["authentication", "business permission", "ownership"],
      actual: "requireCollectionDistributionAccess supplies the actor to readOrganizationCollectionDistribution and readExternalCollectionParts, with organization authorization in SQL",
      evidence: ["requireCollectionDistributionAccess", "readOrganizationCollectionDistribution", "readExternalCollectionParts", "private, no-store"],
      evidenceScope: "module",
    },
    PUT: {
      expected: "Only organization owners and managers can enable external contributions",
      dimensions: ["authentication", "business permission", "audit"],
      actual: "requireCollectionDistributionAccess and setExternalCollectionParts use set_external_collection_parts with a locked organization permission check",
      evidence: ["requireCollectionDistributionAccess", "setExternalCollectionParts", "private, no-store"],
      evidenceScope: "module",
    },
  },
} as const satisfies ApiAuthorizationContract;
