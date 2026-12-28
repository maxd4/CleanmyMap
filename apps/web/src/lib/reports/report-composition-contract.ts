import type { ModuleState, ReportModuleId } from "./report-pdf-data";

/** Module ownership for chapters shared by the native PDF and external AI package. */
export const REPORT_CHAPTER_MODULE: Readonly<Record<string, ReportModuleId | null>> = {
  "synthese-executive": null,
  "resultats-terrain": null,
  "perimetre-rapport": null,
  "cartographie-impact": "dataAndCartography",
  "contexte-local": "dataAndCartography",
  "indicateurs-environnementaux": "transparencyAndMethods",
  "communaute-mobilisation": "rawData",
  "methodologie-fiabilite": "transparencyAndMethods",
  "gouvernance-transparence": "transparencyAndMethods",
  "sources-et-limites": "transparencyAndMethods",
  "details-spatiaux": "dataAndCartography",
  "tendance-mensuelle-detaillee": "dataAndCartography",
  "actions-mises-en-avant": "dataAndCartography",
  "glossaire-simplifie": "detailedFiles",
  annexes: "detailedFiles",
};

export function getReportModuleChapterIds(module: ReportModuleId): string[] {
  return Object.entries(REPORT_CHAPTER_MODULE)
    .filter(([, owner]) => owner === module)
    .map(([id]) => id);
}

export function selectReportCompositionParts<T extends { id?: string }>(
  chapters: readonly T[],
  modules: ModuleState,
): T[] {
  return chapters.filter((chapter) => {
    const id = chapter.id;
    if (!id || !Object.hasOwn(REPORT_CHAPTER_MODULE, id)) return false;
    const requiredModule = REPORT_CHAPTER_MODULE[id];
    return requiredModule === null || (requiredModule !== undefined && modules[requiredModule]);
  });
}
