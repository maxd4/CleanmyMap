import type {
  ActionFormalitiesFacts,
  ActionFormalitiesQualification,
} from "./qualification-contract";
export type {
  ActionFormalitiesFacts,
  ActionFormalitiesQualification,
  ActionFormality,
  FormalitiesAuthorityKind,
  FormalitiesOfficialSource,
  FormalitiesTerritory,
  FormalityProcedureKind,
  FormalityRequirementStatus,
} from "./qualification-contract";
import { ACTION_FORMALITIES_SCHEMA_VERSION } from "./qualification-contract";
import {
  PARIS_FORMALITIES_RULE,
  PARIS_NATIONAL_FORMALITIES_RULE,
  qualifyParisFormalities as qualifyParisFormalitiesRule,
} from "./qualification-paris";
import { buildUnknownFormality } from "./qualification-formality";
import {
  qualifyWithAdministrativeRules,
  type AdministrativeFormalityRule,
} from "./rules";
/**
 * Explainable qualification of local administrative formalities.
 *
 * This module qualifies facts supplied by the workflow. It does not submit a
 * dossier, block an action, or assert a duty that the cited official sources
 * do not establish.
 */

export { FORMALITIES_RULE_VERIFIED_ON } from "./qualification-contract";
function qualifyParisFormalities(
  facts: ActionFormalitiesFacts,
): Pick<ActionFormalitiesQualification, "formalities" | "unresolvedQuestions"> {
  return qualifyParisFormalitiesRule(facts);
}

const ACTION_FORMALITIES_RULES: readonly AdministrativeFormalityRule[] = [
  { ...PARIS_FORMALITIES_RULE, qualifies: qualifyParisFormalities },
  PARIS_NATIONAL_FORMALITIES_RULE,
];

function buildUnavailableTerritoryFormality() {
  const formality = buildUnknownFormality(
    "territory-formality-ruleset-unavailable",
    null,
    "Réglementation locale non documentée.",
    "Aucune règle administrative vérifiée n’est intégrée pour ce territoire ou les éléments disponibles ne permettent pas d’établir la juridiction. Vérifiez auprès de l’autorité compétente du lieu. Aucune obligation, dispense ou autorisation n’est déduite.",
  );
  formality.competentAuthority.label = "Autorité locale compétente à vérifier";
  formality.recipient = "Autorité compétente du lieu, à identifier";
  formality.officialChannel = {
    kind: "manager_to_confirm",
    label: "Vérifier auprès de l’autorité compétente du lieu",
    url: null,
  };
  return formality;
}

export function qualifyActionFormalities(
  facts: ActionFormalitiesFacts,
  rules: readonly AdministrativeFormalityRule[] = ACTION_FORMALITIES_RULES,
): ActionFormalitiesQualification {
  const hasVerifiedFrenchTerritorialEvidence =
    facts.territory.countryCode === "FR" &&
    facts.territory.jurisdictionEvidence === "metropolitan_point";
  const applicableRuleCatalog = hasVerifiedFrenchTerritorialEvidence
    ? rules
    : rules.filter((rule) => rule.scope.countryCode !== "FR");
  return qualifyWithAdministrativeRules({
    facts,
    rules: applicableRuleCatalog,
    schemaVersion: ACTION_FORMALITIES_SCHEMA_VERSION,
    fallbackFormality: buildUnavailableTerritoryFormality(),
    fallbackQuestion: "règles locales et autorité compétente à vérifier",
  });
}
