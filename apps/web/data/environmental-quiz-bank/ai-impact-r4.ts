import type { QuizQuestion } from "../../src/lib/learning/quiz/quiz-question-contract.ts";
import { buildQuizErrorGrid, type QuizErrorTypeId } from "../../src/lib/learning/quiz/quiz-error-grid.ts";
import type { QuizQuestionLocalizedFields } from "../../src/lib/learning/quiz/quiz-i18n.ts";

type R4Question = Pick<QuizQuestion,
  "id" | "category" | "question" | "answer" | "options" | "explanation" | "reasoningType" | "format" | "sourceUrl" | "sourceLabel" | "sourceType" | "confidenceLevel" | "needsReview" | "reviewTarget" | "misconception" | "feedbackCorrect" | "feedbackWrong"
>;

const R4_ENGLISH_CONTENT: Record<string, { question: string; options: readonly string[]; explanation: string; sourceLabel: string }> = {
  "r4-r01": {
    question: "ADEME says that one cigarette butt can pollute up to 500 litres of water. What can we conclude from the reference used by CleanMyMap?",
    options: [
      "It illustrates a potential pollution risk, not water consumed, saved or cleaned.",
      "Every collected cigarette butt restores exactly 500 litres of drinking water.",
      "Every collected cigarette butt automatically avoids treating 500 litres of wastewater.",
      "The figure measures the water used to make a cigarette filter.",
    ],
    explanation: "ADEME describes potential pollution. CleanMyMap keeps 500 L per cigarette butt as a conventional proxy for water risk; it is not a measure of consumption, a volume actually cleaned or guaranteed water savings.",
    sourceLabel: "ADEME — Stop cigarette butts in public spaces (page accessed 11 December 2026)",
  },
  "r4-r02": {
    question: "In the National Recycling Review 2012–2021 scenario for recycled plastic incorporated into production, how should the carbon and water results be read?",
    options: [
      "The assessed scenario can be favourable for carbon while remaining unfavourable for water resource use.",
      "A carbon benefit always guarantees net water savings in every recycling stream.",
      "Carbon and water results are the same indicator and can be added together.",
      "The scenario proves that plastic recycling is always unfavourable for carbon.",
    ],
    explanation: "The report assesses a defined stream and scenario, whose boundaries can produce different signs for different indicators. This result cannot be generalised to every resin, region or process.",
    sourceLabel: "ADEME — National Recycling Review 2012–2021, environmental assessment (published 2024)",
  },
  "r4-r03": {
    question: "Which flow unit matters when applying a National Recycling Review benefit to recycled material?",
    options: [
      "Recycled feedstock actually incorporated into production, within the study boundary.",
      "Any mass collected, even when its composition, sorting or destination is unknown.",
      "The mass put in a bin marked recyclable before sorting.",
      "The waste weight multiplied by the number of people at the collection event.",
    ],
    explanation: "The report distinguishes collection, sorting, preparation, losses and incorporation. Collected waste is not necessarily regenerated and used in place of primary material; without evidence of the downstream flow, the incorporation benefit cannot be assigned.",
    sourceLabel: "ADEME — National Recycling Review 2012–2021, environmental assessment (published 2024)",
  },
  "r4-r04": {
    question: "A net water estimate for recycling is requested, but the flow composition and applicable factor are unknown. Which result is justified?",
    options: [
      "NA until the composition, factor and comparable system boundary are established.",
      "The average of plastic, glass and aluminium factors, even though their shares are unknown.",
      "Zero litres because no measurement is available.",
      "The 500 L per cigarette butt proxy applied to all collected material.",
    ],
    explanation: "An unknown value is not zero. Without composition, destination and a compatible water factor, contributions cannot be calculated or replaced with an invented average.",
    sourceLabel: "CleanMyMap — AI footprint scope and methodology",
  },
  "r4-r05": {
    question: "An API endpoint identifies a provider and model but not the execution region. Which electricity intensity should be assigned?",
    options: [
      "No region can be inferred from the endpoint alone; the region and its electricity mix remain unknown until documented.",
      "The electricity mix of the country where the provider is headquartered.",
      "The French mix because the user's app is in French.",
      "The global average mix presented as a measurement of the actual region.",
    ],
    explanation: "A model or endpoint identity does not prove where computation physically runs. CleanMyMap must keep the region unknown rather than substitute a headquarters location or arbitrary mix.",
    sourceLabel: "CleanMyMap — AI footprint scope and methodology",
  },
  "r4-r06": {
    question: "In glass recycling, when can cullet reduce the use of primary resources?",
    options: [
      "When it is collected, prepared to the required quality and actually incorporated into a suitable glass production process.",
      "As soon as a glass item is put in a bin, regardless of its quality or destination.",
      "Only when glass is crushed and used without sorting in a new product.",
      "At every collection, even when cullet is exported or sent to another stream.",
    ],
    explanation: "ADEME describes collection, cullet preparation, quality checks and incorporation. Cullet rates depend on glass type, outlets and quality; collected glass alone does not guarantee substitution of primary material.",
    sourceLabel: "ADEME — National Recycling Review 2012–2021, environmental assessment (published 2024)",
  },
  "r4-r07": {
    question: "Why should a National Recycling Review benefit for recycled aluminium not be assigned to all collected metal?",
    options: [
      "The benefit applies to the secondary flow incorporated in the assessed scenario, after collection and preparation.",
      "Because secondary aluminium never avoids the use of primary material.",
      "Because collecting aluminium is already a measure of CO₂ avoided, without any downstream step.",
      "Because the aluminium factor can also be applied to glass and plastic.",
    ],
    explanation: "The factor belongs to a specific material, unit and study boundary. Collection alone proves neither preparation yield, incorporation nor equivalent substitution of primary aluminium.",
    sourceLabel: "ADEME — National Recycling Review 2012–2021, environmental assessment (published 2024)",
  },
  "r4-r08": {
    question: "Under what conditions can the declared cigarette butt recycling factor be used?",
    options: [
      "Only in an opt-in simulation, if a qualified recycling stream accepts the cigarette butt and the supplier factor remains labelled as not independently verified by an LCA.",
      "Apply it to every cigarette butt collected, whatever its final destination.",
      "Treat it as an independently verified LCA and a realised carbon credit.",
      "Activate it for incineration or collection without proof that a recycling stream accepted the material.",
    ],
    explanation: "The historical register lists a supplier-declared factor of 63 kg CO₂ for 18,000 cigarette butts (3.5 g each). It remains declared, not independently LCA-verified and opt-in only: a qualified stream, acceptance and a compatible destination must be documented. It does not apply to incineration or collection without a stream; the 500 L proxy remains potential risk, never water savings.",
    sourceLabel: "CleanMyMap — AI footprint scope and methodology",
  },
  "r4-r09": {
    question: "A scenario includes net water consumed in an LCA and litres of water potentially exposed to pollution. Can they be added?",
    options: [
      "No. They represent different mechanisms and system boundaries and must remain separate.",
      "Yes. Litres are always interchangeable regardless of the indicator.",
      "Yes, after subtracting the risk proxy from the consumed volume.",
      "Yes, if the water is measured in the same country, even without a shared counterfactual.",
    ],
    explanation: "Water consumed by a process and a volume potentially exposed to pollution describe different things. No net total can be calculated by adding or subtracting them without a demonstrated compatible method.",
    sourceLabel: "CleanMyMap — AI footprint scope and methodology",
  },
  "r4-a01": {
    question: "A model card reports a token volume and separately publishes GPU hours and energy or emissions estimates. What do the tokens alone establish?",
    options: [
      "Only the volume of data processed; tokens do not measure energy, which must be read from separate data and assumptions.",
      "Training kWh, by treating each token as a fixed unit of energy.",
      "The ratio of training to usage tokens as a CO₂e ratio.",
      "Training energy by multiplying tokens by the energy of a user request.",
    ],
    explanation: "The Llama 3.1 model card reports tokens as well as GPU hours and energy/emissions estimates with stated assumptions. Tokens alone do not reveal hardware, power, duration, PUE, electricity mix or system boundary; they are not a universal energy proxy.",
    sourceLabel: "Meta — Llama 3.1 Model Card (2024), token and training data reported separately",
  },
  "r4-a02": {
    question: "In a teaching scenario, training energy is divided by a hypothetical number U of users. What does this division change?",
    options: [
      "The illustrative accounting share per person, but neither historical training energy nor its physical measurement.",
      "It erases development energy once U is large enough.",
      "It proves that each user actually consumed the same share of training energy.",
      "It automatically turns an app's subscriber count into users of this specific model.",
    ],
    explanation: "U is a deliberate assumption, not a measured model audience. Division illustrates an accounting allocation; historical total energy remains unchanged and this allocation is not added to an individual's footprint.",
    sourceLabel: "CleanMyMap — AI footprint scope and allocation rules",
  },
  "r4-a03": {
    question: "A quantised or distilled version is described as lighter. What evidence supports a conclusion about energy payback?",
    options: [
      "A qualified incremental cost and measured savings for a comparable task, with the same acceptable boundary and quality.",
      "The word quantisation appearing in the model card.",
      "The number of training tokens used for the derived model.",
      "A shorter distillation phase than full pre-training, without usage measurements.",
    ],
    explanation: "Quantisation, distillation and fine-tuning are distinct phases, not proof of net savings. A payback threshold needs incremental development energy and measured energy reduction for the same task and boundary at acceptable quality.",
    sourceLabel: "Meta — Llama 3.2 Model Card (2024), distilled versions and post-training phases",
  },
  "r4-a04": {
    question: "A provider reports a market-based value close to zero. Which interpretation avoids confusing it with the physical electricity used?",
    options: [
      "The market-based method reflects contractual instruments; it does not mean that electricity use or physical emissions are zero.",
      "It proves that the data centre used no grid electricity.",
      "It always replaces the location-based method and its physical region.",
      "It measures each request's energy from the electricity contract.",
    ],
    explanation: "The GHG Protocol distinguishes a method based on the grid where consumption occurs from one based on contractual instruments. These accounting methods do not change the physical amount of electricity used.",
    sourceLabel: "GHG Protocol — Scope 2 Guidance, location-based and market-based methods",
  },
  "r4-a05": {
    question: "A study of platform workers describes annotation tasks and varied working conditions. Which conclusion is cautious?",
    options: [
      "These cases highlight labour issues to examine, but do not establish a universal human-impact quantity per token or user.",
      "Every request necessarily requires the same amount of human work.",
      "Token counts reveal annotators' pay and exposure.",
      "A study of the platform economy proves that all AI annotation follows the same conditions.",
    ],
    explanation: "The ILO report covers the wider platform economy, not AI annotation alone. It does not measure a universal relationship between tokens, working time, pay or exposure; these qualitative issues remain distinct from footprint indicators.",
    sourceLabel: "ILO — World Employment and Social Outlook 2021, digital labour platforms",
  },
};

const R4_ERROR_COPY: Partial<Record<QuizErrorTypeId, { misconception: string; correct: string; wrong: string }>> = {
  "manque de nuance": {
    misconception: "The real case requires a qualified judgement rather than a binary answer.",
    correct: "Correct: you kept the necessary nuance.",
    wrong: "The situation needs a nuanced reading, not an all-or-nothing answer.",
  },
  "mauvaise compréhension d'une filière de tri": {
    misconception: "A theoretical recycling possibility was confused with what the stream actually does.",
    correct: "Correct: you distinguished potential from the stream's actual outcome.",
    wrong: "Collection alone does not show that material was prepared, incorporated or substituted for primary material.",
  },
  "raisonnement trop simpliste": {
    misconception: "One factor was overemphasised even though several factors interact.",
    correct: "Correct: you avoided an oversimplified conclusion.",
    wrong: "This case requires several factors to be considered together rather than in isolation.",
  },
  "mauvaise estimation": {
    misconception: "The evidence boundary or order of magnitude was misread.",
    correct: "Correct: your conclusion respects the available evidence and its scale.",
    wrong: "The available evidence does not justify replacing an unknown value with zero or an invented factor.",
  },
  "impact indirect ignoré": {
    misconception: "Downstream effects or effects at a distance were underestimated.",
    correct: "Correct: you considered the indirect effects.",
    wrong: "The conclusion must include downstream effects and the limits of the evidence.",
  },
};

const LAST_CHECKED_AT = "2026-12-11";
const RECYCLING_REVIEW = { label: "Revoir les filières de recyclage", href: "/sections/recycling" };
const UNDERSTANDING_REVIEW = { label: "Relire les repères scientifiques", href: "/learn/comprendre" };

function sourced(question: R4Question): QuizQuestion {
  const needsReviewById: Record<string, boolean> = {
    "r4-r01": true, "r4-r02": false, "r4-r03": false, "r4-r04": true,
    "r4-r05": true, "r4-r06": false, "r4-r07": false, "r4-r08": true,
    "r4-r09": true, "r4-a01": false, "r4-a02": true, "r4-a03": true,
    "r4-a04": false, "r4-a05": true,
  };
  const options = [...(question.options ?? [])];
  if (options.length < 2) throw new Error(`R4 options are missing: ${question.id}`);
  const correctIndex = options.indexOf(question.answer as string);
  const shift = (Number(question.id.match(/(\d+)$/)?.[1] ?? 0) % (options.length - 1)) + 1;
  const reorderedOptions = options.map((_, index) => options[(index + shift) % options.length]);
  if (correctIndex < 0) throw new Error(`R4 answer is missing from options: ${question.id}`);
  const english = R4_ENGLISH_CONTENT[question.id];
  if (!english || english.options.length !== options.length) throw new Error(`R4 English localization is incomplete: ${question.id}`);
  const reorderedEnglishOptions = english.options.map((_, index) => english.options[(index + shift) % english.options.length]);
  const errorGrid = buildQuizErrorGrid({
    category: question.category,
    question: question.question,
    reasoningType: question.reasoningType,
    type: "multiple-choice",
    format: question.format,
    reviewTarget: question.reviewTarget,
  });
  const errorCopy = R4_ERROR_COPY[errorGrid.errorType] ?? {
    misconception: "A limit in the evidence or method was overlooked.",
    correct: "Correct: the conclusion follows the available evidence.",
    wrong: "The correction explains the relevant evidence and its limits.",
  };
  const localized: QuizQuestionLocalizedFields = {
    question: { fr: question.question, en: english.question },
    options: { fr: reorderedOptions, en: reorderedEnglishOptions },
    explanation: { fr: question.explanation, en: english.explanation },
    sourceLabel: { fr: question.sourceLabel ?? "", en: english.sourceLabel },
    misconception: { fr: question.misconception ?? errorGrid.misconception, en: errorCopy.misconception },
    feedbackCorrect: { fr: question.feedbackCorrect ?? errorGrid.feedbackCorrect, en: errorCopy.correct },
    feedbackWrong: { fr: question.feedbackWrong ?? errorGrid.feedbackWrong, en: errorCopy.wrong },
  };
  return {
    ...question,
    options: reorderedOptions,
    localized,
    needsReview: question.needsReview ?? needsReviewById[question.id],
    type: "multiple-choice",
    isLocalRule: false,
    localScope: "national",
    lastCheckedAt: LAST_CHECKED_AT,
    reviewTarget: question.reviewTarget ?? (question.category === "tri-recyclage" ? RECYCLING_REVIEW : UNDERSTANDING_REVIEW),
  };
}

const BNR_REPORT = "https://presse.ademe.fr/wp-content/uploads/2024/03/Bilan-national-du-recyclage-2012-2021.pdf";
const BNR_REPORT_LABEL = "ADEME — Bilan national du recyclage 2012–2021, évaluation environnementale (publication 2024)";
const METHOD_SOURCE = "/docs/plans/rapport_impact/impact_IA/01-cadre-perimetre-methodologie.md";
const METHOD_LABEL = "CleanMyMap — Cadre de périmètre et méthodologie de l’empreinte IA";

export const AI_IMPACT_R4_QUIZ_QUESTIONS: QuizQuestion[] = [
  sourced({
    id: "r4-r01",
    category: "tri-recyclage",
    question: "ADEME indique qu’un mégot peut polluer jusqu’à 500 litres d’eau. Que permet d’en conclure le repère retenu par CleanMyMap ?",
    answer: "Il illustre un risque potentiel de pollution, pas une mesure d’eau consommée, économisée ou dépolluée.",
    options: [
      "Il illustre un risque potentiel de pollution, pas une mesure d’eau consommée, économisée ou dépolluée.",
      "Chaque mégot collecté restitue exactement 500 litres d’eau potable.",
      "Tout mégot collecté évite automatiquement 500 litres de traitement des eaux usées.",
      "Le chiffre mesure l’eau prélevée pour fabriquer le filtre d’un mégot.",
    ],
    explanation: "La formulation ADEME décrit une pollution potentielle. CleanMyMap conserve 500 L/mégot comme proxy conventionnel de risque hydrique; ce n’est ni une mesure de consommation, ni un volume effectivement nettoyé, ni une économie d’eau garantie.",
    reasoningType: "cas-limites",
    format: "cas-limites",
    sourceUrl: "https://agirpourlatransition.ademe.fr/particuliers/reduire-dechets/bien-jeter/stop-megots-espace-public",
    sourceLabel: "ADEME — Stop aux mégots dans l’espace public (page consultée le 11/12/2026)",
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r02",
    category: "tri-recyclage",
    question: "Dans le scénario BNR 2012–2021 étudié pour le plastique recyclé incorporé, comment lire les résultats carbone et eau ?",
    answer: "Le bilan étudié peut être favorable en carbone tout en restant défavorable pour l’usage de ressources en eau.",
    options: [
      "Le bilan étudié peut être favorable en carbone tout en restant défavorable pour l’usage de ressources en eau.",
      "Un gain carbone garantit toujours une économie nette d’eau dans chaque filière.",
      "Les résultats carbone et eau décrivent le même indicateur et peuvent être additionnés.",
      "Le scénario prouve que le recyclage du plastique est toujours défavorable en carbone.",
    ],
    explanation: "Le BNR évalue une filière et un scénario définis, avec des frontières qui peuvent donner des signes différents selon l’indicateur. Ce résultat ne se généralise ni à toutes les résines, ni à tous les territoires ou procédés.",
    reasoningType: "terrain",
    format: "comparaisons",
    sourceUrl: BNR_REPORT,
    sourceLabel: BNR_REPORT_LABEL,
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r03",
    category: "tri-recyclage",
    question: "Pour appliquer un bénéfice BNR à une matière recyclée, quelle unité de flux est déterminante ?",
    answer: "La matière première de recyclage effectivement incorporée dans une production, selon la frontière de l’étude.",
    options: [
      "La matière première de recyclage effectivement incorporée dans une production, selon la frontière de l’étude.",
      "Toute masse ramassée, même si sa composition, son tri ou sa destination restent inconnus.",
      "La masse déposée dans un bac identifié comme recyclable avant le tri.",
      "Le poids du déchet multiplié par le nombre de personnes présentes à la collecte.",
    ],
    explanation: "Le BNR distingue collecte, tri, préparation, pertes et incorporation. Un déchet ramassé n’est pas nécessairement régénéré puis substitué à une matière primaire; sans preuve du flux aval, on ne lui attribue pas le bénéfice d’incorporation.",
    reasoningType: "cas-limites",
    format: "cas-limites",
    sourceUrl: BNR_REPORT,
    sourceLabel: BNR_REPORT_LABEL,
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r04",
    category: "tri-recyclage",
    question: "Une estimation d’eau nette du recyclage est demandée, mais la composition du flux et le facteur applicable ne sont pas connus. Quel résultat est justifié ?",
    answer: "NA jusqu’à ce que composition, facteur et frontière comparables soient établis.",
    options: [
      "NA jusqu’à ce que composition, facteur et frontière comparables soient établis.",
      "La moyenne des facteurs du plastique, du verre et de l’aluminium, même si les parts sont inconnues.",
      "Zéro litre, car aucune mesure n’est disponible.",
      "Le proxy de 500 L par mégot, appliqué à toute la masse collectée.",
    ],
    explanation: "Une valeur inconnue n’est pas zéro. Sans composition, destination et facteur d’eau compatible, les contributions ne peuvent pas être calculées ni remplacées par une moyenne inventée.",
    reasoningType: "mini-enquetes",
    format: "cas-limites",
    sourceUrl: METHOD_SOURCE,
    sourceLabel: METHOD_LABEL,
    sourceType: "interne",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r05",
    category: "impact-methodologie",
    question: "Un endpoint d’API identifie un fournisseur et un modèle, mais pas la région d’exécution. Quelle intensité électrique faut-il attribuer ?",
    answer: "Aucune région ne peut être déduite du seul endpoint; la région et son mix restent inconnus tant qu’ils ne sont pas documentés.",
    options: [
      "Aucune région ne peut être déduite du seul endpoint; la région et son mix restent inconnus tant qu’ils ne sont pas documentés.",
      "Le mix électrique du pays où le siège du fournisseur est enregistré.",
      "Le mix français, puisque l’application de l’utilisateur est en français.",
      "Le mix moyen mondial, présenté comme la mesure de la région réelle.",
    ],
    explanation: "L’identité d’un modèle ou d’un point d’accès ne prouve pas l’emplacement physique du calcul. CleanMyMap doit conserver la région comme inconnue plutôt que substituer un siège social ou un mix arbitraire.",
    reasoningType: "mini-enquetes",
    format: "cas-limites",
    sourceUrl: METHOD_SOURCE,
    sourceLabel: METHOD_LABEL,
    sourceType: "interne",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r06",
    category: "tri-recyclage",
    question: "Dans la filière du verre, quand le calcin peut-il réduire le recours aux ressources primaires ?",
    answer: "Lorsqu’il est collecté, préparé à la qualité requise et réellement incorporé dans une production verrière adaptée.",
    options: [
      "Lorsqu’il est collecté, préparé à la qualité requise et réellement incorporé dans une production verrière adaptée.",
      "Dès qu’un objet en verre est déposé dans un bac, quelle que soit sa qualité ou sa destination.",
      "Uniquement lorsque le verre est broyé et utilisé sans tri dans un nouveau produit.",
      "À chaque collecte, même si le calcin est exporté ou dirigé vers une autre filière.",
    ],
    explanation: "L’ADEME décrit les étapes de collecte, de préparation du calcin, de contrôle de qualité et d’incorporation. Le taux de calcin dépend du type de verre, des débouchés et de la qualité; le verre collecté ne garantit pas à lui seul une substitution de matière primaire.",
    reasoningType: "terrain",
    format: "situations-terrain",
    sourceUrl: BNR_REPORT,
    sourceLabel: BNR_REPORT_LABEL,
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r07",
    category: "tri-recyclage",
    question: "Pourquoi un bénéfice BNR d’aluminium recyclé ne doit-il pas être attribué à tout métal collecté ?",
    answer: "Le bénéfice s’applique au flux secondaire incorporé et au scénario évalué, après les étapes de collecte et de préparation.",
    options: [
      "Le bénéfice s’applique au flux secondaire incorporé et au scénario évalué, après les étapes de collecte et de préparation.",
      "Parce que l’aluminium secondaire n’évite jamais l’usage de matière primaire.",
      "Parce que toute collecte d’aluminium est déjà une mesure de CO₂ évité, sans étape aval.",
      "Parce que le facteur de l’aluminium peut aussi être appliqué au verre et au plastique.",
    ],
    explanation: "Le facteur est propre à une matière, une unité et une frontière BNR. La collecte seule ne prouve ni rendement de préparation, ni incorporation, ni substitution équivalente d’aluminium primaire.",
    reasoningType: "cas-limites",
    format: "cas-limites",
    sourceUrl: BNR_REPORT,
    sourceLabel: BNR_REPORT_LABEL,
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r08",
    category: "tri-recyclage",
    question: "Dans quelle condition le facteur déclaratif de recyclage d’un mégot peut-il être utilisé ?",
    answer: "Uniquement en simulation opt-in, si une filière qualifiée accepte le mégot et si le facteur fournisseur reste signalé comme non vérifié par une ACV indépendante.",
    options: [
      "Uniquement en simulation opt-in, si une filière qualifiée accepte le mégot et si le facteur fournisseur reste signalé comme non vérifié par une ACV indépendante.",
      "L’appliquer à tout mégot ramassé, quelle que soit sa destination finale.",
      "Le traiter comme une ACV indépendante et un crédit carbone déjà réalisé.",
      "L’activer pour une incinération ou une collecte sans preuve d’acceptation par la filière.",
    ],
    explanation: "Le registre historique mentionne un facteur fournisseur de 63 kg de CO₂ déclarés pour 18 000 mégots (3,5 g par mégot). Il reste déclaratif, non vérifié par une ACV indépendante et opt-in uniquement : filière qualifiée, acceptation et destination compatibles doivent être documentées. Il ne s’applique ni à l’incinération ni à une collecte sans filière; le proxy de 500 L reste un risque potentiel, jamais une économie d’eau.",
    reasoningType: "terrain",
    format: "consequences-indirectes",
    sourceUrl: METHOD_SOURCE,
    sourceLabel: METHOD_LABEL,
    sourceType: "interne",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-r09",
    category: "impact-methodologie",
    question: "Un scénario comporte des litres d’eau consommée nette par ACV et des litres d’eau potentiellement exposés à une pollution. Peut-on les additionner ?",
    answer: "Non. Ce sont des indicateurs de mécanismes et de frontières différents; ils restent séparés.",
    options: [
      "Non. Ce sont des indicateurs de mécanismes et de frontières différents; ils restent séparés.",
      "Oui, les litres sont toujours interchangeables quel que soit leur indicateur.",
      "Oui, après avoir soustrait le proxy de risque du volume consommé.",
      "Oui, si l’eau est mesurée dans le même pays, même sans contrefactuel commun.",
    ],
    explanation: "L’eau consommée par un procédé et un volume potentiellement exposé à une pollution ne décrivent pas la même chose. Aucun total net ne se calcule en additionnant ou soustrayant ces valeurs sans méthode compatible démontrée.",
    reasoningType: "comparaison",
    format: "comparaisons",
    sourceUrl: METHOD_SOURCE,
    sourceLabel: METHOD_LABEL,
    sourceType: "interne",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-a01",
    category: "impact-methodologie",
    question: "Une fiche de modèle annonce un volume de tokens et publie séparément des heures GPU et des estimations d’énergie ou d’émissions. Que prouvent les tokens seuls ?",
    answer: "Le volume de données traité seulement; les tokens ne mesurent pas l’énergie, qui doit être lue dans ses données distinctes et leurs hypothèses.",
    options: [
      "Le volume de données traité seulement; les tokens ne mesurent pas l’énergie, qui doit être lue dans ses données distinctes et leurs hypothèses.",
      "Les kWh d’entraînement en assimilant chaque token à une unité d’énergie constante.",
      "Le rapport entre tokens d’entraînement et d’usage comme rapport de CO₂e.",
      "L’énergie de l’entraînement en multipliant les tokens par l’énergie d’une requête utilisateur.",
    ],
    explanation: "La fiche Llama 3.1 publie des tokens, mais également des heures GPU et des estimations d’énergie/émissions selon des hypothèses indiquées. Les tokens seuls ne révèlent pas l’équipement, sa puissance, sa durée, le PUE, le mix ni la frontière; ils ne constituent pas un proxy d’énergie universel.",
    reasoningType: "comparaison",
    format: "comparaisons",
    sourceUrl: "https://raw.githubusercontent.com/meta-llama/llama-models/main/models/llama3_1/MODEL_CARD.md",
    sourceLabel: "Meta — Llama 3.1 Model Card (2024), données de tokens et d’entraînement distinctes",
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-a02",
    category: "impact-methodologie",
    question: "Dans un scénario pédagogique, l’énergie d’entraînement est répartie sur un nombre hypothétique U d’utilisateurs. Qu’est-ce que cette division change ?",
    answer: "La part comptable illustrative par personne, mais ni l’énergie historique de l’entraînement ni sa mesure physique.",
    options: [
      "La part comptable illustrative par personne, mais ni l’énergie historique de l’entraînement ni sa mesure physique.",
      "Elle efface l’énergie de développement dès que U devient assez grand.",
      "Elle prouve que chaque utilisateur a réellement consommé la même part d’entraînement.",
      "Elle transforme automatiquement le nombre d’abonnés d’une application en utilisateurs de ce modèle précis.",
    ],
    explanation: "U est une hypothèse volontaire, pas une mesure de l’audience d’un modèle. La division sert à montrer une allocation comptable; l’énergie historique totale reste inchangée et l’allocation n’est pas ajoutée au bilan individuel.",
    reasoningType: "estimation",
    format: "estimations",
    sourceUrl: "/docs/plans/rapport_impact/impact_IA/01-cadre-perimetre-methodologie.md",
    sourceLabel: "CleanMyMap — Cadre de périmètre et règles d’allocation de l’empreinte IA",
    sourceType: "interne",
    confidenceLevel: "moyen",
    needsReview: true,
  }),
  sourced({
    id: "r4-a03",
    category: "impact-methodologie",
    question: "Une version quantifiée ou distillée est annoncée comme plus légère. Quelle preuve permet de conclure à un amortissement énergétique ?",
    answer: "Un coût incrémental qualifié et des économies mesurées par tâche comparable, à frontière et qualité acceptables identiques.",
    options: [
      "Un coût incrémental qualifié et des économies mesurées par tâche comparable, à frontière et qualité acceptables identiques.",
      "La seule présence du mot quantification dans la fiche du modèle.",
      "Le nombre de tokens d’entraînement du modèle dérivé.",
      "Le fait que la phase de distillation soit plus courte qu’un pré-entraînement complet, sans mesure d’usage.",
    ],
    explanation: "Quantification, distillation et fine-tuning sont des phases distinctes, pas une preuve d’économie nette. Un seuil d’amortissement nécessite l’énergie de développement incrémentale et une baisse d’énergie mesurée pour une même tâche, une même frontière et une qualité acceptable.",
    reasoningType: "comparaison",
    format: "cas-limites",
    sourceUrl: "https://raw.githubusercontent.com/meta-llama/llama-models/main/models/llama3_2/MODEL_CARD.md",
    sourceLabel: "Meta — Llama 3.2 Model Card (2024), versions distillées et phases de post-entraînement",
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-a04",
    category: "impact-methodologie",
    question: "Un fournisseur annonce une valeur market-based proche de zéro. Quelle interprétation évite de la confondre avec l’électricité physique utilisée ?",
    answer: "La méthode market-based reflète des instruments contractuels; elle ne signifie pas que l’énergie consommée ou les émissions physiques sont nulles.",
    options: [
      "La méthode market-based reflète des instruments contractuels; elle ne signifie pas que l’énergie consommée ou les émissions physiques sont nulles.",
      "Elle prouve que le centre de données n’a utilisé aucune électricité du réseau.",
      "Elle remplace toujours la méthode location-based et sa région physique.",
      "Elle mesure l’énergie de chaque requête à partir du contrat d’électricité.",
    ],
    explanation: "Le GHG Protocol distingue une méthode fondée sur le réseau du lieu de consommation et une méthode fondée sur des instruments contractuels. Ces méthodes de comptabilisation ne modifient pas la quantité physique d’électricité utilisée.",
    reasoningType: "comparaison",
    format: "comparaisons",
    sourceUrl: "https://ghgprotocol.org/scope-2-guidance",
    sourceLabel: "GHG Protocol — Scope 2 Guidance, méthodes location-based et market-based",
    sourceType: "institutionnelle",
    confidenceLevel: "élevé",
  }),
  sourced({
    id: "r4-a05",
    category: "impact-methodologie",
    question: "Une enquête sur des travailleurs de plateformes décrit des tâches d’annotation et des conditions variables. Quelle conclusion est prudente ?",
    answer: "Ces cas éclairent des enjeux de travail à examiner, sans établir une quantité universelle d’impact humain par token ou par utilisateur.",
    options: [
      "Ces cas éclairent des enjeux de travail à examiner, sans établir une quantité universelle d’impact humain par token ou par utilisateur.",
      "Chaque requête exige nécessairement la même durée de travail humain.",
      "Le nombre de tokens permet de déduire le salaire et l’exposition des annotateurs.",
      "Une enquête sur l’économie de plateforme prouve que toute annotation IA suit les mêmes conditions.",
    ],
    explanation: "Les travaux de l’OIT décrivent une économie de plateformes plus large que l’annotation IA. Ils ne mesurent pas une relation universelle entre tokens, temps de travail, rémunération ou exposition; ces enjeux qualitatifs restent distincts des indicateurs d’empreinte.",
    reasoningType: "conséquences indirectes",
    format: "consequences-indirectes",
    sourceUrl: "https://www.ilo.org/publications/flagship-reports/role-digital-labour-platforms-transforming-world-work",
    sourceLabel: "OIT — World Employment and Social Outlook 2021, plateformes de travail numérique",
    sourceType: "institutionnelle",
    confidenceLevel: "moyen",
  }),
];
