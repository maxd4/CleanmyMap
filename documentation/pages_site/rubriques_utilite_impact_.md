# Les rubriques de CleanMyMap.fr — HISTORY

> **Statut documentaire : `HISTORY`**
>
> Ce fichier conserve une photographie historique de l'organisation produit et
> de ses arbitrages. Il n'est plus une source `CURRENT` et ne doit pas être
> mis à jour pour suivre le runtime. Pour l'état courant, utiliser
> [`INDEX.md`](./INDEX.md), [`PAGE_FAMILIES.md`](./PAGE_FAMILIES.md), les fiches
> [`routes/`](./routes/) et, lorsque la responsabilité est celle de la matrice
> produit, [`documentation/product/matrice-rubriques.md`](../product/matrice-rubriques.md).

Utilite & impact - photographie historique (structure 5 blocs)

---

## Note de restructuration

Ancienne structure 7 blocs → nouvelle structure 5 blocs (homepage) :
- Piloter → fusionné dans Bloc 1 (Accueil & Pilotage)
- Impact → fusionné dans Bloc 3 (Cartographie & Impact)
- Discussion → fusionné dans Bloc 4 (Réseau & Discussions)

---

## Liste complète par ordre d'importance

1. Accueil perso
2. Déclarer une action
3. Carte des actions
4. Mon espace
5. Profil & impact
6. Rapports d'impact
7. Méthodologie
8. Où agir
9. Signalement Déchets
10. Carte d'entraînement
11. Point de départ (Apprendre)
12. Guide terrain
13. Annuaire partenaires
14. Opérations collectives
15. Messagerie Pro
16. Gouvernance / Pilotage
17. Administration
18. Données publiques
19. Découvrir le réseau
20. Progression & Badges
21. Météo
22. Que faire des déchets ?
23. Comprendre l'Enjeu
24. Kit terrain
25. Soutenir le Projet
26. Explorer (Sommaire)
27. Profil public
28. Parcours
29. Parcours par profil
30. Impact profil
31. Portail Décideur
32. Partenaires - onboarding
33. Partenaires - dashboard
34. Impression rapport
35. Historique des actions
36. Services admin
37. Administration avancée (sous-partie cachée)
38. Connexion
39. Inscription
40. Onboarding localisation

---

## Heatmap utilité x impact par rubrique

```mermaid
quadrantChart
  title Rubriques comparees (utilite x impact)
  x-axis Utilite faible --> Utilite elevee
  y-axis Impact faible --> Impact eleve
  quadrant-1 Priorite strategique
  quadrant-2 Forte utilite operationnelle
  quadrant-3 Faible priorite immediate
  quadrant-4 Impact a confirmer
  "Accueil": [0.80, 0.82]
  "Où agir": [0.78, 0.87]
  "Trash Spotter": [0.75, 0.84]
  "Carte des actions": [0.88, 0.89]
  "Sandbox carte": [0.82, 0.82]
  "Rapports d'impact": [0.82, 0.88]
  "Progression & Badges": [0.73, 0.77]
  "Messagerie Pro": [0.67, 0.70]
  "Annuaire partenaires": [0.79, 0.83]
  "Open data": [0.70, 0.81]
  "Funding / Sponsoring": [0.64, 0.78]
  "Point de départ (Apprendre)": [0.81, 0.85]
  "Mode d'emploi": [0.76, 0.79]
  "Kit terrain": [0.61, 0.68]
  "Comprendre l'Enjeu": [0.63, 0.74]
  "Meteo": [0.68, 0.73]
  "Gouvernance": [0.83, 0.88]
  "Administration": [0.85, 0.90]
```

---

## Organisation par blocs et rubriques

### Bloc 1 — Accueil & Pilotage · `amber` / `brun`

**Page vitrine** `/`

- Contenu : hero, chiffres d'impact, CTA "Se connecter", "Visiter en tant qu'invité", "Déclarer une action".
- Utilite : premier point d'entrée public pour comprendre le projet et conduire le visiteur vers l'engagement citoyen.
- Impact : augmente la conversion des visiteurs en déclarants, améliore l'adoption des pages clefs.

**Reprise de session** `/`

- Espace personnel contextualisé : où j'en suis, quoi faire ensuite.
- Utilite : reprise rapide de session sans friction.
- Impact : réduit le temps avant la première action utile.

**Cockpit quotidien** `/dashboard`

- Vue synthèse des indicateurs, déclaration d'action directe, accès rapides par rôle.
- Utilite : piloter l'activité quotidienne.
- Impact : décisions plus rapides, déclarations sans navigation supplémentaire.

**Espace personnel fusionné** `/dashboard`

- Paramètres de compte, progression, badges, impact personnel, synthèse quotidienne.
- Utilite : point central de gestion utilisateur.
- Impact : personnalisation du parcours et confiance.

**Alias compatibilité** `/profil`

- Redirection vers `/dashboard`.
- Utilite : conserver les liens historiques sans dupliquer la page.
- Impact : aucune divergence d'usage.

**Cluster Pilotage / Gouvernance** `/pilotage`

- Résultats pour les décideurs publics.
- Disponibilité : `coordinateur`, `scientifique`, `elu`, `admin`.
- Utilite : transformer la donnée en arbitrage.
- Impact : allocations plus pertinentes.

**Portail Décideur** `/sponsor-portal`

- Espace ROI et impact territorial.
- Disponibilité : `elu` et `admin`.
- Utilite : donner un outil dédié aux décideurs.
- Impact : facilite le pilotage institutionnel.

**Note de fusion**

- `Pilotage` porte la synthèse et devient le point d'entrée principal.
- `Portail Décideur` et `Gouvernance` réutilisent le même socle de KPI, d'insight et de navigation, mais restent des surfaces secondaires non exposées dans la navigation principale pour réduire le nombre de pages visibles.
- Les blocs partagés évitent les bulles répétées et les doublons de contenu.

**Famille autonome — Administration** `/admin`

- Modération et supervision.
- Disponibilité : `admin` uniquement.
- Utilite : garantir la fiabilité des données.
- Impact : protection contre les abus.

**Famille autonome — Administration avancée** `/admin/godmode`

- Sous-partie cachée de l'administration.
- Disponibilité : `max` uniquement.
- Utilite : outils avancés de maintenance.
- Impact : support technique et gouvernance renforcés.

---

### Bloc 2 — Agir · `emerald`

**Déclarer une action** `/actions/new`

- Formulaire terrain prioritaire, Clerk intervient uniquement à la validation.
- Utilite : capter rapidement une action de dépollution.
- Impact : accélère l'augmentation du volume de données terrain et alimente la carte, les rapports et le pilotage.

**Où agir** `/actions/new?panel=itineraire`

- Recommandations dynamiques : où agir aujourd'hui.
- Utilite : transformer la data en parcours d'action.
- Impact : rend les sorties plus efficaces et ciblées.

**Signalement Déchets** `/signalement`

- Rapport de hotspots de pollution.
- Utilite : détecter rapidement les zones critiques.
- Impact : raccourcit le délai entre observation et traitement.

**Météo** `/actions/new?panel=meteo`

- Conditions terrain et fenêtres d'action.
- Utilite : choisir le bon moment, le bon niveau de sécurité et le bon kit avant de partir.
- Impact : limite les sorties improductives et améliore la qualité opérationnelle.

**Mode d'emploi / Guide terrain** `/actions/new?panel=meteo`

- Guide terrain et bonnes pratiques.
- Utilite : réduire les erreurs de terrain.
- Impact : opérations plus sûres et plus fluides.

**Kit terrain** `/sections/kit`

- Checklist et matériel.
- Utilite : standardiser la préparation.
- Impact : moins d'oublis et plus de fluidité.

**Que faire des déchets ?** `/sections/recycling`

- Guide de tri, valorisation et filières.
- Utilite : prolonger la valeur des ressources collectées.
- Impact : réduit le volume de déchets finaux.

**Historique des actions** `/actions/history`

- Route existante mais `availability: hidden` dans le registre.
- Note : pas exposée dans le ruban standard, accessible via chemin direct ou certaines pages internes.

---

### Bloc 3 — Cartographie & Impact · `sky` / `red`

**Carte des actions** `/actions/map`

- Carte géolocalisée des actions et hotspots.
- Utilite : visualiser les lieux d'intervention fiables.
- Impact : améliore la priorisation locale et réduit les doublons.

**Rapports d'impact** `/reports`

- Synthèses et exports pour élus, chercheurs et partenaires.
- Utilite : rendre les résultats partageables et défendables.
- Impact : crédibilité renforcée pour financement et arbitrage.

**Profil impact** `/profil/impact`

- Métriques personnelles détaillées.
- Utilite : lire son propre impact en détail.
- Impact : motivation et engagement accrus.

**Progression & Badges** `/sections/gamification`

- Indicateurs personnels, niveaux et badges.
- Utilite : motiver par la progression individuelle et collective.
- Impact : fidélisation et retour utilisateur accrus.

---

### Bloc 4 — Réseau & Discussions · `indigo`

**Découvrir le réseau** `/sections/community?tab=partners`

- Vue du réseau partenaire intégré à la page Communauté.
- Utilite : cartographier les partenaires mobilisés sans créer une page autonome.
- Impact : facilite la collaboration institutionnelle.

**Annuaire partenaires** `/partners/dashboard`

- Fiches et contacts de partenaires.
- Utilite : trouver les bons acteurs locaux.
- Impact : accélère les mises en relation.

**Onboarding partenaire** `/partners/onboarding`

- Séquence guidée pour rejoindre le réseau.
- Utilite : structurer l'entrée des nouveaux partenaires.
- Impact : qualité et fiabilité du réseau.

**Opérations collectives** `/sections/community`

- Organisation des actions de groupe.
- Utilite : réduire l'isolement des bénévoles.
- Impact : plus d'actions locales coordonnées.

**Messagerie Pro** `/sections/messagerie`

- Canal de coordination.
- Utilite : fluidifier l'entraide.
- Impact : moins de frictions organisationnelles.

**Soutenir le Projet** `/sections/funding`

- Sponsoring de zones et mécénat.
- Utilite : structurer le modèle économique.
- Impact : finance durable des actions citoyennes.

---

### Bloc 5 — Apprendre · `yellow` / `amber`

**Ordres de grandeur** `/learn/comprendre`

- Contexte climat, ordres de grandeur, renvoi vers méthodologie.
- Utilite : relier l'action locale aux ODD et aux repères scientifiques.
- Impact : meilleures décisions et compréhension partagée.

**S'entraîner** `/learn/sentrainer`

- Quiz courts, répétition espacée (SRS).
- Utilite : ancrer les repères par la répétition active.
- Impact : meilleure mémorisation des facteurs clés.

**Bonnes pratiques** `/learn/bonnes-pratiques`

- Guides courts, gestes utiles, séquence avant/pendant/après.
- Utilite : garder le bon réflexe sans alourdir l'action.
- Impact : opérations plus propres et plus efficaces.

**Surfaces intégrées**

- Point de départ: repères de navigation répartis dans les 3 pages.
- Ressources: bibliothèque et repères intégrés à `bonnes-pratiques`.

---

## Notes sur les rôles

- Les rubriques de gouvernance et d'administration ne sont pas visibles dans le ruban standard pour les bénévoles.
- `Météo` vit dans le bloc Agir et sert de filtre opérationnel avant sortie terrain.
- `Pilotage` est le hub de lecture décisionnelle, et `Portail Décideur` / `Gouvernance` deviennent des surfaces secondaires reliées au même socle, accessibles depuis le hub plutôt que depuis la navigation principale.
- `elu` et `admin` ont l'accès le plus large ; `coordinateur` et `scientifique` accèdent surtout au hub `Pilotage`, puis aux surfaces secondaires si besoin.
- `Administration` et la sous-partie cachée `Administration avancée` sont strictement réservées au profil `max` ou aux comptes `admin` selon le contexte de la page, sans exposition directe dans la navigation publique.
- `Historique` existe mais reste `hidden` dans le registre ; il n'est pas proposé dans le ruban principal.

---

## Règle de maintenance historique (non applicable)

Le texte d'origine prescrivait de mettre à jour ce fichier lorsque les blocs évoluaient, avec les références suivantes :
- [Audit historique des blocs](./audits/AUDIT_BLOCS_RUBRIQUES.md) (ancien emplacement : `documentation/liberte-UX-UI/`)
- `documentation/product/matrice-rubriques.md`
- `apps/web/src/lib/navigation.ts`

Pour le présent, appliquer la matrice produit, le registre de navigation et les fiches `CURRENT` concernées ; ne pas actualiser cette photographie historique.
