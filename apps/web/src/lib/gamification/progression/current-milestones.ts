import { ECONOMY_MILESTONE_XP } from "./economy-calibration";
import {
  CURRENT_GAMIFICATION_RULES_REVISION,
  CURRENT_GAMIFICATION_RULES_VERSION,
  type GamificationVisibility,
  type MilestoneDefinition,
  type SchoolCollectiveRecognitionDefinition,
  type ActionCollectiveRecognitionDefinition,
} from "./progression-types";
import { ENGAGEMENT_MILESTONES } from "./engagement-expansion-policy";

type CurrentMilestoneInput = Omit<
  MilestoneDefinition,
  | "category"
  | "progressionId"
  | "xpPolicy"
  | "badgeId"
  | "milestoneId"
  | "visibility"
  | "rulesVersion"
  | "introducedInRulesRevision"
> & { visibility?: GamificationVisibility; introducedInRulesRevision?: number };

function defineCurrentMilestone(input: CurrentMilestoneInput): MilestoneDefinition {
  const hasXp = input.xpAwarded > 0;
  return {
    ...input,
    category: hasXp ? "XP_MILESTONE" : "BADGE_ONLY",
    progressionId: null,
    xpPolicy: hasXp
      ? { kind: "fixed_one_shot", amount: input.xpAwarded }
      : {
          kind: "none",
          reason: "Jalon one-shot CURRENT sans XP supplémentaire.",
        },
    badgeId: input.id,
    milestoneId: input.id,
    visibility: input.visibility ?? "current_user",
    rulesVersion: CURRENT_GAMIFICATION_RULES_VERSION,
    introducedInRulesRevision:
      input.introducedInRulesRevision ?? 1,
  };
}

export const CURRENT_MILESTONES = [
  defineCurrentMilestone({ id: "premiere_trace_utile", legacyId: "first_trace_utile", label: "Première trace utile", description: "Jalon historique conservé pour les preuves déjà enregistrées.", sourceDomain: "compatibilité historique des événements de validation", factKey: "legacy_first_trace", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "trace_fondatrice", label: "Trace fondatrice", description: "Badge compagnon d’une première boucle de terrain démontrée.", sourceDomain: "parcours de préparation et post-action validé", factKey: "boucle_bouclee", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "boucle_bouclee", label: "Boucle bouclée", description: "Première action préparée, réalisée après le parcours de préparation puis validée.", sourceDomain: "actions + préparation démontrée + post-action validée", factKey: "boucle_bouclee", xpAwarded: ECONOMY_MILESTONE_XP.boucle_bouclee, oneShot: true, introducedInRulesRevision: 17 }),
  defineCurrentMilestone({ id: "mobilisateur", label: "Mobilisateur", description: "Première action ouverte aux inscriptions de groupe avec un autre participant confirmé.", sourceDomain: "actions + publication de groupe + action_participants.confirmed", factKey: "mobilisateur", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "donnee_exemplaire", label: "Donnée exemplaire", description: "Première action validée avec un grade qualité A au moment de la validation.", sourceDomain: "snapshot qualité de validation des actions", factKey: "donnee_exemplaire", xpAwarded: ECONOMY_MILESTONE_XP.donnee_exemplaire, oneShot: true }),
  defineCurrentMilestone({ id: "parcours_documente", label: "Parcours documenté", description: "Première action validée avec une géométrie exploitable et une provenance vérifiable.", sourceDomain: "géométrie d’action et provenance canonique", factKey: "parcours_documente", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "mesure_tracable", label: "Mesure traçable", description: "Première action validée avec une mesure environnementale et une provenance conformes.", sourceDomain: "mesures déchets et mégots selon le contrat CURRENT", factKey: "mesure_tracable", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "tri_documente", label: "Tri documenté", description: "Première action validée avec une ventilation canonique multi-flux réelle.", sourceDomain: "ventilation canonique des déchets", factKey: "tri_documente", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "formalites_preparees", label: "Formalités préparées", description: "Première action dont les formalités requises sont préparées et finalisées dans le workflow.", sourceDomain: "qualification applicable + workflow des formalités", factKey: "formalites_preparees", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "esprit_collectif", label: "Esprit collectif", description: "Première quote-part positive maintenue dans le collectif ou apportée à une structure autorisée par le participant.", sourceDomain: "participation confirmée + décision personnelle explicite + quote-part canonique positive", factKey: "collective_contribution_confirmed", xpAwarded: 0, oneShot: true, introducedInRulesRevision: 19 }),
  defineCurrentMilestone({ id: "participation_retrouvee", label: "Participation retrouvée", description: "Première réclamation post-action finalement confirmée selon le workflow CURRENT.", sourceDomain: "action_participants.confirmed + participation_source=post_action_claim", factKey: "participation_retrouvee", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "parrainage_utile", label: "Parrainage utile", description: "Première contribution utile confirmée d’un invité issu d’une filiation valide.", sourceDomain: "filiation + referral_contributions validées", factKey: "first_invitee_contribution", xpAwarded: 0, oneShot: true }),
  defineCurrentMilestone({ id: "premiere_moderation", label: "Première modération", description: "Premier dossier de modération éligible réellement résolu.", sourceDomain: "admin_operations_audit / dossiers de modération uniques", factKey: "premiere_moderation", xpAwarded: 0, oneShot: true, visibility: "authorized_moderation", introducedInRulesRevision: 17 }),
  defineCurrentMilestone({ id: "premiere_validation_participation", label: "Première validation de participation", description: "Première décision réussie sur une participation ou une réclamation.", sourceDomain: "admin_operations_audit / action_participants", factKey: "premiere_validation_participation", xpAwarded: ECONOMY_MILESTONE_XP.premiere_validation_participation, oneShot: true, visibility: "authorized_moderation", introducedInRulesRevision: 17 }),
  defineCurrentMilestone({ id: "premiere_correction_impact_justifiee", label: "Première correction d’impact justifiée", description: "Première correction d’impact réussie et motivée selon le contrat de modération.", sourceDomain: "admin_operations_audit / correct_impact", factKey: "premiere_correction_impact_justifiee", xpAwarded: ECONOMY_MILESTONE_XP.premiere_correction_impact_justifiee, oneShot: true, visibility: "authorized_moderation", introducedInRulesRevision: 17 }),
  defineCurrentMilestone({ id: "moderateur_polyvalent", label: "Modérateur polyvalent", description: "Dossiers résolus dans les familles action, participation et clean place.", sourceDomain: "admin_operations_audit / familles de dossiers résolus", factKey: "moderateur_polyvalent", xpAwarded: ECONOMY_MILESTONE_XP.moderateur_polyvalent, oneShot: true, visibility: "authorized_moderation", introducedInRulesRevision: 17 }),
  defineCurrentMilestone({ id: "spogomi_first_referee", label: "Premier arbitrage certifié", description: "Première mission d’arbitrage SPOGOMI effectivement réalisée et certifiée dans l’historique du compte.", sourceDomain: "spogomi_recognition_attestations(kind=referee,status=certified) + identité SPOGOMI vérifiée", factKey: "spogomi_first_referee_certified", xpAwarded: ECONOMY_MILESTONE_XP.spogomi_first_referee, oneShot: true, introducedInRulesRevision: 17 }),
  ...ENGAGEMENT_MILESTONES.map((milestone) => defineCurrentMilestone({
    id: `engagement_milestone:${milestone.id}` as const,
    label: milestone.label,
    description: "Accomplissement transversal fondé sur des preuves métier complètes et réconciliables.",
    sourceDomain: "engagement expansion policy + preuves métier qualifiées",
    factKey: `engagement_milestone:${milestone.id}`,
    xpAwarded: milestone.xp,
    oneShot: true,
    introducedInRulesRevision: CURRENT_GAMIFICATION_RULES_REVISION,
  })),
] as const satisfies readonly MilestoneDefinition[];

/**
 * Recognition attached to one validated school action. These definitions are
 * deliberately outside the user progression/event model: they never create
 * XP, a student account, a ranking, or a personal badge balance.
 */
export const CURRENT_SCHOOL_COLLECTIVE_RECOGNITIONS = [
  {
    id: "school_first_mission",
    label: "Première mission scolaire",
    description: "Action scolaire confirmée, réalisée puis approuvée dans son parcours complet.",
    sourceDomain: "action scolaire confirmée + action validée",
    factKey: "school_action_validated",
    badgeId: "school_first_mission",
    visibility: "action_collective",
    rulesVersion: CURRENT_GAMIFICATION_RULES_VERSION,
    introducedInRulesRevision: 17,
    xpAwarded: 0,
    xpPolicy: {
      kind: "none",
      reason: "Reconnaissance collective descriptive attachée à l’action, sans XP individuel.",
    },
    oneShot: true,
    scope: "action",
  },
  {
    id: "school_documented_sorting",
    label: "Tri documenté",
    description: "Action scolaire approuvée avec une ventilation multi-flux effectivement documentée.",
    sourceDomain: "action scolaire validée + ventilation canonique des déchets",
    factKey: "school_action_documented_sorting",
    badgeId: "school_documented_sorting",
    visibility: "action_collective",
    rulesVersion: CURRENT_GAMIFICATION_RULES_VERSION,
    introducedInRulesRevision: 17,
    xpAwarded: 0,
    xpPolicy: {
      kind: "none",
      reason: "Reconnaissance collective descriptive attachée à l’action, sans XP individuel.",
    },
    oneShot: true,
    scope: "action",
  },
  {
    id: "school_field_debrief",
    label: "Bilan de terrain",
    description: "Action scolaire approuvée avec une participation valide et un résultat collectif traçable.",
    sourceDomain: "action scolaire validée + participation catégorisée + mesure tracée",
    factKey: "school_action_field_debrief",
    badgeId: "school_field_debrief",
    visibility: "action_collective",
    rulesVersion: CURRENT_GAMIFICATION_RULES_VERSION,
    introducedInRulesRevision: 17,
    xpAwarded: 0,
    xpPolicy: {
      kind: "none",
      reason: "Reconnaissance collective descriptive attachée à l’action, sans XP individuel.",
    },
    oneShot: true,
    scope: "action",
  },
] as const satisfies readonly SchoolCollectiveRecognitionDefinition[];

export const CURRENT_INTERSTRUCTURE_COOPERATION = {
  id: "interstructure_cooperation",
  label: "Coopération interstructures",
  description: "Action finalisée admissible réunissant au moins deux structures contributives explicitement sélectionnées.",
  sourceDomain: "actions finalisées + structures contributives canoniques sélectionnées",
  factKey: "validated_interstructure_collection",
  badgeId: "interstructure_cooperation",
  visibility: "action_collective",
  rulesVersion: CURRENT_GAMIFICATION_RULES_VERSION,
  introducedInRulesRevision: 19,
  xpAwarded: 0,
  xpPolicy: { kind: "none", reason: "Reconnaissance collective attachée à l’action, sans XP." },
  oneShot: true,
  scope: "action",
} as const satisfies ActionCollectiveRecognitionDefinition;
