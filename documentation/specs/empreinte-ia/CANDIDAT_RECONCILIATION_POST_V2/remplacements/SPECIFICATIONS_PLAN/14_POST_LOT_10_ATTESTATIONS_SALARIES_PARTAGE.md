# R9 (ancien lot 14) : preuves personnelles et partage sélectif

**Statut : PLAN / CONDITIONAL.** Révision du 04/12/2026, base lue `82e2d434deb26091507fc0f6d303c4100329139c`. Ce texte ne prouve aucune intégration. [Version historique](https://github.com/maxd4/CleanmyMap/blob/82e2d434deb26091507fc0f6d303c4100329139c/documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/14_POST_LOT_10_ATTESTATIONS_SALARIES_PARTAGE.md).


Après R6 et R7, sans dépendance R8. Réutiliser `engagement-proof-projection.ts`, dossier bénévole Markdown et attestation existante (`engagement-attestation-pdf-section.tsx` si toujours owner). Le PDF vierge à signer n'est pas une signature officielle ; ne pas créer de signataire ou certification. Aucun droit employeur général ni affectation de part dans R9.

## Jalon 1 : preuve personnelle

Projection en lecture seule de la révision effective, action/participant/date/organisateur vérifiable, kg hors mégots, mégots, provenance individuelle/estimée/unavailable, méthode/version, éligibilité et correction. Dédupliquer action/utilisateur/métrique. `quote_part` jamais pesée individuelle ; ne pas certifier durée individuelle, filière ni bénéfice ACV absent. Préserver l'accès scope Actions, y compris public/invite/internal ; ne partager une action privée que si le contrat et le droit du destinataire le permettent. Ne pas dupliquer les faits. Intitulé « Attestation de données CleanMyMap », date/version et absence de signature tierce visibles, distincte du modèle signé par une structure.

## Jalon 2 : partage et confidentialité

Aucun partage par défaut. Sélection explicite période/actions/champs, export minimal sans tokens, prompts, facture, coût IA, challenge, identifiant brut de tiers ou données non autorisées. Partage hébergé par lien opaque expirant/révocable uniquement via l'owner Reports si adapté aux documents privés, sinon extension minimale distincte du partage public ; `no-store`, validation de droits côté serveur au moment de la livraison, aucun accès par nom d'entreprise ou domaine email. Un PDF téléchargé n'est pas révocable ; version corrigée/superseded visible pour document hébergé. Un partage ne change pas bénéficiaire, collecte ou progression. Retrait d'accès, suppression compte, idempotence/concurrence ; ne pas supposer que le consentement salarié est juridiquement libre du seul fait du clic, cadre `17` à vérifier pour pilote. Entrée via profil/dashboard et lien contextuel Reports selon routes actuelles, pas de compte employeur implicite.

Tests projection, source incohérente, A/B, ID falsifié, révocation/expiration, PDF minimal et course pendant livraison, absence de publication, correction et absence de mutation de fait au GET, preuves SQL/RLS si nouvelle persistance, E2E authentifié. Actualiser owners et fiches.

**STOP CONDITION** : une personne peut produire et partager sélectivement une preuve traçable, révoquer son accès hébergé, sans ouvrir l'historique IA ou transférer sa contribution.
