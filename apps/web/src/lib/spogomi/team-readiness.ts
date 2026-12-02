export type SpogomiTeamReadinessFilter = "all" | "validated" | "awaiting" | "incomplete" | "without_referee";
export type SpogomiTeamReadinessLabel = "validated" | "awaiting" | "incomplete" | "needs_review" | "unavailable" | "informational" | "draft";

export type SpogomiTeamReadinessItem = {
  teamId: string;
  persisted: boolean;
  staleDraft: boolean;
  activeCompetitorCount: number;
  label: SpogomiTeamReadinessLabel;
  reasons: string[];
  validated: boolean;
  awaiting: boolean;
  incomplete: boolean;
  withoutReferee: boolean;
};

type Validation = {
  valid: boolean;
  status?: string;
  activeCompetitorCount?: number;
  verifiedIdentityCount?: number;
  quizProofCount: number;
  teamChallengeSubmitted: boolean;
  teamChallengeDecision: string;
  teamRefereeStatus: string;
  teamChallengeSource?: string;
} | null;

export function projectSpogomiTeamReadiness(params: {
  divisionType: "casual" | "world_cup";
  teams: Array<{ id: string; currentCompetitorIds?: string[] }>;
  persisted: { available: boolean; teams: Array<{ teamId: string; activeCompetitorCount: number; activeCompetitorIds?: string[]; validation: Validation }> } | null;
  refereeAssignments: Array<{ teamId: string; status: string }>;
  casualMinimumMembers?: number | null;
}) {
  const persistedById = new Map((params.persisted?.teams ?? []).map((item) => [item.teamId, item]));
  const refereeById = new Map(params.refereeAssignments.map((item) => [item.teamId, item.status]));
  const items = params.teams.map((team): SpogomiTeamReadinessItem => {
    const snapshot = persistedById.get(team.id);
    if (!snapshot) {
      return { teamId: team.id, persisted: false, staleDraft: false, activeCompetitorCount: 0, label: "draft", reasons: ["Composition de brouillon non enregistrée; aucun statut métier ne lui est attribué."], validated: false, awaiting: false, incomplete: false, withoutReferee: false };
    }
    const reasons: string[] = [];
    const activeCompetitorCount = snapshot.activeCompetitorCount;
    const currentIds = team.currentCompetitorIds;
    const persistedIds = snapshot.activeCompetitorIds;
    const sortedCurrentIds = currentIds ? [...currentIds].sort() : null;
    const sortedPersistedIds = persistedIds ? [...persistedIds].sort() : null;
    const staleDraft = Boolean(sortedCurrentIds && sortedPersistedIds && (sortedCurrentIds.length !== sortedPersistedIds.length || sortedCurrentIds.some((id, index) => id !== sortedPersistedIds[index])));
    const withoutReferee = refereeById.get(team.id) !== "assigned";
    const incomplete = params.divisionType === "world_cup"
      ? activeCompetitorCount < 3
      : activeCompetitorCount < (params.casualMinimumMembers ?? 1);
    if (params.divisionType === "world_cup") {
      if (activeCompetitorCount !== 3) reasons.push(`Exactement 3 compétiteurs actifs sont requis; ${activeCompetitorCount} actuellement.`);
      if (withoutReferee) reasons.push("Aucune attribution d’arbitre actif et valide n’est disponible.");
      if (!params.persisted?.available || !snapshot.validation) {
        reasons.push("Données de validation indisponibles; aucun statut validé ne peut être confirmé.");
      } else {
        const validation = snapshot.validation;
        if (validation.verifiedIdentityCount !== undefined && validation.verifiedIdentityCount !== 3) reasons.push(`Compte CleanMyMap vérifié manquant pour ${Math.max(0, 3 - validation.verifiedIdentityCount)} compétiteur(s).`);
        if (validation.quizProofCount !== 3) reasons.push(`Quiz courant validé manquant pour ${Math.max(0, 3 - validation.quizProofCount)} compétiteur(s).`);
        if (!validation.teamChallengeSubmitted) reasons.push("Aucune soumission actuelle du défi Team n’est enregistrée.");
        else if (validation.teamChallengeDecision === "pending") reasons.push("Le défi Team attend une décision administrative.");
        else if (validation.teamChallengeDecision !== "approved") reasons.push("Le défi Team n’est pas approuvé par un administrateur habilité.");
        if (validation.teamChallengeSource === "collective_application" && validation.teamChallengeDecision === "approved") reasons.push("Le défi Team approuvé lors de la candidature collective est réutilisé; aucune seconde photo n’est requise.");
        if (validation.teamRefereeStatus !== "assigned") reasons.push("L’habilitation ou l’attribution de l’arbitre n’est plus valide.");
        if (!validation.valid && validation.quizProofCount === 3 && validation.teamChallengeDecision === "approved" && validation.teamRefereeStatus === "assigned") reasons.push("Les preuves courantes ne permettent pas de confirmer la validation complète.");
      }
      const awaiting = activeCompetitorCount === 3 && params.persisted?.available === true && snapshot.validation?.teamChallengeSubmitted === true && snapshot.validation.teamChallengeDecision === "pending";
      const validated = activeCompetitorCount === 3 && snapshot.validation?.activeCompetitorCount === 3 && snapshot.validation.verifiedIdentityCount === 3 && snapshot.validation.valid === true && snapshot.validation.quizProofCount === 3 && snapshot.validation.teamChallengeDecision === "approved" && snapshot.validation.teamRefereeStatus === "assigned" && !withoutReferee;
      const unavailable = !params.persisted?.available || !snapshot.validation;
      return { teamId: team.id, persisted: true, staleDraft, activeCompetitorCount, label: incomplete ? "incomplete" : validated ? "validated" : awaiting ? "awaiting" : unavailable ? "unavailable" : "needs_review", reasons, validated, awaiting, incomplete, withoutReferee };
    }
    if (incomplete) reasons.push(`Indicateur informatif : ${activeCompetitorCount} membre(s) actif(s), minimum Casual configuré ${params.casualMinimumMembers ?? 1}.`);
    if (withoutReferee) reasons.push("Indicateur informatif : aucune attribution d’arbitre actif et valide.");
    reasons.push("Casual conserve ses critères actuels; ces indicateurs ne créent pas de blocage de validation.");
    return { teamId: team.id, persisted: true, staleDraft, activeCompetitorCount, label: "informational", reasons, validated: false, awaiting: false, incomplete, withoutReferee };
  });
  const counts = {
    all: params.teams.length,
    validated: items.filter((item) => item.validated).length,
    awaiting: items.filter((item) => item.awaiting).length,
    incomplete: items.filter((item) => item.incomplete).length,
    withoutReferee: items.filter((item) => item.withoutReferee).length,
  };
  return { items, counts };
}

export function filterSpogomiTeamReadiness<T extends { id: string }>(teams: T[], readiness: SpogomiTeamReadinessItem[], filter: SpogomiTeamReadinessFilter): T[] {
  if (filter === "all") return teams;
  const byId = new Map(readiness.map((item) => [item.teamId, item]));
  return teams.filter((team) => {
    const item = byId.get(team.id);
    if (!item) return false;
    if (filter === "validated") return item.validated;
    if (filter === "awaiting") return item.awaiting;
    if (filter === "incomplete") return item.incomplete;
    return item.withoutReferee;
  });
}
