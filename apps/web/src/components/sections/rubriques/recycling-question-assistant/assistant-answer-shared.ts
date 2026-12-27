import { Answer, Locale } from "./assistant-constants";
import type { WastePedagogicalProjection } from "@/lib/waste";

export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function includesAny(text: string, patterns: string[]): boolean {
  return patterns.some((pattern) => text.includes(normalizeText(pattern)));
}

export function localizedAnswer(locale: Locale, frAnswer: Answer, enAnswer: Answer): Answer {
  return locale === "fr" ? frAnswer : enAnswer;
}

export const CARDBOARD_FOOD_CONTAMINATION_KEYWORDS = [
  "gras",
  "grasse",
  "graisse",
  "graisseux",
  "greasy",
  "grease",
  "sauce",
  "food residue",
  "huile alimentaire",
  "huiles alimentaires",
  "huile de cuisson",
  "huiles de cuisson",
  "huile d'olive",
  "huiles d'olive",
  "huile de friture",
  "huiles de friture",
  "cooking oil",
  "olive oil",
  "food oil",
  "frying oil",
];

export const CARDBOARD_GENERIC_CONTAMINATION_KEYWORDS = [
  "souille",
  "sale",
  "dirty",
  "soiled",
  "contaminated",
  "contamine",
  "reste de",
  "restes de",
  "reste",
  "restes",
  "leftover",
  "leftovers",
  "colle",
  "glue",
];

export const CARDBOARD_HAZARDOUS_CONTAMINATION_KEYWORDS = [
  "peinture",
  "paint",
  "solvant",
  "solvent",
  "huile moteur",
  "huiles moteur",
  "huile de moteur",
  "huiles de moteur",
  "motor oil",
  "engine oil",
  "huile minerale",
  "huiles minerales",
  "mineral oil",
  "aerosol",
  "aérosol",
  "produit chimique",
  "chemical",
  "pesticide",
  "hydrocarbure",
  "fuel",
];

export const CARDBOARD_PACKAGE_KEYWORDS = [
  "carton de pizza",
  "carton gras de pizza",
  "carton graisseux de pizza",
  "boite a pizza",
  "boîte à pizza",
  "pizza box",
  "boite a tacos",
  "boîte à tacos",
  "taco box",
];

export const CARDBOARD_FOOD_REMAINS_KEYWORDS = [
  "contenant encore des aliments",
  "contient encore des aliments",
  "contient des aliments",
  "containing food",
  "contains food",
  "food inside",
  "still has food",
  "still contains food",
  "restes alimentaires",
  "restes de nourriture",
  "food leftovers",
  "food remains",
];

export const CARDBOARD_UNQUALIFIED_REMAINS_KEYWORDS = [
  "reste",
  "restes",
  "leftover",
  "leftovers",
];

export const CARDBOARD_NON_FOOD_CONTAMINATION_KEYWORDS = ["colle", "glue"];

export const CARDBOARD_MATERIAL_KEYWORDS = ["carton", "cardboard"];

export const CONFIRMED_CARDBOARD_PACKAGING_KEYWORDS = [
  "emballage en carton",
  "emballage carton",
  "cardboard packaging",
  "cardboard box",
  "boite en carton",
  "boîte en carton",
];

export const CARDBOARD_COMPOSITE_KEYWORDS = [
  "carton composite",
  "composite cardboard",
  "brique alimentaire",
  "food carton",
  "tetra pak",
  "tetrapak",
];

export const CLEAN_CARDBOARD_KEYWORDS = [
  "carton de pizza propre",
  "boite a pizza propre",
  "boîte à pizza propre",
  "carton de pizza vide",
  "boite a pizza vide",
  "boîte à pizza vide",
  "clean pizza box",
  "empty pizza box",
  "clean taco box",
  "empty taco box",
];

export function buildGreasyCardboardAnswer(
  locale: Locale,
  publicSpaceReportNote?: string,
  hasFoodRemains = false,
): Answer {
  return localizedAnswer(
    locale,
    {
      kind: "packaging",
      tone: "amber",
      badge: "Carton gras / emballage",
      title: "Un emballage en carton se trie même s'il est gras",
      summary: hasFoodRemains
        ? "Retire d'abord les restes alimentaires. Une fois vide, l'emballage en carton se trie avec le papier-carton, même s'il porte des traces de graisse."
        : "Des traces de graisse ou une boîte à pizza souillée ne changent pas la consigne : vide l'emballage en carton puis trie-le.",
      bullets: [
        "Retire les restes alimentaires et sépare les éléments qui ne sont pas en carton avant le tri.",
        "Une boîte à pizza ou un carton d'emballage vide, propre ou marqué par la graisse, reste dans la filière papier-carton locale.",
        "Si l'objet n'est pas un emballage en carton, précise sa nature : la matière seule ne suffit pas à déduire sa filière.",
      ],
      nextStep: "Vide l'emballage, retire les restes, puis dépose le carton en vrac dans le bac de tri local.",
      note: publicSpaceReportNote,
    },
    {
      kind: "packaging",
      tone: "amber",
      badge: "Greasy cardboard / packaging",
      title: "Cardboard packaging belongs in recycling even when it is greasy",
      summary: hasFoodRemains
        ? "Remove the food leftovers first. Once empty, cardboard packaging belongs in the paper-and-cardboard stream even when it has grease marks."
        : "Grease marks or a soiled pizza box do not change the guidance: empty the cardboard package and sort it.",
      bullets: [
        "Remove food leftovers and separate parts that are not cardboard before sorting.",
        "An empty pizza box or cardboard package, clean or marked with grease, remains in the local paper-and-cardboard stream.",
        "If the item is not cardboard packaging, specify what it is: material alone is not enough to infer its route.",
      ],
      nextStep: "Empty the package, remove leftovers, then place the cardboard loose in your local recycling bin.",
      note: publicSpaceReportNote,
    },
  );
}

export function buildCardboardConditionClarificationAnswer(locale: Locale): Answer {
  return localizedAnswer(
    locale,
    {
      kind: "packaging",
      tone: "amber",
      badge: "Précise l'état du carton",
      title: "Une boîte à pizza vide se trie, même avec des traces de graisse",
      summary: "Précise surtout si des restes alimentaires sont encore dans la boîte : retire-les d'abord, puis trie l'emballage en carton.",
      bullets: [
        "Vide la boîte et retire les restes alimentaires avant de la trier.",
        "Une boîte en carton vide, propre ou marquée par la graisse, va dans la filière papier-carton locale.",
        "Si ce n'est pas un emballage en carton, précise l'objet : la matière seule ne suffit pas.",
      ],
      nextStep: "Indique si la boîte est vide ou contient encore des restes alimentaires.",
    },
    {
      kind: "packaging",
      tone: "amber",
      badge: "Specify the cardboard condition",
      title: "An empty pizza box belongs in recycling, even with grease marks",
      summary: "The key detail is whether food leftovers are still inside: remove them first, then sort the cardboard packaging.",
      bullets: [
        "Empty the box and remove food leftovers before sorting it.",
        "An empty cardboard box, clean or marked with grease, belongs in the local paper-and-cardboard stream.",
        "If it is not cardboard packaging, specify the item: material alone is not enough.",
      ],
      nextStep: "Say whether the box is empty or still contains food leftovers.",
    },
  );
}

export type AmbiguousCardboardMode = "material" | "contamination" | "hazardous";
export type AmbiguousCardboardCopy = Pick<Answer, "kind" | "tone" | "badge" | "title" | "summary" | "bullets" | "nextStep">;

export const AMBIGUOUS_CARDBOARD_COPY: Record<AmbiguousCardboardMode, Record<Locale, AmbiguousCardboardCopy>> = {
  material: {
    fr: {
      kind: "unknown",
      tone: "amber",
      badge: "Nature du carton à préciser",
      title: "La matière carton ne suffit pas à déterminer la filière",
      summary: "Précise s'il s'agit d'un emballage, d'un objet en carton ou d'un carton composite avant de choisir un bac.",
      bullets: [
        "Un emballage carton vide peut se trier, même avec une trace de graisse.",
        "Une matière seule, un carton composite ou un objet non identifié ne prouve pas qu'il s'agit d'un emballage.",
        "Ne choisis pas le bac papier-carton avant d'avoir identifié l'objet.",
      ],
      nextStep: "Précise la nature exacte de l'objet : emballage vide, boîte, carton composite ou autre objet.",
    },
    en: {
      kind: "unknown",
      tone: "amber",
      badge: "Specify the cardboard item",
      title: "Cardboard material alone is not enough to choose a route",
      summary: "Say whether it is packaging, a cardboard object or composite cardboard before choosing a bin.",
      bullets: [
        "Empty cardboard packaging can be recycled, even with a grease mark.",
        "Material alone, composite cardboard or an unidentified object does not prove that it is packaging.",
        "Do not choose the paper-and-cardboard bin before identifying the item.",
      ],
      nextStep: "Specify the item: empty packaging, box, composite carton or another cardboard object.",
    },
  },
  contamination: {
    fr: {
      kind: "unknown",
      tone: "amber",
      badge: "Contamination du carton à préciser",
      title: "La contamination du carton ne permet pas de choisir le bac",
      summary: "Précise la nature de la contamination avant de choisir une filière : une salissure générique ne prouve pas qu'il s'agit de graisse alimentaire.",
      bullets: [
        "Une contamination décrite comme sale, souillée ou contaminée peut être alimentaire, chimique ou autre.",
        "Une trace de graisse alimentaire sur un emballage vide suit la consigne papier-carton, mais elle doit être établie.",
        "Ne choisis pas le bac papier-carton tant que la nature de la contamination n'est pas connue.",
      ],
      nextStep: "Précise la contamination : trace alimentaire, produit chimique ou autre souillure.",
    },
    en: {
      kind: "unknown",
      tone: "amber",
      badge: "Specify the cardboard contamination",
      title: "The cardboard contamination is not enough to choose a bin",
      summary: "Specify the contamination before choosing a route: generic dirt does not prove that it is food grease.",
      bullets: [
        "Dirt, soiling or contamination can be food-related, chemical or something else.",
        "A food-grease mark on empty packaging follows the paper-and-cardboard guidance, but it must be established.",
        "Do not choose the paper-and-cardboard bin while the contamination is unknown.",
      ],
      nextStep: "Specify the contamination: food residue, chemical product or another type of soiling.",
    },
  },
  hazardous: {
    fr: {
      kind: "decheterie",
      tone: "rose",
      badge: "Contamination à vérifier",
      title: "Un carton contaminé par un produit doit suivre une filière vérifiée",
      summary: "Ne le mets pas automatiquement dans le bac de tri : vérifie la filière locale pour les déchets chimiques ou dangereux.",
      bullets: [
        "La peinture, les solvants, les huiles et autres produits chimiques ne suivent pas le tri ordinaire.",
        "Garde l'objet isolé et ne l'ouvre pas si son contenu est incertain.",
        "La filière dépend du produit et de la consigne de la collectivité.",
      ],
      nextStep: "Identifie le produit et vérifie la déchèterie ou la filière locale pour déchets dangereux.",
    },
    en: {
      kind: "decheterie",
      tone: "rose",
      badge: "Contamination to verify",
      title: "Cardboard contaminated by a product needs a verified route",
      summary: "Do not automatically put it in recycling: check the local route for chemical or hazardous waste.",
      bullets: [
        "Paint, solvents, oils and other chemicals do not follow ordinary recycling.",
        "Keep the item isolated and do not open it if its contents are uncertain.",
        "The route depends on the product and local-authority guidance.",
      ],
      nextStep: "Identify the product and check the recycling center or local hazardous-waste route.",
    },
  },
};

export function buildAmbiguousCardboardAnswer(locale: Locale, mode: AmbiguousCardboardMode = "material"): Answer {
  return AMBIGUOUS_CARDBOARD_COPY[mode][locale];
}

export function createDefaultAnswer(locale: Locale): Answer {
  return locale === "fr"
    ? {
        kind: "unknown",
        tone: "slate",
        badge: "Besoin de précision",
        title: "Je n'ai pas encore assez d'info",
        summary: "Précise la matière, l'état de l'objet et le contexte: propre ou sale, petit ou gros, dans la rue ou chez toi.",
        bullets: [
          "Indique la matière si possible: plastique, verre, métal, papier, pile, bois, textile.",
          "Dis si l'objet est propre, vide, gras, cassé ou dangereux.",
          "Ajoute le contexte: espace public, domicile, chantier ou commerce.",
        ],
        nextStep: "Essaie un exemple rapide ci-dessous pour obtenir une réponse plus nette.",
      }
    : {
        kind: "unknown",
        tone: "slate",
        badge: "Need details",
        title: "I need a bit more context",
        summary: "Tell me the material, condition and context: clean or dirty, small or bulky, public space or home.",
        bullets: [
          "Name the material if possible: plastic, glass, metal, paper, battery, wood, textile.",
          "Say whether it is clean, empty, greasy, broken or hazardous.",
          "Add the context: public space, home, construction site or shop.",
        ],
        nextStep: "Try one of the quick examples below to get a sharper answer.",
      };
}

export function buildCanonicalWasteAnswer(
  projection: WastePedagogicalProjection,
  locale: Locale,
  publicSpaceReportNote?: string,
): Answer {
  const isNoPickup = projection.pickupPolicy === "no_pickup";
  const tone =
    projection.hazardLevel === "critical" || isNoPickup
      ? "rose"
      : projection.hazardLevel === "high"
        ? "amber"
        : projection.slug === "glass"
          ? "emerald"
          : "slate";
  const kind =
    projection.slug === "glass"
      ? "glass"
      : ["bulky_furniture", "wood", "electrical_equipment", "battery", "medicine"].includes(projection.slug)
        ? "decheterie"
        : "specific";
  const bullets = [
    `${projection.hazardLabel}. ${projection.pickupLabel}.`,
    ...(projection.ppe[0]
      ? [locale === "fr" ? `EPI : ${projection.ppe[0]}` : `PPE: ${projection.ppe[0]}`]
      : []),
    projection.instructions[0],
    projection.prohibitions[0],
  ].filter(Boolean).slice(0, 4);

  return {
    kind,
    tone,
    badge: projection.label,
    title: isNoPickup
      ? locale === "fr"
        ? `Sécurise et signale : ${projection.label}`
        : `Secure and report: ${projection.label}`
      : locale === "fr"
        ? `La bonne filière pour ${projection.label}`
        : `The right stream for ${projection.label}`,
    summary: isNoPickup
      ? locale === "fr"
        ? `${projection.pickupLabel}. Oriente le cas vers ${projection.disposalLabel}.`
        : `${projection.pickupLabel}. Direct the case to ${projection.disposalLabel}.`
      : locale === "fr"
        ? `${projection.pickupLabel}. Oriente-le vers ${projection.disposalLabel}.`
        : `${projection.pickupLabel}. Direct it to ${projection.disposalLabel}.`,
    bullets,
    nextStep: locale === "fr" ? `Prochaine étape : ${projection.disposalLabel}.` : `Next step: ${projection.disposalLabel}.`,
    note: publicSpaceReportNote,
  };
}
