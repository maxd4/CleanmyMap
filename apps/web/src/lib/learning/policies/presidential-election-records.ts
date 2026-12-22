import "server-only";
import type { ContentValidationRecord } from "@/lib/content/content-validation";
import { type LocalizedText, type PolicyDate } from "./environmental-policy-registry";
import type {
  PresidentialCandidateDocumentationStatus, PresidentialCandidateRecord, PresidentialElectionRecord, PresidentialElectionYear, PresidentialSource,
} from "./presidential-environmental-types";

export const COLLECTED_AT = "2026-11-13";
export const UNKNOWN_DATE: PolicyDate = { value: null, precision: "unknown" };

export const localized = (fr: string, en = fr): LocalizedText => ({ fr, en });

export function validationDraft(id: string, source: PresidentialSource, claim: LocalizedText): ContentValidationRecord {
  return {
    id,
    kind: "environmental",
    status: "draft",
    owner: "CleanMyMap — équipe éditoriale",
    source: {
      name: source.name.fr,
      url: source.url ?? "",
      date: source.publishedAt.value,
      datePrecision: source.publishedAt.precision,
      dateBasis: source.publishedAt.precision === "unknown" ? "unknown" : "document",
    },
    evidenceLevel: "limited",
    lastReviewedAt: null,
    reviewedBy: null,
    claims: {
      fact: [{ id: `${id}-claim`, type: "fact", text: claim }],
      estimate: [],
      recommendation: [],
    },
  };
}

export function sourceRef(input: Partial<PresidentialSource> & Pick<PresidentialSource, "name" | "type" | "documentNature" | "version">): PresidentialSource {
  return {
    type: input.type,
    status: input.status ?? "needs_review",
    name: input.name,
    url: input.url ?? null,
    documentNature: input.documentNature,
    version: input.version,
    publishedAt: input.publishedAt ?? UNKNOWN_DATE,
    page: input.page ?? null,
    checkedAt: input.checkedAt ?? null,
    note: input.note ?? localized("Point d’entrée documentaire à contrôler avant toute publication.", "Documentary entry point to be checked before publication."),
  };
}

export const officialListSources: Record<PresidentialElectionYear, PresidentialSource> = {
  2012: sourceRef({
    type: "SOURCE_PRIMAIRE_ARCHIVEE",
    name: localized("Ministère de l’Intérieur — archives présidentielle 2012", "Ministry of the Interior — 2012 presidential archive"),
    url: "https://www.archives-resultats-elections.interieur.gouv.fr/resultats/PR2012/FE.php",
    documentNature: "candidate_list",
    version: "PR2012-FE",
    publishedAt: UNKNOWN_DATE,
    status: "verified",
    note: localized("Archive officielle des résultats et de la liste du premier tour ; elle ne constitue pas à elle seule une source de programme.", "Official archive of results and the first-round list; it is not by itself a programme source."),
  }),
  2017: sourceRef({
    type: "SOURCE_PRIMAIRE_ARCHIVEE",
    name: localized("Ministère de l’Intérieur — liste des candidats 2017", "Ministry of the Interior — 2017 candidate list"),
    url: "https://www.interieur.gouv.fr/archive/election-presidentielle-2017-liste-des-candidats",
    documentNature: "candidate_list",
    version: "MI-2017-03-23",
    publishedAt: { value: "2017-03-23", precision: "day" },
    status: "verified",
    note: localized("La page rappelle que la liste a été arrêtée par le Conseil constitutionnel ; elle ne constitue pas à elle seule une source de programme.", "The page states that the list was set by the Constitutional Council; it is not by itself a programme source."),
  }),
  2022: sourceRef({
    type: "SOURCE_PRIMAIRE_OFFICIELLE",
    name: localized("CNCCEP — déclarations des candidats 2022", "CNCCEP — 2022 candidate statements"),
    url: "https://www.cnccep.fr/candidats.html",
    documentNature: "candidate_list",
    version: "CNCCEP-2022-candidats",
    publishedAt: UNKNOWN_DATE,
    status: "verified",
    note: localized("Point d’entrée officiel vers les déclarations et professions de foi ; l’extraction des mesures reste individuelle.", "Official entry point to candidate statements and professions of faith; measures still require individual extraction."),
  }),
  2027: sourceRef({
    type: "EN_ATTENTE_DE_PREUVE",
    name: localized("Élection présidentielle 2027 — liste officielle non publiée", "2027 presidential election — official list not published"),
    documentNature: "candidate_list",
    version: "2027-not-published",
    status: "missing",
    note: localized("Aucune candidature officielle ni aucun programme n’est prérempli dans ce corpus.", "No official candidacy or programme is prefilled in this corpus."),
  }),
};

const officialResultSources: Record<PresidentialElectionYear, PresidentialSource | null> = {
  2012: sourceRef({
    type: "SOURCE_PRIMAIRE_ARCHIVEE",
    name: localized("Ministère de l’Intérieur — résultats officiels présidentielle 2012", "Ministry of the Interior — official 2012 presidential results"),
    url: "https://www.archives-resultats-elections.interieur.gouv.fr/resultats/PR2012/FE.php",
    documentNature: "election_result",
    version: "PR2012-FE-2T",
    publishedAt: UNKNOWN_DATE,
    status: "verified",
    note: localized("Résultats officiels du second tour : François Hollande est arrivé en tête avec 51,64 % des suffrages exprimés.", "Official second-round results: François Hollande came first with 51.64% of votes cast."),
  }),
  2017: sourceRef({
    type: "SOURCE_PRIMAIRE_ARCHIVEE",
    name: localized("Ministère de l’Intérieur — résultats officiels présidentielle 2017", "Ministry of the Interior — official 2017 presidential results"),
    url: "https://www.archives-resultats-elections.interieur.gouv.fr/resultats/presidentielle-2017/FE.php",
    documentNature: "election_result",
    version: "PRES2017-FE-2T",
    publishedAt: UNKNOWN_DATE,
    status: "verified",
    note: localized("Résultats officiels du second tour : Emmanuel Macron est arrivé en tête avec 66,10 % des suffrages exprimés.", "Official second-round results: Emmanuel Macron came first with 66.10% of votes cast."),
  }),
  2022: sourceRef({
    type: "SOURCE_PRIMAIRE_ARCHIVEE",
    name: localized("Ministère de l’Intérieur — résultats officiels présidentielle 2022", "Ministry of the Interior — official 2022 presidential results"),
    url: "https://www.archives-resultats-elections.interieur.gouv.fr/resultats/presidentielle-2022/FE.php",
    documentNature: "election_result",
    version: "PRES2022-FE-2T",
    publishedAt: UNKNOWN_DATE,
    status: "verified",
    note: localized("Résultats officiels du second tour : Emmanuel Macron est arrivé en tête avec 58,55 % des suffrages exprimés.", "Official second-round results: Emmanuel Macron came first with 58.55% of votes cast."),
  }),
  2027: null,
};

const officialResultProclamationSources: Record<PresidentialElectionYear, PresidentialSource | null> = {
  2012: sourceRef({
    type: "SOURCE_PRIMAIRE_OFFICIELLE",
    name: localized("Journal officiel — décision du Conseil constitutionnel, résultats 2012", "Official Journal — Constitutional Council decision, 2012 result"),
    url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000025844007",
    documentNature: "election_result",
    version: "JORFTEXT000025844007",
    publishedAt: { value: "2012-05-11", precision: "day" },
    status: "verified",
    note: localized("Décision rendue le 10 mai 2012, publiée au Journal officiel le 11 mai 2012. Ces dates sont distinctes du second tour et de la publication de l’archive du ministère.", "Decision issued on 10 May 2012 and published in the Official Journal on 11 May 2012. These dates are distinct from the second round and the publication of the Ministry archive."),
  }),
  2017: sourceRef({
    type: "SOURCE_PRIMAIRE_OFFICIELLE",
    name: localized("Journal officiel — décision du Conseil constitutionnel, résultats 2017", "Official Journal — Constitutional Council decision, 2017 result"),
    url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000034674096",
    documentNature: "election_result",
    version: "JORFTEXT000034674096",
    publishedAt: { value: "2017-05-11", precision: "day" },
    status: "verified",
    note: localized("Décision rendue le 10 mai 2017, publiée au Journal officiel le 11 mai 2017. Ces dates sont distinctes du second tour et de la publication de l’archive du ministère.", "Decision issued on 10 May 2017 and published in the Official Journal on 11 May 2017. These dates are distinct from the second round and the publication of the Ministry archive."),
  }),
  2022: sourceRef({
    type: "SOURCE_PRIMAIRE_OFFICIELLE",
    name: localized("Journal officiel — décision du Conseil constitutionnel, résultats 2022", "Official Journal — Constitutional Council decision, 2022 result"),
    url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000045682724",
    documentNature: "election_result",
    version: "JORFTEXT000045682724",
    publishedAt: { value: "2022-04-28", precision: "day" },
    status: "verified",
    note: localized("Décision rendue le 27 avril 2022, publiée au Journal officiel le 28 avril 2022. Ces dates sont distinctes du second tour et de la publication de l’archive du ministère.", "Decision issued on 27 April 2022 and published in the Official Journal on 28 April 2022. These dates are distinct from the second round and the publication of the Ministry archive."),
  }),
  2027: null,
};

const candidate = (electionYear: PresidentialElectionYear, id: string, frName: string, partyOrCoalition: string, documentationStatus: PresidentialCandidateDocumentationStatus = "not_collected"): PresidentialCandidateRecord => {
  const source = officialListSources[electionYear];
  return {
    id: `${electionYear}-${id}`,
    electionYear,
    name: localized(frName),
    partyOrCoalition,
    status: "official",
    documentationStatus,
    candidateListSource: source,
    validation: validationDraft(`${electionYear}-${id}-candidate-validation`, source, localized(`Candidature officielle de ${frName} à documenter dans le corpus environnemental.`, `Official candidacy of ${frName} to be documented in the environmental corpus.`)),
  };
};

export const candidateRecords: PresidentialCandidateRecord[] = [
  candidate(2012, "francois-hollande", "François Hollande", "Parti socialiste"),
  candidate(2012, "nicolas-sarkozy", "Nicolas Sarkozy", "Union pour un mouvement populaire"),
  candidate(2012, "eva-joly", "Eva Joly", "Europe Écologie Les Verts"),
  candidate(2012, "marine-le-pen", "Marine Le Pen", "Front national"),
  candidate(2012, "francois-bayrou", "François Bayrou", "Mouvement démocrate"),
  candidate(2012, "jean-luc-melenchon", "Jean-Luc Mélenchon", "Front de gauche"),
  candidate(2012, "nicolas-dupont-aignan", "Nicolas Dupont-Aignan", "Debout la République"),
  candidate(2012, "philippe-poutou", "Philippe Poutou", "Nouveau Parti anticapitaliste"),
  candidate(2012, "nathalie-arthaud", "Nathalie Arthaud", "Lutte ouvrière"),
  candidate(2012, "jacques-cheminade", "Jacques Cheminade", "Solidarité et progrès"),
  candidate(2017, "nicolas-dupont-aignan", "Nicolas Dupont-Aignan", "Debout la France"),
  candidate(2017, "marine-le-pen", "Marine Le Pen", "Front national"),
  candidate(2017, "emmanuel-macron", "Emmanuel Macron", "En Marche !"),
  candidate(2017, "benoit-hamon", "Benoît Hamon", "Parti socialiste"),
  candidate(2017, "nathalie-arthaud", "Nathalie Arthaud", "Lutte ouvrière"),
  candidate(2017, "philippe-poutou", "Philippe Poutou", "Nouveau Parti anticapitaliste"),
  candidate(2017, "jacques-cheminade", "Jacques Cheminade", "Solidarité et progrès"),
  candidate(2017, "jean-lassalle", "Jean Lassalle", "Résistons !"),
  candidate(2017, "jean-luc-melenchon", "Jean-Luc Mélenchon", "La France insoumise"),
  candidate(2017, "francois-asselineau", "François Asselineau", "Union populaire républicaine"),
  candidate(2017, "francois-fillon", "François Fillon", "Les Républicains"),
  candidate(2022, "nathalie-arthaud", "Nathalie Arthaud", "Lutte ouvrière"),
  candidate(2022, "nicolas-dupont-aignan", "Nicolas Dupont-Aignan", "Debout la France"),
  candidate(2022, "anne-hidalgo", "Anne Hidalgo", "Parti socialiste", "draft"),
  candidate(2022, "yannick-jadot", "Yannick Jadot", "Europe Écologie Les Verts", "draft"),
  candidate(2022, "jean-lassalle", "Jean Lassalle", "Résistons !"),
  candidate(2022, "marine-le-pen", "Marine Le Pen", "Rassemblement national", "draft"),
  candidate(2022, "emmanuel-macron", "Emmanuel Macron", "La République en marche", "draft"),
  candidate(2022, "jean-luc-melenchon", "Jean-Luc Mélenchon", "La France insoumise", "draft"),
  candidate(2022, "valerie-pecresse", "Valérie Pécresse", "Les Républicains", "draft"),
  candidate(2022, "philippe-poutou", "Philippe Poutou", "Nouveau Parti anticapitaliste"),
  candidate(2022, "fabien-roussel", "Fabien Roussel", "Parti communiste français", "draft"),
  candidate(2022, "eric-zemmour", "Éric Zemmour", "Reconquête !"),
];

const electionOutcome: Record<PresidentialElectionYear, Pick<PresidentialElectionRecord, "resultSource" | "secondRoundDate" | "resultProclamationDate" | "resultProclamationSource" | "electedCandidateId" | "mandate">> = {
  2012: {
    resultSource: officialResultSources[2012],
    secondRoundDate: { value: "2012-05-06", precision: "day" },
    resultProclamationDate: { value: "2012-05-10", precision: "day" },
    resultProclamationSource: officialResultProclamationSources[2012],
    electedCandidateId: "2012-francois-hollande",
    mandate: { start: { value: "2012", precision: "year" }, end: { value: "2017", precision: "year" }, status: "completed" },
  },
  2017: {
    resultSource: officialResultSources[2017],
    secondRoundDate: { value: "2017-05-07", precision: "day" },
    resultProclamationDate: { value: "2017-05-10", precision: "day" },
    resultProclamationSource: officialResultProclamationSources[2017],
    electedCandidateId: "2017-emmanuel-macron",
    mandate: { start: { value: "2017", precision: "year" }, end: { value: "2022", precision: "year" }, status: "completed" },
  },
  2022: {
    resultSource: officialResultSources[2022],
    secondRoundDate: { value: "2022-04-24", precision: "day" },
    resultProclamationDate: { value: "2022-04-27", precision: "day" },
    resultProclamationSource: officialResultProclamationSources[2022],
    electedCandidateId: "2022-emmanuel-macron",
    mandate: { start: { value: "2022", precision: "year" }, end: { value: "2027", precision: "year" }, status: "ongoing" },
  },
  2027: {
    resultSource: null,
    secondRoundDate: null,
    resultProclamationDate: null,
    resultProclamationSource: null,
    electedCandidateId: null,
    mandate: null,
  },
};

export const election = (year: PresidentialElectionYear): PresidentialElectionRecord => ({
  year,
  label: localized(`Présidentielle ${year}`, `${year} presidential election`),
  candidateListStatus: year === 2027 ? "not_published" : "official_list",
  candidateListSource: officialListSources[year],
  ...electionOutcome[year],
  candidateIds: candidateRecords.filter((record) => record.electionYear === year).map((record) => record.id),
});
export const electionRecords: PresidentialElectionRecord[] = ([2012, 2017, 2022, 2027] as PresidentialElectionYear[]).map(election);
