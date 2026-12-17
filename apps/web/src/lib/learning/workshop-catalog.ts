/** Public, concise projection of the editorial workshop concepts; no bookings or delivery claims. */
export type WorkshopConcept = {
  id: string;
  title: string;
  audience: string;
  principle: string;
  status: "concept" | "in_preparation";
  digitalSupport: { status: "planned"; targetMinutes: number } | { status: "conditional" } | { status: "not_planned" };
};

export const WORKSHOP_CATALOG: readonly WorkshopConcept[] = [
  { id: "01", title: "Basket du tri", audience: "CP à CM2", principle: "Classer des représentations de déchets en équipes et expliquer le tri local.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "02", title: "Jeux de cartes et biodiversité", audience: "CE2 à 5e", principle: "Reconstituer un réseau écologique et analyser une perturbation fictive.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "03", title: "Bac à mégots et pollution de l’eau", audience: "CM2 à 3e", principle: "Construire une jauge avec des objets factices et distinguer comptage, volume et incertitude.", status: "concept", digitalSupport: { status: "planned", targetMinutes: 10 } },
  { id: "04", title: "Quiz et Petit Bac", audience: "4e à Terminale, adultes", principle: "Associer quiz collectif, capsules pédagogiques et manches papier. ÉcoBac est une extension physique en projet.", status: "concept", digitalSupport: { status: "planned", targetMinutes: 31 } },
  { id: "05", title: "Botanique et bouturage", audience: "CM2 à Terminale", principle: "Observer les plantes, réaliser des boutures et suivre leur évolution.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "06", title: "Chasse aux cartes déchets", audience: "CM2 à Terminale", principle: "Retrouver des cartes fictives et expliquer des décisions de prévention.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "07", title: "Biodéchets et compostage", audience: "CE2 à 5e", principle: "Classer les apports et analyser les dysfonctionnements d’un composteur.", status: "concept", digitalSupport: { status: "planned", targetMinutes: 14 } },
  { id: "08", title: "Réemploi, réparation et ressourcerie", audience: "CM1 à Terminale", principle: "Comparer conservation, réparation, don, réemploi et recyclage. Visite conditionnelle.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "09", title: "Jardinage urbain et grainothèque", audience: "CP à 5e", principle: "Réaliser et suivre des semis, identifier et échanger des graines.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "10", title: "Upcycling et création artistique", audience: "CE1 à Terminale", principle: "Créer avec des matériaux réemployés et discuter de l’utilité des objets.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "11", title: "Propreté urbaine et métiers", audience: "CE2 à Terminale", principle: "Résoudre des situations sur un quartier fictif et identifier les responsabilités des acteurs.", status: "concept", digitalSupport: { status: "planned", targetMinutes: 14 } },
  { id: "12", title: "Mini-Assemblée pour l’environnement", audience: "4e à Terminale, étudiants", principle: "Négocier une résolution fictive. Support numérique et co-construction conditionnels.", status: "concept", digitalSupport: { status: "conditional" } },
  { id: "13", title: "Art, déchets et esprit critique", audience: "4e à Terminale, adultes", principle: "Distinguer observation, interprétation et affirmation vérifiable.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "14", title: "Chanson et 12 actions contre les déchets", audience: "Collège à études supérieures", principle: "Découvrir le vocabulaire anglais de la prévention et du réemploi, sous réserve des droits.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "15", title: "Papier recyclé : de l’arbre à la forêt", audience: "Collège à études supérieures", principle: "Fabriquer une feuille et relier cycle de la matière, photosynthèse et écosystèmes.", status: "concept", digitalSupport: { status: "not_planned" } },
  { id: "16", title: "Défi ingénieurs : emballage minimal", audience: "CM2 à lycée", principle: "Comparer prototypes, masse et protection d’un objet sous protocole standardisé.", status: "in_preparation", digitalSupport: { status: "not_planned" } },
  { id: "17", title: "Détectives des chiffres écologiques", audience: "4e à Terminale, étudiants, adultes", principle: "Vérifier unités, sources, périmètres et hypothèses d’affirmations environnementales.", status: "in_preparation", digitalSupport: { status: "not_planned" } },
  { id: "18", title: "IA et environnement", audience: "À partir de la 4e", principle: "Confronter impacts, bénéfices potentiels, idées reçues et souveraineté à des sources.", status: "in_preparation", digitalSupport: { status: "not_planned" } },
  { id: "19", title: "Atelier 2tonnes", audience: "Public à confirmer avec l’association", principle: "Coorganiser éventuellement l’atelier officiel avec un animateur habilité. Partenariat non confirmé.", status: "in_preparation", digitalSupport: { status: "not_planned" } },
  { id: "20", title: "Énergies renouvelables", audience: "CM2 à lycée", principle: "Simuler mix, intermittence et stockage avec des cartes et jetons, sans maquette.", status: "in_preparation", digitalSupport: { status: "not_planned" } },
];
