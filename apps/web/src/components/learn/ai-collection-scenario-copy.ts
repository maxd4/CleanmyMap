export function getAiCollectionScenarioCopy(fr: boolean) {
  return fr
    ? {
        title: "Objectifs illustratifs de collecte de déchets et de mégots",
        explanation:
          "Cette comparaison utilise une seule estimation IA sélectionnée. Elle ne modifie ni vos déclarations ni leurs historiques et ne constitue pas une compensation.",
        source: "Source de la cible",
        assumptions: "Paramètres hypothétiques",
        effort: "Part de temps consacrée aux mégots",
        butts: "Objectif de mégots entiers",
        cap: "Plafond de temps volontaire (heures-personne)",
        level: "Scénario de rendement non calibré",
        low: "Bas",
        central: "Central",
        high: "Haut",
        carbon: "Comparer au carbone opérationnel estimé",
        recycle: "Activer les destinations de recyclage",
        residual: "Destination hypothétique du résidu",
        residualUnknown: "Inconnue",
        residualNoCredit: "Sans crédit de recyclage",
        residualRecovery: "Incinération avec récupération d’énergie",
        residualIncineration: "Incinération sans récupération",
        residualLandfill: "Stockage",
        buttRouteShare:
          "Part orientée vers la filière spécialisée acceptant les mégots (%)",
        buttResidual: "Destination du reliquat de mégots",
        treatment:
          "Fraction effectivement traitée dans la filière spécialisée selon le scénario",
        safe: "Confirmer que le flux verre est identifié et manipulable en sécurité; le verre cassé est exclu. Une catégorie observée ne prouve ni collecte, ni composition, ni recyclabilité.",
        provider:
          "J’accepte explicitement de comparer l’allégation fournisseur en CO₂ à l’indicateur CO₂e, uniquement pour la part orientée vers la filière spécialisée.",
        budgetMode:
          "Maximiser le bénéfice carbone connu sous le plafond de temps",
        run: "Calculer",
        selected: "Position choisie",
        optimal: "Meilleure position parmi les 3 profils mixtes",
        status: "Statut",
        hours: "Temps-personne",
        waste: "Déchets hors mégots",
        count: "Mégots collectés",
        carbonValue: "Bénéfice carbone comparatif connu",
        fossil: "Énergie fossile comparative",
        risk: "Pollution hydrique potentielle (proxy de risque)",
        waterLca: "Eau consommée nette selon ACV",
        unknownWater:
          "Eau nette consommée selon ACV : NA; aucun facteur ACV comparable n’est disponible. Le proxy de risque hydrique ne mesure pas un volume réellement dépollué et ne constitue jamais une cible d’économie d’eau.",
        noTarget:
          "La cible carbone est inconnue dans cette estimation; elle reste inconnue ici.",
        unsafe:
          "Confirmer que le flux verre est identifié et manipulable en sécurité; le verre cassé est exclu. Une catégorie observée ne prouve ni collecte, ni composition, ni recyclabilité.",
        caveat:
          "Les rendements, fractions et incorporations sont des hypothèses non calibrées. Les masses non caractérisées, filières inconnues et émissions de traitement restent inconnues; le choix est limité aux trois profils mixtes.",
        invalid:
          "Saisissez des pourcentages de composition totalisant au plus 100 %, des fractions valides, une répartition des mégots totalisant 100 % et un entier positif ou nul pour l'objectif.",
        sensitivity:
          "Le changement du profil mixte relance le solveur; la trace ci-dessous reflète les valeurs actuellement sélectionnées.",
      }
    : {
        title: "Illustrative waste and cigarette-butt collection goals",
        explanation:
          "This comparison uses one selected AI estimate. It does not change your declarations or history and is not an offset.",
        source: "Target source",
        assumptions: "Hypothetical parameters",
        effort: "Share of effort for cigarette butts",
        butts: "Whole-butt target",
        cap: "Optional time cap (person-hours)",
        level: "Uncalibrated productivity scenario",
        low: "Low",
        central: "Central",
        high: "High",
        carbon: "Compare against estimated operational carbon",
        recycle: "Enable recycling destinations",
        residual: "Hypothetical residual destination",
        residualUnknown: "Unknown",
        residualNoCredit: "No recycling credit",
        residualRecovery: "Incineration with energy recovery",
        residualIncineration: "Incineration without recovery",
        residualLandfill: "Landfill",
        buttRouteShare:
          "Share routed to a specialty route that accepts cigarette butts (%)",
        buttResidual: "Destination for residual butts",
        treatment:
          "Fraction actually treated by the specialty route in this scenario",
        safe: "Confirm the glass stream is identified and safe to handle; broken glass is excluded. An observed category does not prove collection, composition or recyclability.",
        provider:
          "I explicitly accept comparing the supplier’s CO₂ claim with the CO₂e indicator, only for the share routed to the specialty stream.",
        budgetMode: "Maximize known carbon benefit under the time cap",
        run: "Calculate",
        selected: "Selected position",
        optimal: "Best position among the 3 mixed profiles",
        status: "Status",
        hours: "Person-hours",
        waste: "Waste excluding butts",
        count: "Butts collected",
        carbonValue: "Known comparative carbon benefit",
        fossil: "Comparative fossil energy",
        risk: "Potential water pollution (risk proxy)",
        waterLca: "Net water consumed under LCA",
        unknownWater:
          "Net water consumed under LCA: NA; no comparable LCA factor is available. The water-risk proxy is not a measured volume remediated and is never a water-savings target.",
        noTarget:
          "The carbon target is unknown in this estimate and remains unknown here.",
        unsafe:
          "Confirm the glass stream is identified and safe to handle; broken glass is excluded. An observed category does not prove collection, composition or recyclability.",
        caveat:
          "Productivity, fractions and incorporation are uncalibrated assumptions. Uncharacterized mass, unknown routes and treatment emissions remain unknown; the comparison is limited to the three mixed profiles.",
        invalid:
          "Enter composition percentages totaling at most 100%, valid fractions, cigarette-butt route shares totaling 100%, and a non-negative whole-butt target.",
        sensitivity:
          "Changing the selected mixed profile reruns the solver; the trace below reflects the currently selected values.",
      };
}

export type AiCollectionScenarioCopy = ReturnType<
  typeof getAiCollectionScenarioCopy
>;
