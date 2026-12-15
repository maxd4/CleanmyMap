# ENG-14 : Bilans personnels et organisationnels

**PLAN.** Objectif : enregistrer une estimation IA dans un seul bilan de destination, consolider les usages et les engagements sans duplications, sécuriser la lecture collective. Dépendances et owners : [README](README_CODEX.md).

## Rattachement et adoption

Le parcours lié accepte un compte personnel ou une organisation active
explicitement choisie. Un membre peut déclarer son propre usage professionnel.
La gestion d’un objectif collectif reste réservée aux responsables autorisés.
Les anciens rattachements multiples restent consultables comme historique et
doivent être résolus explicitement avant une nouvelle consolidation.

L’adoption volontaire crée une version d’objectif à partir d’une déclaration ou
d’une version de bilan. Elle conserve la référence, la qualification, les cibles
et la méthode. Un même plan ne crée qu’un objectif effectif par bénéficiaire.
Une révision conserve les versions précédentes et révoque la publication de la
version précédente. L’enregistrement d’une estimation ne crée aucun objectif.

## Contrats métier

- Une déclaration conserve sa source canonique, sa période [début, fin[ UTC, l'auteur authentifié, la provenance, le statut actif/exclu, la normalisation et le snapshot de calcul serveur versionné. Étendre l'owner existant plutôt que créer une seconde table de faits IA. Distinguer auteur, propriétaire responsable de la source, bénéficiaire comptable et audience autorisée. Ces noms sont conceptuels ; adapter au schéma existant.
- Bénéficiaire effectif : personnel (identité serveur) ou organisation vérifiée (organisation et site autorisé explicites). Un seul bénéficiaire actif par déclaration. Une copie de rapport n'est pas une nouvelle déclaration. Un calcul anonyme ou connecté non enregistré reste un scénario sans effet sur les agrégats.
- Déclaration individuelle : son auteur confirme l'enregistrement et l'affectation ; l'organisation ne peut pas importer ou déplacer ses usages personnels à son insu. Déclaration professionnelle collective : responsable habilité confirme source autorisée, période, licence/compte ou périmètre de population couvert, granularité, couverture et attestation de provenance. Un membre ordinaire peut contribuer volontairement son propre usage professionnel ; ne peut pas déclarer une consommation collective pour tous sans mandat.
- Contrôler les chevauchements existants et étendre la réconciliation au même périmètre d'activité à travers bénéficiaires : identité de relevé/hashes, compte ou licence source lorsque disponible, fournisseur, intervalle, sous-ensemble déclaré. Ne pas sommer agrégat collectif et détail qui le compose. Ne pas bloquer à tort deux utilisateurs distincts ayant le même fournisseur et les mêmes dates. Identité ou couverture indéterminée : marquer conflit à résoudre, exclure de la consolidation commune jusqu'à résolution explicite, sans exposer de données privées d'un tiers. Les imports originaux et preuves restent protégés.
- Pour les sources d'activité partielle, préserver les compteurs d'origine et estimations additionnelles des lots scientifiques. Ne jamais agréger deux révisions d'une même source. Correction, exclusion, réimport, changement de bénéficiaire et suppression doivent recalculer la projection, sans écrasement silencieux des historiques. Respecter suppression RGPD : audit minimisé et sans rétention cachée de données supprimées ; un snapshot exporté ancien reste historique selon la politique applicable.

## Engagements et consolidation

- Distinction entre empreinte IA historique (kWh, kgCO2e, eau et autres dimensions par périmètre), plan d'action accepté (objectifs volontaires), réalisations admissibles et reste à réaliser. Le plan conserve identifiant/version de recommandations, profil, horizon, budget, hypothèses et référence de déclaration ou groupe de déclarations couvertes. Seuls les objectifs explicitement adoptés s'additionnent ; un recalcul d'un même plan ne crée pas une deuxième cible. Un plan collectif peut couvrir plusieurs déclarations sans duplication des objectifs. Un plan révisé remplace sa version effective avec historique.
- Objectifs terrain : kg hors mégots, mégots, temps indicatif, actions ; autres objectifs : quantité, coût, durée, démarches ou jalons selon action. Les recommandations non acceptées et activités prévues ne sont pas des réalisations. Agréger uniquement des unités et périmètres compatibles, avec statut de preuve et couverture. Pour chaque objectif quantitatif compatible, reste = max(0, cible effective - réalisations affectées admissibles), surplus affiché séparément. Pas de soustraction aux émissions IA historiques ni de dette implicite. Ne pas appliquer un même réalisé à plusieurs objectifs chevauchants ; chaque allocation est traçable et ne dépasse pas le réalisé source.
- Périodes : usage selon dates de consommation, contributions selon date de réalisation, plan selon horizon d'action ; aucune proratisation d'un agrégat traversant une frontière sans données adaptées. Afficher bilan cumulatif et filtres de période, y compris actions ultérieures liées à un plan historique. Ne pas confondre budget fournisseur et budget volontaire.
- Conserver `NA`, mesures, déclarations, estimations, scénarios, opérationnel/ACV et méthodologies séparés. Une révision méthodologique ne doit pas modifier l'ancienne estimation en silence.

## Autorisations et persistance

- Réutiliser adhésions actives, rôle et site serveur pour chaque lecture et mutation. Pas d'accès sur nom libre, email/domaine ou rôle de parcours. Les responsables gèrent leurs déclarations professionnelles et plans organisationnels dans leur scope ; les membres peuvent lire les agrégats autorisés et soumettre leur contribution volontaire. Un site_manager reste limité à son site.
- Les détails des usages personnels (fournisseur, modèle, compte, facture, logs, coûts, identifiants) restent privés par défaut, même si affectés au bilan d'une entreprise. Partager seulement les agrégats minimaux autorisés, éviter réidentification par petites cellules/filtres différenciés ; restreindre ou masquer si nécessaire. L'auteur garde accès à ses données propres. Ne jamais exposer de transcripts, clés ou identifiants Clerk bruts. `private, no-store` et réponses minimisées. Aucun nouvel accès public ou admin général.
- Après retrait d'adhésion, fermer immédiatement les lectures/mutations organisationnelles ; préserver les attributions historiques valides et minimisées sans transfert automatique. La correction d'une source personnelle, exclusion ou suppression doit réconcilier ses agrégats sans nécessiter un droit organisationnel révoqué ; ne pas ouvrir pour autant l'organisation à l'ancien membre. Changement volontaire de bénéficiaire exige droits actuels côté destination et règles auditées de correction du bilan source ; un responsable ne déplace pas les sources personnelles d'autrui.
- Transactions atomiques, contrôle d'état/révision, idempotence, contraintes SQL de cardinalité et ownership, RLS/grants stricts, validations serveur et pagination bornée. Aucun payload client ne détermine propriétaire ou snapshot calculé. Migrations forward-only, ne pas appliquer à distance sans procédure autorisée. Favoriser agrégats dérivés à la lecture ; aucune table parallèle de consommation.

## STOP CONDITION

Une même activité n'est comptée qu'une fois ; un utilisateur et une organisation vérifiée peuvent consulter leurs bilans et plans autorisés, les corrections réconcilient les projections, les usages privés restent protégés. Tests ENG-14 dans [RECETTE](RECETTE.md), mise à jour des contrats CURRENT concernés et publication conforme à AGENTS.md.
