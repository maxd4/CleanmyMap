import type {
  QuestHintAiScope,
  QuestHintSourceKind,
  QuestLocale,
} from "@/lib/gamification/quest/quest-types";

const QUEST_COPY = {
  fr: {
    title: "Collection d’exploration",
    progressLabel: (discovered: number, total: number) =>
      `${discovered} / ${total} découvert(s)`,
    keysLabel: (keys: number) => `${keys} clé(s) disponible(s)`,
    savedLabel: (count: number) => `${count} sans indice`,
    availableStatus: "Emplacement disponible",
    discoveredStatus: "Découvert",
    noHintAvailable: "Aucun indice disponible pour cet emplacement.",
    openSlotAction: "Consulter",
    unlockNextHintAction: (cost: number) =>
      cost === 0 ? "Afficher le niveau 1 (gratuit)" : `Débloquer le niveau suivant (${cost} clé${cost > 1 ? "s" : ""})`,
    locationRecallTitle: "Rappel de l’emplacement",
    finalHintTitle: "Indice associé",
    phaseTwoButton: "Ouvrir l’espace dédié",
    introTitle: "Nouvelle collection débloquée",
    introBody: (total: number) =>
      `Cette collection optionnelle regroupe ${total} éléments à découvrir au fil de votre navigation. Elle reste indépendante du classement public et de l’impact terrain.`,
    discoveryTitle: "Élément découvert",
    firstHintLabel: "Indice associé",
    xpLabel: (xp: number) => `+${xp} XP`,
    bonusKeyLabel: "+1 clé (sans indice)",
    closeAction: "Fermer",
    introSeenAction: "Compris",
    signInRequired: "Connectez-vous pour charger votre progression.",
    loadingLabel: "Chargement de la collection…",
    requestError: "La demande n’a pas abouti. Réessayez.",
    retryAction: "Réessayer",
    phaseTwoUnlockedTitle: "Tableau de bord détaillé",
    phaseTwoUnlockedHint:
      "Tous les éléments de la première étape sont rassemblés ici.",
    phaseTwoSolvedBadge: "Terminé",
    phaseTwoPendingBadge: "En cours",
    aiScope: {
      ai_direct: "Aide IA directe possible",
      ai_help: "Aide IA partielle",
      ai_resistant: "Observation humaine requise",
    } satisfies Record<QuestHintAiScope, string>,
    sourceKind: {
      web: "Site Web",
      repo: "Dépôt public",
      hybrid: "Hybride",
    } satisfies Record<QuestHintSourceKind, string>,
  },
  en: {
    title: "Exploration collection",
    progressLabel: (discovered: number, total: number) =>
      `${discovered} / ${total} discovered`,
    keysLabel: (keys: number) => `${keys} key(s) available`,
    savedLabel: (count: number) => `${count} without hints`,
    availableStatus: "Available slot",
    discoveredStatus: "Discovered",
    noHintAvailable: "No hint available for this slot.",
    openSlotAction: "View",
    unlockNextHintAction: (cost: number) =>
      cost === 0 ? "Show level 1 (free)" : `Unlock next level (${cost} key${cost > 1 ? "s" : ""})`,
    locationRecallTitle: "Location reminder",
    finalHintTitle: "Linked clue",
    phaseTwoButton: "Open dedicated view",
    introTitle: "New collection unlocked",
    introBody: (total: number) =>
      `This optional collection contains ${total} items to discover while exploring. It remains separate from public rankings and field impact.`,
    discoveryTitle: "Item discovered",
    firstHintLabel: "Linked clue",
    xpLabel: (xp: number) => `+${xp} XP`,
    bonusKeyLabel: "+1 key (no hint)",
    closeAction: "Close",
    introSeenAction: "Got it",
    signInRequired: "Sign in to load your progress.",
    loadingLabel: "Loading collection…",
    requestError: "The request could not be completed. Try again.",
    retryAction: "Retry",
    phaseTwoUnlockedTitle: "Detailed dashboard",
    phaseTwoUnlockedHint:
      "Every item from the first stage is gathered here.",
    phaseTwoSolvedBadge: "Completed",
    phaseTwoPendingBadge: "In progress",
    aiScope: {
      ai_direct: "Direct AI help possible",
      ai_help: "Partial AI help",
      ai_resistant: "Human observation required",
    } satisfies Record<QuestHintAiScope, string>,
    sourceKind: {
      web: "Website",
      repo: "Public repo",
      hybrid: "Hybrid",
    } satisfies Record<QuestHintSourceKind, string>,
  },
} as const;

export function getQuestCopy(locale: QuestLocale) {
  return QUEST_COPY[locale];
}
