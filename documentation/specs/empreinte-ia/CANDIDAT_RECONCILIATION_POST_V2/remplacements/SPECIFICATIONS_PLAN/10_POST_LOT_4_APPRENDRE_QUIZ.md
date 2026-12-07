# R4 (ancien lot 10) : contenus Apprendre et quiz

**Statut : PLAN / CONDITIONAL.** Révision du 04/12/2026, base lue `82e2d434deb26091507fc0f6d303c4100329139c`. Ce texte ne prouve aucune intégration. [Version historique](https://github.com/maxd4/CleanmyMap/blob/82e2d434deb26091507fc0f6d303c4100329139c/documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/10_POST_LOT_4_APPRENDRE_QUIZ.md).


Après R3 et V2. Réutiliser les pages et cartes existantes `/learn/comprendre`, `/sections/recycling`, `/learn/sentrainer` si toujours canoniques, et liens vers Reports et Méthodologie. Aucune nouvelle page ou source scientifique concurrente.

Vulgariser tokens/IT/PUE/mix/eau, ressources primaires et recyclage du plastique, de l'aluminium et du verre, acier/textile si pertinent. Le BNR 2021 documente un bénéfice carbone du plastique incorporé avec un bilan d'usage de ressources en eau défavorable dans le scénario étudié : ne pas généraliser à toute filière. 500 L/mégot est un risque conventionnel, pas une économie d'eau. Le matériau ramassé n'est pas nécessairement incorporé. Les impacts humains restent non commensurables.

Réutiliser l'owner `apps/web/data/environmental-quiz-bank/` et son schéma. Objectif initial 11-14 questions nouvelles seulement si absentes, dont 7-9 collecte/recyclage et 4-5 entraînement/limites. Ne pas gonfler le nombre par doublon. Couvrir : eau consommée vs contamination ; ACV favorable carbone/défavorable eau ; collecte vs réincorporation ; mix inconnu ; endpoint vs région ; calcin et ressources ; facteur mégot conditionnel ; aucun crédit incendie/traitement ; non-addition des litres ; énergie vs tokens d'entraînement ; dilution sur U ; quantification/distillation/amortissement ; location/market-based ; annotation et limites. Chaque question garde source primaire, date, explication, distracteurs plausibles, catégorie et identifiant stable selon contrat. Les chiffres proviennent du registre/doc, pas de calcul physique du quiz. Aucune nouvelle gamification liée à l'IA.

Valider banque, doublons, réponses/explications, sources, navigation, responsive, clavier et modes applicables. Mettre à jour les fiches concernées.

**STOP CONDITION** : les mécanismes scientifiques sont compris et révisables dans les surfaces existantes, sans duplication ni faux facteur.
