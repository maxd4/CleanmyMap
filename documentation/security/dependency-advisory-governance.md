# Gouvernance des advisories de dépendance

## Couverture des contrôles et choix d’outillage

Le contrôle `security:dependencies` utilise `npm audit` sur le lockfile
racine. Il bloque les niveaux High/Critical hors exceptions exactes documentées.
Il ne consulte pas les advisories PyPI et ne constitue pas un audit des actions
GitHub. Les fichiers `requirements-*.txt`, dont les contraintes verrouillées et
les entrées à hashes, relèvent de la configuration pip de Dependabot. La
présence d’un paquet dans le graphe GitHub ne prouve pas son absence de
vulnérabilité. Vérifier les alertes et les paramètres de sécurité sur GitHub
pour établir l’état distant.

Le contrôle de secrets examine les fichiers suivis et les fichiers non suivis
non ignorés, ou le périmètre Git explicitement sélectionné en CI. Les fichiers
`.env*` suivis sont inclus. Les fichiers locaux ignorés restent hors de ce
contrôle. Le lockfile npm est examiné pour les identifiants sensibles, avec un
filtrage des métadonnées et hashes d’intégrité attendus. Les jetons GitHub et
les en-têtes de clés privées sont reconnus. Le contrôle local ne parcourt pas
les anciens commits en mode normal et ne vérifie pas la validité des jetons.

| Outil | Décision | Motif |
| --- | --- | --- |
| Gitleaks | MIXTE | Le scanner local reste le contrôle principal. Le CLI v8.30.1 complète la CI sur les seuls commits du candidat : la règle générique a bloqué des formats Supabase modernes, un token Vercel synthétique et une clé API générique que le scanner local ne détectait pas. Une règle ciblée couvre aussi le préfixe `sbp_`. Son mode Git couvre les secrets supprimés d'un commit récent. |
| OSV-Scanner | CONSERVER_EXISTANT | Dependabot couvre npm, pip et GitHub Actions dans la configuration. `npm audit` ne couvre pas PyPI ni les sévérités inférieures à High. Un contrôle OSV ciblé sur les fichiers Python pourra être évalué si une preuve locale des advisories est requise. |
| Renovate | CONSERVER_EXISTANT | Les écosystèmes nécessaires sont déjà configurés dans Dependabot, avec des groupes de sécurité sans exclusion. Les mises à jour hors groupes de version restent possibles. |

Références des capacités des outils

- [Gitleaks, modes de lecture](https://github.com/gitleaks/gitleaks#usage)
- [Gitleaks v8.30.1, release et licence MIT](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)
- [Supabase, types de clés API et clé publishable publique](https://supabase.com/docs/guides/getting-started/api-keys)
- [OSV-Scanner, formats pris en charge](https://google.github.io/osv-scanner/supported-languages-and-lockfiles/)
- [Renovate, gestionnaires](https://docs.renovatebot.com/modules/manager/)
- [GitHub, écosystèmes du graphe](https://docs.github.com/en/code-security/reference/supply-chain-security/dependency-graph-supported-package-ecosystems)

La comparaison a utilisé uniquement des valeurs fictives, via le code de
l'audit local et le CLI construit depuis le tag v8.30.1. Sur dix valeurs
sensibles synthétiques (clés Supabase `sb_secret_` et `sbp_`, Vercel, Clerk,
Stripe, Resend, Sentry, PostHog, Upstash et une clé API générique), le scanner
local en a détecté six; Gitleaks avec ses règles par défaut en a détecté neuf.
Le probe `sbp_` a ensuite montré que le défaut devait être couvert par une
règle dédiée. Le scanner local a détecté
le DSN Sentry synthétique que la configuration Gitleaks par défaut a manqué.
Une URL Supabase publique et un placeholder à faible entropie n'ont été bloqués
par aucun des deux. Les mêmes probes JSON, YAML et log ont confirmé le bénéfice
de la règle générique. Ce jeu ciblé mesure ces formats, pas un taux global de
précision sur les dépôts réels.

La CI télécharge l'archive Linux officielle v8.30.1 et vérifie son SHA-256
épinglé avant exécution. Le CLI analyse uniquement la plage du candidat avec
redaction intégrale, sans `gitleaks-action`. Le fichier [`..\\..\\.gitleaks.toml`](../../.gitleaks.toml)
étend les règles par défaut et n'autorise que le préfixe public
`sb_publishable_` pour `generic-api-key`; une règle dédiée détecte `sbp_`.
`sb_secret_` et les autres clés restent détectables. Aucun parcours complet de l'historique n'est ajouté
à chaque push; `gitleaks git --log-opts="--all" --redact=100 .` reste une
investigation explicite et séparée.

## Périmètre

Cette gouvernance couvre les advisories de dépendance explicitement traitées
dans le graphe de `apps/mobile`. Elle ne constitue pas une exception globale de
package, de niveau de sévérité ou de scanner.

| Advisory | CVE | Package utilisé dans `apps/mobile` | Chemin transitif | Correctif couvert |
| --- | --- | --- | --- | --- |
| [GHSA-w3rx-r6r6-pgpr](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) | CVE-2025-71330 | `apps/mobile/vendor/image-size` `2.0.3` | `@expo/metro` → `metro` → `image-size` | Rejet des entrées ICNS trop courtes, hors limites ou non progressives |
| [GHSA-5p2g-fcmc-qvqq](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq) | CVE-2025-71329 | `apps/mobile/vendor/image-size` `2.0.3` | `react-native` → `@react-native/community-cli-plugin` → `metro` → `image-size` | Conservation de la garde de progression des boîtes JXL/HEIF de taille nulle |
| [GHSA-528h-pc64-c93x](https://github.com/advisories/GHSA-528h-pc64-c93x) | CVE-2026-71429 | `apps/mobile/vendor/stream-json` `1.9.1` | `@clerk/expo` → `@clerk/clerk-js` → `@solana/wallet-adapter-base` → `@solana/web3.js@1.99.0` → `jayson@4.3.0` → `stream-json` | Backport CommonJS borné à `StreamValues` et `Verifier`, sans surface de filtres JSON |
| [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv) | CVE-2026-85393 | `apps/mobile/vendor/node-forge` `1.4.0` | `expo@57.0.27` → `@expo/cli@57.0.28` → `node-forge`, et `@expo/code-signing-certificates@0.0.6` → `node-forge` | Backport du contrôle du nombre d'enfants de `DigestAlgorithm` depuis `forge#1152` (`ceba344...`) |
| [GHSA-VFJ7-8CJW-P6XM](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) | CVE-2026-93687 | `apps/mobile/vendor/braces` `3.0.4` | `micromatch@4.0.8` → `braces` dans Metro et l'outillage ESLint | Backport borné de profondeur de parsing ; voir `apps/mobile/vendor/braces/SECURITY-PATCH.md` |
| [GHSA-GCQX-W48M-W2H4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) | CVE-2026-93753 | `apps/mobile/vendor/deepmerge` `4.3.2` | `expo@57.0.27` → `@expo/config@57.0.10` → `deepmerge` | Backport du rejet explicite des clés prototype ; voir `apps/mobile/vendor/deepmerge/SECURITY-PATCH.md` |

## Correctifs de graphe Expo et Web sans migration SDK

Les alertes `GHSA-3g3m-2fjr-6pw4` (`glob`) et
`GHSA-g3hv-75wg-m249` (`minimatch`) atteignent le graphe runtime mobile et Web
par Expo (`@expo/cli`, `@expo/config`, `@expo/config-plugins`,
`@expo/fingerprint`, `@expo/metro-config`) et Sentry (`@sentry/bundler-plugins`).
Le contrat mobile reste Expo SDK 57 ; une migration SDK majeure n'est donc pas
une correction proportionnée de ces advisories. Les overrides racine résolvent
`glob` vers `14.0.7` et `minimatch` vers `11.0.10` sur ces chaînes (les
plugins ESLint historiques conservent `minimatch@3.1.5` non vulnérable), sans
changer les manifests Expo ni les permissions natives. Le backport `deepmerge`
est limité au consommateur Expo et garde l'API CommonJS requise.

Vérification des dernières releases compatibles Expo SDK 57 le 2026-11-22 :
`expo@57.0.33` déclare `@expo/cli ^57.0.34`, `@expo/config ~57.0.11`,
`@expo/config-plugins ~57.0.13`, `@expo/fingerprint ^0.20.16` et
`@expo/metro-config ~57.0.14`. Les releases correspondantes d'Expo ont corrigé
leurs plages `glob` en `^14.0.3`, également déclarée par
`@sentry/bundler-plugins` ; `14.0.7` satisfait le correctif minimal `14.0.6`. En revanche,
`@expo/fingerprint` conserve volontairement une plage `minimatch ^10`. La PR
officielle [expo/expo#53091](https://github.com/expo/expo/pull/53091), fusionnée
le 2026-11-06, a fermé l'issue [#52735](https://github.com/expo/expo/issues/52735) :
elle retire `glob` de `@expo/fingerprint`, mais garde minimatch en place et
documente pourquoi.

Trois constats doivent rester distincts :

- **Vulnérabilité déclarée :** GHSA-g3hv-75wg-m249 classe les versions
  `minimatch <11.0.1` dans sa plage affectée. `10.2.6` demeure donc déclarée
  vulnérable par l'advisory et peut rester signalée par les scanners ; la
  décision d'Expo ne modifie pas l'advisory ni les autres usages de minimatch.
- **Exploitabilité selon Expo :** pour l'usage de `@expo/fingerprint`, le
  mainteneur indique que le traitement vulnérable exige
  `optimizationLevel >= 2`, alors que fingerprint utilise `dot: true`, garde
  la valeur par défaut `1` et n'expose pas de configuration permettant de la
  porter à `2`. Expo considère donc cette advisory non exploitable dans cet
  usage précis. Ce constat ne vaut pas pour tous les consommateurs de minimatch.
- **Compatibilité et comportement :** `minimatch@11` n'est pas tenu pour
  universellement compatible avec fingerprint. Expo relève des changements de correspondance
  au-delà de globstar, notamment pour les extglobs et certains motifs malformés ;
  ceux-ci peuvent modifier les chemins retenus et donc les résultats de
  fingerprint. La version 11 n'est pas un remplacement sémantiquement neutre.

Le contrat Expo SDK 57 garde `@expo/fingerprint@0.20.17` (plage amont
`minimatch ^10.2.6`), tandis que l'override racine sélectionne désormais
`minimatch@11.0.10` pour cette instance afin de dépasser la version vulnérable.
Cette sélection est hors de la plage déclarée par Expo : `npm ls` la signale
comme `invalid`, ce qui rend visible l'écart de contrat semver. Elle n'affirme
pas une compatibilité amont générale. La validation locale exécute réellement
`createFingerprintAsync` sur `apps/mobile`, vérifie un hash et des sources,
et compare les décisions d'exclusion de tous les chemins mobiles avec les
objets `Minimatch` 11 précompilés ; les chemins APK ignoré et source conservée
sont également vérifiés. Une comparaison antérieure du fingerprint mobile
avec `10.2.6` et `11.0.10` avait produit le même hash et les mêmes 108 sources.
Cette preuve reste limitée à la version et à l'arbre mobile courant ; elle ne
neutralise pas les différences de correspondance documentées par Expo.
Expo explique que le risque d'épuisement mémoire lié à globparts ne
s'applique pas à son usage du Fingerprint, qui conserve l'optimisation par
défaut et ne reçoit pas de motifs contrôlés par un attaquant ; Fingerprint
utilise directement `Minimatch`, pas la méthode `minimatch.escape()` visée par
GHSA-c859-jr93-m5j4. Cette qualification est limitée à ce consommateur et à
cette version, et ne constitue pas une exemption globale. Voir l'analyse et la
décision upstream [Expo #52735](https://github.com/expo/expo/issues/52735).

Le test `apps/mobile/security/expo-glob-minimatch-security.test.mjs` fixe les
trois assertions de version sur la résolution 11.0.10 et conserve les tests de
filtrage des chemins. Les sélecteurs d'override spécifiques aux plages
`^10.2.2`, `~10.2.4` et `^10.2.6` ont été retirés : l'override global
`minimatch: 11.0.10` couvre ces consommateurs et le lockfile régénéré conserve
la même sélection. Les branches ESLint historiques restent explicitement
protégées en `3.1.5`.

Les plugins ESLint historiques restent sur `minimatch@3.1.5`. Leur
`brace-expansion` est fixé à `1.1.21`, compatible avec cette branche CommonJS ;
les branches `minimatch@11.0.10` gardent `brace-expansion@5.0.12`. `ws@8.23.0`
remplace aussi la résolution exacte `8.21.0` de viem, tandis que les branches
Metro/React Native restent en `ws@7.5.14`.

La chaîne Clerk (`@clerk/backend` → `standardwebhooks`) résout
`@stablelib/ed25519@2.1.1`. Le test
`apps/mobile/security/clerk-ed25519-security.test.mjs` vérifie le chargement
CommonJS de `standardwebhooks`, une signature valide, une signature altérée et
le rejet d'une signature Ed25519 non canonique. Le contrat Clerk et les
protections des webhooks restent inchangés.

Les chemins et versions sont vérifiés par
`apps/mobile/security/expo-glob-minimatch-security.test.mjs`,
`apps/mobile/security/deepmerge-security.test.mjs` et par le lockfile ; aucun
ignore global Dependabot n'est ajouté.

Pour `fast-xml-parser@5.2.5` (8 advisories High/Critical dont
`GHSA-m7jm-9gc2-mpf2` via `@aws-sdk/xml-builder` et `@aws-sdk/client-s3@3.940.0`),
`@aws-sdk/client-s3` est mis à jour vers `3.1173.0`, ce qui supprime la
dépendance transitive à `fast-xml-parser` tout en préservant l'API S3 utilisée
par `scripts/ci/publish-supabase-backup-r2.mjs` (examinée en regard de la PR
Dependabot #192 sans fusionner son manifeste obsolète).

## Mitigation effectivement versionnée

`image-size@2.0.3` est un package local CleanMyMap basé sur le code publié de
`image-size@1.2.1`. Ce package n'est pas une release npm upstream : sa version
`2.0.3` sert à rendre le backport explicite pour le lockfile et les outils
d'advisories.

Les deux correctifs sont documentés dans
`apps/mobile/vendor/image-size/SECURITY-PATCH.md` et vérifiés par
`apps/mobile/security/image-size-security.test.mjs`. Le lockfile résout le
package local `vendor/image-size` en version `2.0.3`.

Les overrides Metro de `package.json` redirigent les deux résolutions utilisées
par l'application mobile :

- `metro@0.84.5` vers le package local `vendor/image-size` ;
- `metro@0.87.0` vers le package local `vendor/image-size`.

Cette mitigation remplace l'ancienne acceptation de risque. Il n'y a donc plus
de date d'expiration ni de renouvellement périodique à maintenir
pour cette décision locale. Dependabot et CodeQL restent actifs, et le dépôt
exécute désormais le contrôle de dépendances sur chaque `push` vers `main` et
chaque Pull Request ciblant `main`, indépendamment des fichiers modifiés. Le job exécute
d'abord `node --test scripts/security/audit-dependencies.test.mjs`, puis le
gate reproductible `npm run security:dependencies`, qui lance exactement
`npm audit --json` et refuse toute vulnérabilité `High` ou `Critical` qui ne
correspond pas à une mitigation exacte. Le planner conserve sa distinction
`dependencyGraphRelevant`/`dependencyAuditRelevant` pour les contrôles locaux,
mais elle ne peut plus produire une preuve CI `SKIPPED_BY_SCOPE` pour ce job.
Il n'existe ni ignore global, ni exception
par package, ni exception par niveau de sévérité.

Le champ diagnostique `RUNTIME_SCOPE` est dérivé du graphe `packages` du
`package-lock.json`. Il suit les `dependencies` et `optionalDependencies` des
workspaces réels `apps/web` et `apps/mobile`, puis distingue
`WEB_RUNTIME`, `MOBILE_RUNTIME`, leur combinaison, `DEV_BUILD_ONLY` lorsqu'une
chaîne n'est atteignable que depuis les devDependencies connues, et
`UNCLASSIFIED` lorsqu'aucune reachability n'est démontrée. Cette classification
ne modifie jamais l'enforcement : tout High/Critical non couvert par une
mitigation exacte reste bloquant.

Les exceptions du gate sont limitées aux cinq lignes du registre versionné dans
`scripts/security/audit-dependencies.mjs`. Chaque ligne doit matcher exactement
l'advisory, le package, la version et le chemin résolu, et référence cette
documentation ainsi que le test de sécurité du backport. Une alerte qui ne
correspond pas à ces quatre éléments reste bloquante, y compris lorsqu'elle
concerne un package vendorisé. Le gate peut donc rester en échec si le graphe
contient une alerte High/Critical non mitigée ; aucune baseline ne la ratifie.

## Mitigation `braces` sans release upstream

Le diagnostic peut relayer plusieurs parents (`@clerk/expo`, Expo, Metro,
React Native et `eslint-config-next`) alors que l'advisory racine est
`[GHSA-VFJ7-8CJW-P6XM](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)` /
`CVE-2026-93687` sur `braces@3.0.3`. La chaîne historique passe notamment par
`micromatch@4.0.8` puis `braces@3.0.4` dans Metro et `fast-glob` dans l'outillage
ESLint Web.

L'advisory upstream indique que les versions `braces <= 3.0.3` sont affectées
et qu'aucune version corrigée n'est publiée. Le suivi mainteneur est conservé
dans [micromatch/braces#70](https://github.com/micromatch/braces/issues/70).
Le graphe actuel atteint le backport local depuis `apps/mobile` via
Expo/Metro et depuis l'outillage Web via `fast-glob`. Le package local `3.0.4`
conserve l'API upstream et ajoute uniquement une garde de profondeur de parsing
à 1000 niveaux ; sa provenance, sa justification et sa preuve sont versionnées
dans `apps/mobile/vendor/braces/SECURITY-PATCH.md` et
`apps/mobile/security/braces-security.test.mjs`. Le registre de
`scripts/security/audit-dependencies.mjs` couvre exactement l'advisory
`GHSA-VFJ7-8CJW-P6XM`, le package `braces`, la version `3.0.4` et le chemin
`apps/mobile/vendor/braces` ; une autre version ou un autre chemin reste
bloquant. Cette mitigation locale ne constitue ni un ignore ni une réduction
de l'audit.

`BLOCKED_UPSTREAM_ADVISORIES` désigne uniquement la résolution upstream
vulnérable `braces@3.0.3`, qui reste bloquante faute de release upstream
corrigée. Le backport local exact `braces@3.0.4` est couvert par la mitigation
ci-dessus ; il ne transforme donc pas `3.0.3` en version acceptable et ne
justifie aucune exemption plus large.

La mitigation ne rend pas fiable un asset spécialement forgé par lui-même :
Aucun asset non fiable ne doit entrer dans un build Metro. Les assets d'un
build doivent provenir du dépôt contrôlé ou d'une source vérifiée avant
exécution de Metro.

## Mitigation `node-forge` du graphe Expo

Le package local historique `apps/mobile/vendor/node-forge` part exactement du tarball
publié `node-forge@1.4.0`. Il conserve sa licence, son identité et sa
provenance upstream, mais ne contient que `package.json`, `LICENSE`, ce
document et les 42 fichiers `lib/*.js` atteignables depuis l'entrée Node
consommée par les deux packages Expo. Les tests, exemples, documentation,
benchmarks, artefacts de build et modules runtime non atteignables sont exclus
du vendor reproductible.

Le seul changement de code est le contrôle de la cardinalité de la séquence
nichée `DigestAlgorithm`, repris du commit upstream
`ceba34402e329f0365134f23fe19898756527d65` de `digitalbazaar/forge#1152`.
`apps/mobile/security/node-forge-security.test.mjs` vérifie le vecteur RSA
forgé : la copie exacte vulnérable de `1.4.0` l'accepte, tandis que le
backport la rejette, puis exerce les fonctions node-forge réellement appelées
par `@expo/code-signing-certificates`.

Les overrides restent limités à `@expo/cli` et
`@expo/code-signing-certificates` et résolvent upstream vers
`node-forge@1.6.0`. Cette version couvre les sept advisories Dependabot
#294–#300 : [GHSA-q5xr-2c22-5qfr](https://github.com/advisories/GHSA-q5xr-2c22-5qfr),
[GHSA-9qhm-wq3j-j774](https://github.com/advisories/GHSA-9qhm-wq3j-j774),
[GHSA-j9p8-jr9h-jf4f](https://github.com/advisories/GHSA-j9p8-jr9h-jf4f),
[GHSA-v27q-xm59-5w47](https://github.com/advisories/GHSA-v27q-xm59-5w47),
[GHSA-4f24-j528-49r3](https://github.com/advisories/GHSA-4f24-j528-49r3),
[GHSA-cr65-7wx4-q5vw](https://github.com/advisories/GHSA-cr65-7wx4-q5vw) et
[GHSA-8vcw-c7rf-mfwq](https://github.com/advisories/GHSA-8vcw-c7rf-mfwq) ; leurs
versions corrigées minimales sont `1.4.6` ou `1.5.0`. Le passage à `1.6.0`
retient aussi les correctifs de sécurité publiés après `1.5.0` dans la
comparaison upstream. Les deux plages déclarées par Expo sont `^1.3.3` et
acceptent cette version.

Le test RSA reste une non-régression, conserve les contrôles PEM et d'origine,
et vérifie le smoke Expo sur les consommateurs installés. Le dossier historique
`apps/mobile/vendor/node-forge` reste inchangé. CleanMyMap ne déclare actuellement
ni `codeSigningCertificate`, ni `codeSigningMetadata`, ni `expo-updates` :
ceci protège le tooling Expo sans affirmer une exposition du runtime public.

### CodeQL `js/missing-origin-check` : contrôles d'origine locaux pour #938 et #939

Les alertes CodeQL #938 (`lib/prng.js`) et #939 (`lib/util.js`) ne sont plus
présentées comme de simples `FALSE_POSITIVE`. Le vendor local contient
désormais la mitigation réellement appliquée : les listeners de messages des
workers vérifient `e.origin` contre `self.location.origin` avant de traiter
`e.data`.

- #938 est couvert dans `lib/prng.js`, y compris le listener du worker et celui
  du thread principal ;
- #939 est couvert dans `lib/util.js`, y compris le listener du worker créé par
  `estimateCores`.

`apps/mobile/security/node-forge-security.test.mjs` vérifie la présence de ces
contrôles pour `prng.js` et `util.js`, avec un contrôle par listener. Cette
preuve est versionnée avec le backport local ; elle ne crée aucune exclusion
globale CodeQL et les alertes doivent rester revalidables par le scanner.

### CodeQL `js/polynomial-redos` : correctif du parseur PEM

Les trois alertes High de `lib/pem.js` sont traitées par un backport local :
les bornes BEGIN/END sont maintenant recherchées par parcours de marqueurs et
le type, les headers et le body sont validés séparément. La regex à
quantificateurs imbriqués et backreference a été supprimée ; le test de
marqueur malformé de grande taille est dans
`apps/mobile/security/node-forge-security.test.mjs`.

La comparaison upstream jusqu'à `v1.6.0` inclut désormais un correctif
PEM qui rejette les chaînes que d'autres parseurs interprètent différemment,
ainsi que des vérifications pour les messages malformés après BOM. Le vendor
historique reste volontairement sur sa copie partielle `1.4.0` et conserve
son backport PEM déjà testé ; il n'est pas remplacé par l'override npm.
Le détail de provenance et des APIs Expo est conservé dans
`apps/mobile/vendor/node-forge/SECURITY-PATCH.md`.

La frontière CURRENT ne fournit pas d'entrée non fiable à `pem.decode` : les
APIs PEM d'Expo sont présentes pour le tooling, mais CleanMyMap n'active ni
`updates.codeSigningCertificate` ni `updates.codeSigningMetadata`, et aucun
`extra.eas.projectId` n'est versionné dans le mobile tant que le rattachement
à un projet Expo réel n'a pas été effectué. Cette absence de consumer ne sert
pas de justification de conservation de l'alerte : le correctif local est
versionné et testé.

## Compatibilité `zod` de l'Expo CLI

Le graphe actuel atteint `zod` par `expo@57.0.27` → `@expo/cli@57.0.28`.
L'advisory `GHSA-MRHX-C7XC-M3W5` exige `zod >=4.6.6`, mais les releases
`@expo/cli` `57.0.28` à `57.0.32` déclarent encore `zod: ^3.25.76`. Aucun
correctif upstream compatible avec la ligne Expo 57 n'est donc disponible dans
le graphe vérifié le 2026-10-23.

Le `package.json` applique un override strictement limité à
`@expo/cli` : `zod: 4.6.7` (aligné sur `apps/web` et `>=4.6.6`). Le lockfile
résout `zod` vers `4.6.7`, sans ajouter de dépendance runtime directe à
l'application mobile ni dupliquer Zod. Les schémas actuellement utilisés
par l'Expo CLI (`object`, `enum`, `number`, `boolean`, `string`, `union`,
`literal`, `min`, `optional`, `url` et `array`) sont vérifiés positivement et
négativement par `apps/mobile/security/expo-zod-compatibility.test.mjs`, qui
charge précisément `zod` depuis `@expo/cli`.

Cette adaptation n'est pas une exception du gate : elle corrige la chaîne
Zod vers la version publiée corrigée, tandis que les backports vendorisés
`node-forge`, `image-size`, `stream-json` et `braces` restent inchangés. Une
sortie `npm ls` signalant une version `invalid` sur ce chemin exprime la plage
déclarée obsolète par `@expo/cli`, pas une résolution runtime différente ; le
test ciblé et `npm run security:dependencies` restent les preuves de la
compatibilité effective. L'override devra être retiré dès qu'une release Expo
déclarera une plage Zod corrigée.

## Compatibilité `jayson` et CVE-2026-71429

Le graphe mobile réel est :

```text
@clerk/expo
→ @clerk/clerk-js
→ @solana/wallet-adapter-base
→ @solana/web3.js@1.99.0
→ jayson@4.3.0
→ stream-json ^1.9.1
```

`jayson@4.3.0` utilise les chemins CommonJS historiques
`stream-json/streamers/StreamValues` et `stream-json/utils/Verifier`, puis
appelle `StreamValues.withParser()` pour lire un flux JSON-RPC. Le
`stream-json@3.6.0` upstream n'est pas un remplacement compatible : son
entrée est ESM et ses chemins publics sont différents. L'override global
`stream-json` a donc été supprimé.

`apps/mobile/vendor/stream-json` est un backport CleanMyMap versionné sous le
nom `stream-json` et la version de contrat `1.9.1` afin de satisfaire la plage
`^1.9.1` de `jayson`. Il ne prétend pas être le code upstream
`stream-json@3.6.0`.

La provenance upstream réellement conservée est limitée aux modules
nécessaires au contrat historique :

- le parseur incrémental `Parser` et son support UTF-8 ;
- `Assembler`, `StreamBase` et `streamers/StreamValues` ;
- `utils/Verifier` ;
- `utils/withParser` et le pipeline compatible `stream-chain@2.2.5`.

Le package CleanMyMap conserve les licences BSD-3-Clause correspondantes, mais
exclut volontairement toute la surface de filtres JSON concernée par
CVE-2026-71429. Les modules de filtres `pick`, `ignore`, `filter` et `replace`
ne sont ni embarqués ni résolubles. Il n'y a aucun override global et la
redirection reste limitée à `jayson@4.3.0`.

Le backport corrige également `GHSA-mjw6-4jj6-33hc` / `CVE-2026-104183`.
Dans les deux chemins d'assemblage avec et sans reviver, les clés JSON sont
écrites par `Object.defineProperty` comme propriétés propres, énumérables,
inscriptibles et configurables. Une clé `__proto__` reste ainsi une donnée JSON
sérialisable au lieu d'invoquer le setter historique d'`Object.prototype`.
Les objets reconstruits gardent leur prototype ordinaire, les tableaux
conservent leur comportement d'indexation et le reviver conserve la sémantique
de suppression par retour `undefined`.

La preuve comportementale correspondante est dans
`apps/mobile/security/stream-json-jayson-security.test.mjs` : objets racine et
imbriqués, clé `__proto__`, tableau, reviver, sérialisation, comparaison avec
`JSON.parse`, absence de modification des prototypes et absence de pollution
de `Object.prototype`, en plus des chemins CommonJS historiques et du
streaming incrémental existants. Le registre npm qualifie cette correction
uniquement pour `GHSA-mjw6-4jj6-33hc`, `stream-json@1.9.1` résolu vers
`apps/mobile/vendor/stream-json` ; il ne crée aucune exception générale.

`GHSA-hqr4-qq8f-hg3x` est requalifié `NOT_APPLICABLE` pour ce vendor précis :
l'advisory concerne les composants JSONC, alors que le package local ne contient
aucun parseur JSONC ni module JSONC associé. La vérification CURRENT combine
`npm ls jsonc-parser json-source-map --all --json` (aucun composant résolu,
sortie de projet vide) et l'absence de ces chemins dans
`apps/mobile/vendor/stream-json`. Cette qualification ne supprime pas le
signal npm attaché au nom upstream `stream-json` et ne constitue pas une
relaxation de l'accès public ou du contrôleur de sécurité.

La redirection est strictement scoped à `jayson@4.3.0` dans `package.json` :

```json
"jayson@4.3.0": {
  "stream-json": "file:apps/mobile/vendor/stream-json"
}
```

La garantie de streaming incrémental est vérifiée par
`apps/mobile/security/stream-json-jayson-security.test.mjs`, qui couvre le
chargement de `jayson`, les deux imports profonds, l'émission incrémentale
d'une valeur complète, plusieurs valeurs sur un flux ouvert, un JSON
fragmenté, l'absence de callback avant complétion, l'erreur JSON invalide, un
échange JSON-RPC minimal via `jayson.Utils.parseStream()` et l'absence des
modules de filtres exclus. Une requête complète ou fragmentée est émise dès
qu'elle est complète, sans attendre EOF ; plusieurs requêtes successives sont
émises dans l'ordre sur une connexion persistante.
La chaîne effective doit rester vérifiable avec
`npm ls jayson stream-json @solana/web3.js`; aucun contrat fonctionnel de
Clerk, Supabase ou Solana n'est modifié et ce lot ne migre pas vers
`@solana/kit`.

`npm audit` conserve un signal attendu sur le nom et la version de contrat
`stream-json@1.9.1` : le scanner ne peut pas inspecter le contenu du package
local ni déduire que les filtres concernés ont été retirés. Ce signal n'est pas
ignoré globalement ; il est contrôlé par le test de surface local ci-dessus et
doit rester visible jusqu'à la suppression de la mitigation ou à la prise en
charge explicite de ce backport par le scanner.

Le dernier `npm audit` rapporte deux vulnérabilités modérées, `jayson` et
`stream-json`, toutes deux rattachées à ces mêmes advisories du paquet
`stream-json` ; il ne rapporte aucune vulnérabilité haute ou critique. Le signal
`jayson` est transitif via sa dépendance déclarée à `stream-json`, pas une
correction distincte à appliquer à `jayson@4.3.0`. Le signal `stream-json`
correspond au nom/version de contrat local : le backport conserve uniquement
les deux chemins CommonJS nécessaires, corrige l'écriture `__proto__`, et
exclut les filtres concernés et les modules JSONC. Le test de compatibilité et
de sécurité dédié est la justification de maintien de cette mitigation ; ces
deux lignes d'audit restent visibles et ne sont pas déclarées fermées par ce
constat local.

## Conditions de retrait — `node-forge`

La release upstream `node-forge@1.6.0` publiée sur npm englobe les correctifs de
`1.4.4`, `1.4.6` et `1.5.0`, ainsi que les correctifs ultérieurs de `1.6.0`.
Elle reste compatible avec `@expo/cli@57.0.35` et
`@expo/code-signing-certificates@0.0.6`. Les overrides cloisonnés de
`package.json` pointent désormais vers `node-forge@1.6.0` sans override global,
vérifiés par
`apps/mobile/security/node-forge-security.test.mjs` (vecteur RSA forgé et smoke
test Expo), `npm run security:dependencies` et `npm run check:lockfile-policy`.
Le dossier historique `apps/mobile/vendor/node-forge` reste conservé pour la
traçabilité de l'audit de provenance et des allowlists existantes, sans être
résolu dans le lockfile.

## Conditions de retrait — `image-size`

Le vendor et les overrides `image-size` ne pourront être retirés que lorsqu'une
release upstream `image-size` contenant les deux correctifs sera publiée et
validée. La version contenant les deux correctifs devra être compatible avec le
graphe Expo/React Native/Metro de l'application mobile. À ce moment seulement,
le dépôt devra revenir à cette release officielle, régénérer le lockfile et
supprimer le backport local après validation ciblée.

## Conditions de retrait — `stream-json`

Le package local et son override scoped ne pourront être retirés que si
`jayson` cesse d'exiger les deux chemins CommonJS historiques, ou si une
release upstream compatible les préserve tout en corrigeant l'advisory et en
garantissant le même streaming incrémental. Le retrait exige alors une preuve
de l'arbre exact, la régénération du lockfile et le succès du test de
compatibilité, de `npm audit` et de `npm run check:lockfile-policy`. Si cette
preuve n'est pas disponible, la mitigation `stream-json` reste en place.

L'état de cette mitigation dans le dépôt ne préjuge pas de l'état affiché par
Dependabot côté GitHub. Une alerte peut rester visible jusqu'à l'actualisation
du graphe ou du scanner GitHub, même si le runtime versionné utilise déjà le
backport local.

## Surfaces non concernées

- `apps/web` n'est pas concerné : `image-size` n'est ni dans son graphe npm,
  ni importé par son code source.
- Le runtime mobile n'expose pas directement `image-size` et n'utilise pas
  d'upload photo natif dans la V1 courante. `expo-image-picker` et la capacité
  d'upload photo mobile ne font pas partie du graphe runtime publié.

## Alertes Dependabot #246, #247 et #248

Le graphe courant traite les deux correctifs upstream publiés sans modifier
les seuils de l'audit :

- `GHSA-j586-36cw-2gc2` / `CVE-2026-114613` (`msgpack`) concernait le lock
  UV isolé de l'ancien skill `brag`, supprimé du catalogue sans consommateur
  CleanMyMap. Ce chemin n'est plus présent dans le dépôt.
- `GHSA-6pq8-jhm2-2vcw` / `CVE-2026-110816` (`qs`) est traité par l'override
  npm racine `qs: 6.16.1`. La résolution du lockfile doit rester exactement
  `6.16.1` pour ce chemin contrôlé.

`GHSA-GCQX-W48M-W2H4` / `CVE-2026-93753` (`deepmerge`) est traité par le
  backport local exact `apps/mobile/vendor/deepmerge` `4.3.2`, consommé via
  l'override npm racine. Le correctif rejette explicitement `__proto__`,
  `constructor` et `prototype`, y compris avec une cible sans prototype ; la
  compatibilité de fusion de configuration Expo est couverte par
  `apps/mobile/security/deepmerge-security.test.mjs`. La publication upstream
  reste inchangée et l'override ne modifie pas le SDK Expo.
