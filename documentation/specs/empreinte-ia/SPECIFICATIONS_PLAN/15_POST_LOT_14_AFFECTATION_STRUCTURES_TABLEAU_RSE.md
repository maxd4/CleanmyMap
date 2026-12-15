# R10 (ancien lot 15) : affectation unique des parts et extension RSE

## Extension du lot 3

Le bénéficiaire dispose de soldes dérivés des quotes-parts ENG-15. Les objectifs
versionnés sont adoptés séparément. Les affectations volontaires consomment les
soldes par métrique et par source. Les anciens liens directs restent historiques.
Voir les contrats [ENG-14](../ENGAGEMENTS_IA_ORGANISATIONS/ENG-14_BILANS.md) et
[ENG-15](../ENGAGEMENTS_IA_ORGANISATIONS/ENG-15_COLLECTES.md).

**Statut : PLAN / CONDITIONAL.** Révision du 04/12/2026, base SHA: `82e2d434deb26091507fc0f6d303c4100329139c`. Ce texte ne prouve aucune intégration. référence historique au commit SHA: `82e2d434deb26091507fc0f6d303c4100329139c`.


Après R9 et preuve R6, sans dépendance à R8. **Changement important depuis novembre :** `apps/web/src/lib/organizations/`, `/api/organizations`, `/api/reports/organization` et `documentation/features/enterprise-organizations-CURRENT.md` décrivent déjà la fondation entreprise, membres et mandats, sites, campagnes, collectes, RSE et rapports privés. Réutiliser ces owners ; ne pas créer une console, table de structures, membership ou identité parallèle. La portée du site et la révocation de mandat s'appliquent à chaque lecture/mutation.

## Jalon 1 : attribution distincte

Ne pas confondre structure organisatrice principale, coorganisatrice, contributeur personnel, bénéficiaire effectif de la part et droit d'audience. La quote-part organisateur actuelle et la projection des actions liées restent des métriques existantes distinctes. Un rattachement de collecte, une coorganisation ou un partage salarié ne transfère pas de part. Pas de droit de gestion issu du transfert. Consommer seulement les preuves personnelles effectives R6. Affectation au niveau `(actionId,userId,metric,sourceRevision)`, pas de copie éditable de quantité. Organisateur canonique par défaut si admissible et identifiable, sinon unresolved. Vérifier bénéficiaire réellement habilité via owner Organizations ; les autres types de structures restent conditionnels si le mandat n'est pas couvert. Ne jamais créer une structure vérifiée depuis un nom libre.

Choix explicite du participant, serveur vérifie identités, source, droit, statut et scope, état pending si non vérifiable, bénéficiaire précédent conservé. Un seul effectif par part, transfert atomique audité, historique append-only, CAS/idempotence, retour organisateur. Correction/invalidation de source ou retrait de présence réconcilie la quantité et l'affectation effective, sans réattribuer implicitement de droits ni effacer historique. Les transferts ne modifient pas les mesures physiques, KPI, part personnelle, objectif IA, badges/XP. Réutiliser persistance existante si compatible ; à défaut extension minimale owner et preuves SQL/RLS, pas de deuxième registre de quantités.

## Distribution du lot 2

Le contrat de distribution ENG-15 sépare le résultat physique, les historiques et les attributions effectives. Les décisions versionnées et leur audit sont conservés sans copier les quantités. Les parts d’annuaire restent réservées. Les projections privées Web et Mobile utilisent les sources canoniques de participation. Le lot 3 ajoute la mobilisation volontaire vers les objectifs et conserve les liens directs comme historique sans crédit automatique. La réception SQL et la convergence Supabase sont suivies par les workflows protégés.

## Jalon 2 : intégrer au bilan RSE existant

Trois projections non additionnables : mobilisation (participations partagées admissibles, personnes uniques si réellement dédupliquées), quantités personnelles attribuées à structure (bénéficiaire effectif unique, provenance/ couverture/révision), total physique des actions liées (contexte). Ne pas additionner ces deux masses, ni laisser les parts transférées créditées chez l'organisateur. Respecter le contrat de coorganisation et déduplication d'Action ; ne pas modifier la définition CURRENT de la projection organisateur par simple transfert. Le RSE existant reste utilisable sans attribution personnelle. Ajouter seulement l'indicateur d'attribution prouvé, avec période, site, campagne, rôle, couverture, correction, export selon droit. Ne pas autoriser reconstitution d'une ligne membre via filtre fin, protéger petits groupes, minimiser identité et métadonnées ; aucune lecture des imports IA privés. Pas de classement salarié. Un scope ambigu ou part non caractérisée = NA/unattributed.

Tests membre/manager/owner et non-membre, site étranger, mandat révoqué, structure ambiguë, pending, transfert concurrent/rollback, correction/annulation, somme des bénéficiaires <= parts admissibles, invariance du total physique et récompenses, coorganisation sans double crédit, CSV/agrégat privé, petit groupe et non-fuite. Exécuter preuves PostgreSQL/transaction/A-B et E2E ciblés sur environnement autorisé ; ne pas réappliquer les migrations entreprise existantes.

**STOP CONDITION** : attribution unique et réversible, chiffres RSE séparés et scope vérifié, aucune duplication d'organisation ou de quantité, aucun accès aux usages IA personnels.
