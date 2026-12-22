import { AI_MODEL_CATALOG } from "./model-catalog-records";
import { STANDARD_HOSTERS } from "./model-hosters";
import { AI_MODEL_ARCHITECTURE_REFERENCES } from "./model-catalog-architecture-references";
import type { AiModelArchitectureReference, AiModelHoster, AiModelPublisher, AiModelRecord, AiModelSelection, WeightsAvailability } from "./model-catalog-types";
import type { MultimodalCategory } from "./scientific-registry";

export { AI_MODEL_CATALOG } from "./model-catalog-records";
export { STANDARD_HOSTERS } from "./model-hosters";
export { AI_MODEL_ARCHITECTURE_REFERENCES } from "./model-catalog-architecture-references";
export { AI_ACCELERATOR_PROFILES, AI_MODEL_REASONING_CONTROLS, findAiAcceleratorProfile } from "./scientific-registry";
export type { AiAcceleratorProfile, AiModelAttentionArchitecture, AiModelDocumentedConfiguration, AiModelArchitectureScenario } from "./scientific-registry";
export type { AiModelArchitectureReference, AiModelArchitecture, AiModelHoster, AiModelPublisher, AiModelRecord, AiModelSelection, ExecutionEnvironment, WeightsAvailability } from "./model-catalog-types";

/** One canonical selector joins persisted models and lot-2 reference identities without duplicating physics data. */
export function listAiModelSelections(): readonly AiModelSelection[] {
  const known = AI_MODEL_CATALOG.map((model) => ({ id: model.id, name: model.name, publisher: model.publisher, version: model.version }));
  const references = AI_MODEL_ARCHITECTURE_REFERENCES.map((model) => ({
    id: model.id,
    name: model.name,
    publisher: model.publisher,
    version: "version" in model && model.version ? model.version : model.id.split("/").at(-1) ?? model.id,
    ...(model.selectionDetails ? { selectionDetails: model.selectionDetails } : {}),
  }));
  return [...known, ...references.filter((reference) => !known.some((model) => model.id === reference.id))]
    .sort((left, right) => left.publisher.localeCompare(right.publisher) || left.name.localeCompare(right.name));
}

export function findAiModelSelection(modelId: string | null | undefined): AiModelSelection | undefined {
  if (!modelId) return undefined;
  const normalized = modelId.trim().toLowerCase();
  return listAiModelSelections().find((model) => model.id.toLowerCase() === normalized || model.name.toLowerCase() === normalized ||
    AI_MODEL_ARCHITECTURE_REFERENCES.find((reference) => reference.id === model.id)?.aliases.some((alias) => alias.toLowerCase() === normalized));
}

export function findAiModelArchitectureReference(modelId: string | null | undefined): AiModelArchitectureReference | undefined {
  if (!modelId) return undefined;
  const normalized = modelId.trim().toLowerCase();
  return AI_MODEL_ARCHITECTURE_REFERENCES.find((reference) =>
    reference.id.toLowerCase() === normalized || reference.name.toLowerCase() === normalized ||
    reference.aliases.some((alias) => alias.toLowerCase() === normalized),
  );
}

/**
 * Recherche un modèle par son identifiant exact ou un alias normalisé.
 */
export function findAiModel(modelId: string | null | undefined): AiModelRecord | undefined {
  if (!modelId) return undefined;
  const normalized = modelId.trim().toLowerCase();

  return AI_MODEL_CATALOG.find((m) => {
    if (m.id.toLowerCase() === normalized) return true;
    if (m.name.toLowerCase() === normalized) return true;
    // Correspondance suffixe (ex: 'gpt-4o' pour 'openai/gpt-4o')
    if (m.id.toLowerCase().endsWith(`/${normalized}`)) return true;
    return false;
  });
}

/**
 * Recherche stricte : renvoie le modèle ou lance une exception explicite.
 */
export function requireAiModel(modelId: string): AiModelRecord {
  const model = findAiModel(modelId);
  if (!model) {
    throw new Error(
      `Modèle d'IA introuvable dans le catalogue canonique : "${modelId}". Vérifiez l'identifiant ou fournissez des paramètres d'architecture personnalisés.`,
    );
  }
  return model;
}

/**
 * Filtre les modèles du catalogue selon des critères objectifs.
 */
export function listAiModels(filter?: {
  publisher?: AiModelPublisher;
  weightsAvailability?: WeightsAvailability;
  modality?: MultimodalCategory;
  isReasoningModel?: boolean;
}): readonly AiModelRecord[] {
  return AI_MODEL_CATALOG.filter((model) => {
    if (filter?.publisher && model.publisher !== filter.publisher) return false;
    if (filter?.weightsAvailability && model.weightsAvailability !== filter.weightsAvailability) {
      return false;
    }
    if (filter?.modality && !model.supportedModalities.includes(filter.modality)) {
      return false;
    }
    if (
      typeof filter?.isReasoningModel === "boolean" &&
      model.architecture.isReasoningModel !== filter.isReasoningModel
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Résout l'hébergeur pour un modèle sans jamais déduire l'hébergeur effectif de l'éditeur.
 * Si aucun hébergeur n'est explicitement spécifié, renvoie un statut non ambigu "unknown_operator".
 */
export function resolveHosterForModel(
  model: AiModelRecord | undefined,
  hosterId?: string | null,
): AiModelHoster {
  if (!hosterId || hosterId.trim() === "" || hosterId.toLowerCase() === "unknown") {
    return {
      id: "unknown_operator",
      name: "Opérateur cloud / hébergeur non déclaré",
      defaultRegion: "UNKNOWN",
      defaultPue: 1.15,
      isSelfHosted: false,
    };
  }

  const normalized = hosterId.trim().toLowerCase();

  // Recherche dans les hébergeurs possibles déclarés du modèle
  const declaredMatch = model?.possibleHosters.find(
    (h) => h.id.toLowerCase() === normalized || h.name.toLowerCase() === normalized,
  );
  if (declaredMatch) return declaredMatch;

  // Recherche dans les hébergeurs standards
  const standardMatch = Object.values(STANDARD_HOSTERS).find(
    (h) => h.id.toLowerCase() === normalized || h.name.toLowerCase() === normalized,
  );
  if (standardMatch) return standardMatch;

  // Hébergeur personnalisé déclaré par l'utilisateur
  return {
    id: normalized,
    name: hosterId.trim(),
    defaultRegion: "UNKNOWN",
    defaultPue: 1.15,
    isSelfHosted: normalized.includes("local") || normalized.includes("self"),
  };
}
