import { findAiModel, findAiModelArchitectureReference, resolveHosterForModel, type AiModelArchitectureScenario, type AiModelRecord } from "./model-catalog";
import { resolveEcologitsModelReference, resolveEcologitsReferenceIdentity } from "./ecologits-model-reference";
import type { PersonalAiFootprintEstimate, PersonalAiFootprintInput } from "./personal-ai-estimator.types";

interface ResolvedModelContext {
  modelRecord?: AiModelRecord;
  modelDetails?: PersonalAiFootprintEstimate["modelDetails"];
  architectureScenario?: AiModelArchitectureScenario;
  availableArchitectureScenario?: AiModelArchitectureScenario;
}

export function resolveModelContext(input: PersonalAiFootprintInput, notes: string[]): ResolvedModelContext {
  if (input.architectureResolutionMode === "GENERIC_FALLBACK") {
    const modelRecord = findAiModel(input.modelId);
    notes.push("Aucune architecture centrale qualifiée n'est disponible; recours au scénario générique historique.");
    if (!modelRecord) return {};
    const reference = resolveEcologitsModelReference(modelRecord);
    const availableArchitectureScenario = reference.status === "EXACT_SCALAR"
      ? {
          activeParametersBillion: reference.architecture.activeParametersBillion!,
          totalParametersBillion: reference.architecture.totalParametersBillion!,
          evidence: "ECOLOGITS_EXACT" as const,
          source: reference.source,
          sourceUrls: reference.sourceUrls,
          notes: [],
        }
      : undefined;
    return { modelRecord, availableArchitectureScenario };
  }
  if (input.architectureScenario) return { architectureScenario: input.architectureScenario };
  if (!input.modelId) return {};
  const modelRecord = findAiModel(input.modelId);
  const hoster = resolveHosterForModel(modelRecord, input.hosterOperator);

  if (modelRecord) {
    const reference = resolveEcologitsModelReference(modelRecord);
    const resolvedModelRecord = reference.status === "EXACT_SCALAR"
      ? { ...modelRecord, architecture: reference.architecture }
      : modelRecord;
    if (reference.status === "EXACT_SCALAR") {
      notes.push(`Architecture résolue depuis ${reference.source}; valeurs amont utilisées comme source numérique unique.`);
    } else if (reference.status === "RANGE_OR_WARNING") {
      notes.push(`Référence EcoLogits non substituée pour ${modelRecord.name} (${reference.source}) : ${reference.details.join(" ")} Les intervalles ne sont pas moyennés et ne deviennent pas des paramètres observés.`);
    }
    notes.push(`Modèle identifié : ${modelRecord.name} (Éditeur: ${modelRecord.publisher}, Opérateur/Hébergeur: ${hoster.name}, Licence: ${modelRecord.license}).`);
    return {
      modelRecord: resolvedModelRecord,
      architectureScenario: reference.status === "EXACT_SCALAR"
        ? {
            activeParametersBillion: reference.architecture.activeParametersBillion!,
            totalParametersBillion: reference.architecture.totalParametersBillion!,
            evidence: "ECOLOGITS_EXACT",
            source: reference.source,
            sourceUrls: reference.sourceUrls,
            notes: [],
          }
        : undefined,
      modelDetails: {
        id: resolvedModelRecord.id, name: resolvedModelRecord.name, publisher: resolvedModelRecord.publisher, hoster: hoster.name,
        weightsAvailability: resolvedModelRecord.weightsAvailability, architectureType: resolvedModelRecord.architecture.type,
        totalParametersBillion: resolvedModelRecord.architecture.totalParametersBillion,
        activeParametersBillion: resolvedModelRecord.architecture.activeParametersBillion,
        isReasoningModel: resolvedModelRecord.architecture.isReasoningModel,
      },
    };
  }

  const referenceRecord = findAiModelArchitectureReference(input.modelId);
  if (referenceRecord?.evidence === "ECOLOGITS_REFERENCE") {
    const resolution = resolveEcologitsReferenceIdentity(referenceRecord.ecologitsReference);
    if (resolution.status === "EXACT_SCALAR") {
      return { architectureScenario: {
        activeParametersBillion: resolution.architecture.activeParametersBillion!,
        totalParametersBillion: resolution.architecture.totalParametersBillion!,
        evidence: "ECOLOGITS_EXACT", source: resolution.source, sourceUrls: resolution.sourceUrls, notes: [],
      } };
    }
    if (resolution.status === "RANGE_OR_WARNING" &&
      typeof resolution.architecture.activeParametersBillion === "object" &&
      resolution.architecture.activeParametersBillion !== null &&
      typeof resolution.architecture.totalParametersBillion === "number") {
      return { architectureScenario: {
        activeParametersBillion: resolution.architecture.activeParametersBillion.min,
        totalParametersBillion: resolution.architecture.totalParametersBillion,
        evidence: "ECOLOGITS_ESTIMATE", source: resolution.source, notes: resolution.details,
        confidence: resolution.architecture.confidence,
        sourceUrls: resolution.sourceUrls,
      } };
    }
  }
  if (referenceRecord?.evidence === "EXTERNAL_DOCUMENTED") {
    return { architectureScenario: {
      activeParametersBillion: referenceRecord.architecture.active,
      totalParametersBillion: referenceRecord.architecture.total,
      evidence: "EXTERNAL_DOCUMENTED", source: referenceRecord.source, sourceUrls: referenceRecord.sourceUrls ?? [referenceRecord.source], notes: referenceRecord.limitations,
      reviewedOn: referenceRecord.reviewedOn, confidence: referenceRecord.confidence,
    } };
  }
  if (referenceRecord?.evidence === "EXTERNAL_DOCUMENTED_ASYMMETRIC") {
    const architectureScenario: AiModelArchitectureScenario = {
      activeParametersBillion: referenceRecord.architecture.outputActive,
      totalParametersBillion: referenceRecord.architecture.total,
      evidence: "EXTERNAL_DOCUMENTED",
      source: referenceRecord.source,
      sourceUrls: referenceRecord.sourceUrls ?? [referenceRecord.source],
      notes: [...referenceRecord.limitations, `Architecture asymétrique documentée: ${referenceRecord.architecture.inputActive} B actifs sur les tokens d'entrée et ${referenceRecord.architecture.outputActive} B sur les tokens générés; l'estimateur de génération utilise ${referenceRecord.architecture.outputActive} B actifs.`],
      confidence: "HIGH",
      reviewedOn: referenceRecord.reviewedOn,
    };
    return { architectureScenario };
  }
  if (referenceRecord?.evidence === "CONFLICTING_SOURCES") {
    notes.push(`Sources d'architecture divergentes pour ${referenceRecord.name}; aucun scalaire n'est activé. ${referenceRecord.limitations.join(" ")}`);
  }

  if (referenceRecord?.evidence === "CMM_HYPOTHESIS") {
    notes.push(`Référentiel de scénarios hypothétiques disponible pour ${referenceRecord.name}; aucun scénario n'est choisi automatiquement pour une estimation de déclaration. ${referenceRecord.limitations.join(" ")}`);
    return {};
  }

  notes.push(`Modèle "${input.modelId}" non répertorié dans le catalogue de calcul standard : scénario générique conservé en dernier recours.`);
  return {};
}
