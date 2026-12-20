# ENG-16 : Contributions complémentaires et financements

**CURRENT — contrat de déclaration et d’affectation intégré.** Objectif : enregistrer et suivre les actions réellement exécutées proposées par le catalogue qualifié, en réutilisant le bénéficiaire ENG-14. Compatible avec les intentions de financement de l'ancien plan 16, sans deuxième registre financier si un owner existe.

## Contrat minimal

Une contribution possède une identité canonique, un auteur authentifié, un bénéficiaire unique, une référence de type/catalogue et sa version, un plan facultatif, un périmètre et une date de réalisation. Champs facultatifs selon type : quantité/unité, temps personnel et collectif (distinct), temps administratif, jalons/démarches, montant et devise, organisme/projet et référence de preuve, résultat physique documenté avec unité, périmètre, méthode et source. Utiliser unités cohérentes et montants décimaux exacts (ou unités monétaires mineures) selon les conventions existantes ; ne pas sommer des devises différentes. Validation stricte, valeurs finies non négatives sauf corrections modélisées, bornes raisonnables, texte minimisé.

Séparer les états de réalisation (`prévu`, `réalisé déclaré`, `annulé`) et le niveau de preuve (`déclaré`, `documenté`, `vérifié` seulement via preuve et autorité adaptées). Pour les financements, distinguer montant prévu/engagé/versé/dépensé/justifié selon nature ; un montant versé et sa justification ne sont pas deux dépenses. Historique versionné et corrections, pas de cumul des états. Une démarche administrative déclarée peut compter comme jalon, jamais automatiquement comme résultat climatique. Aucun statut vérifié accordé par simple upload, auto-attestation ou rôle gestionnaire.

## Cas et garde-fous

- Financement : montant effectivement versé, date, bénéficiaire, organisme, nature (don, financement de projet, prestation, etc.), référence facultative. Si réduction climatique vérifiée disponible, conserver projet, preuve, quantité, unité, méthode, période et référence d'allocation/retrait pour éviter de revendiquer deux fois la même réduction. Le montant ne donne aucun CO2e par simple division par un prix théorique. Les simulations de budget ne sont pas des achats ni des preuves.
- Sobriété IA/énergie : baseline, période et mesure ou estimation comparable si disponibles. Réduction future distincte de l'empreinte passée, pas de retranchement rétroactif. Prévention, réemploi/réparation : quantités et résultats qualifiés seulement selon catalogue et preuve de substitution. Mobilité, projet pédagogique, restauration écologique : temps, jalons, actions ou métriques propres sans équivalence carbone forcée.
- Les quatre profils (particulier, entreprise, association, établissement scolaire) déterminent les propositions du catalogue, pas les droits de mutation. Une organisation non prise en charge par les contrats d'adhésion actuels ne reçoit pas de compte fictif ; ne pas étendre silencieusement le bootstrap. Les déclarations personnelles restent possibles.
- Justificatif facultatif : préférence pour référence minimale, lien ou description sans donnée sensible ; réutiliser un stockage privé existant seulement si autorisé et nécessaire. Si fichier supporté, validation MIME/taille, accès scope serveur, révocation, rétention/suppression et aucune publication publique. Ne pas exiger d'informations bancaires, fiscaux complets, pièces d'identité ou données de salariés.
- Prévenir les doublons par identifiant de requête, référence source et périmètre lorsque disponibles ; ne pas prétendre reconnaître tous les dons manuels sans preuve. Signaler les conflits potentiels sans fuite. Une même contribution ne peut être simultanément personnelle et organisationnelle ; mutation d'affectation atomique et auditée. Correction/annulation réconcilie le plan et les agrégats. Comptabiliser l'acte réalisé et les résultats physiques uniquement selon leur niveau de preuve, pas les promesses. L'absence de quantification environnementale n'empêche pas le suivi de la démarche ou du montant.

## Hors périmètre

Pas de paiement, marketplace, collecte de fonds, vérification bancaire, reçu fiscal, certification carbone, éligibilité réglementaire automatique ou garantie de neutralité. Aucun prix fixe de crédit carbone et aucun facteur scientifique nouveau non qualifié. Aucun accès aux justificatifs d'un autre membre sans mandat précis.

## STOP CONDITION

Une contribution prévue peut être déclarée réalisée, documentée, corrigée ou annulée et projetée dans le bon bilan, avec montants, temps, démarches et preuves distincts. Aucune équivalence climatique réelle déduite d’un montant. Les comparaisons conventionnelles exigent un tarif compatible enregistré. Exécuter les cas ENG-16 de [RECETTE](RECETTE.md), mettre à jour les owners et publier conformément à AGENTS.md.

## Contrat réalisé

Les déclarations versionnées utilisent le catalogue canonique et le bénéficiaire unique ENG-14. Les versements compatibles alimentent une équivalence conventionnelle selon le tarif historique enregistré. Les montants sans tarif restent financiers. Les justificatifs sont privés, les corrections et transferts libèrent les affectations. Le parcours déclaratif ne vérifie aucun bénéfice climatique. Voir le contrat [objectifs et progression](../../../features/reports/impact-goals-and-progression.md#eng-16--contrat-intégré-au-bilan).
