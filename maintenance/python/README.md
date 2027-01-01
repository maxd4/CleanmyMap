# Maintenance Python

Ce sous-arbre regroupe les scripts historiques et outils de maintenance Python
hors runtime web et mobile. Il conserve la séparation entre code source,
scripts opérationnels et tests.

## Structure

```text
maintenance/python/
├── src/       modules de maintenance réutilisables par ces outils
├── scripts/   points d'entrée ponctuels
└── tests/     tests Python associés
```

Les fichiers de dépendances (`requirements.txt`, `requirements-dev.txt`,
`requirements-lock.txt`) et `pytest.ini` définissent l'environnement de ce
sous-arbre. Le fichier de contraintes est une résolution testée, pas une
nouvelle application ou un second gestionnaire de paquets.

## État de compatibilité Python

| Statut | Version | Preuve |
|---|---|---|
| `SUPPORTED` | Python 3.14.x | Installation et suite Python vérifiées sur Python 3.14.3 |
| `COMPATIBILITY_TESTED` | Python 3.14.3 | `pip check`, imports, compilation et `45 passed` |
| `NOT_TESTED` | Python 3.15 | Aucun interpréteur 3.15 disponible dans l'environnement de validation |
| `BLOCKED_ENVIRONMENT` | Python 3.15 | À revalider dès qu'un interpréteur et les wheels nécessaires sont disponibles |

Python 3.10 n'est plus supporté par le cycle courant. Python 3.15 n'est pas
déclaré supporté tant que son installation et les tests nécessaires n'ont pas
réussi.

## Installation reproductible

Les outils JavaScript sélectionnent d'abord `maintenance/python/.venv`, puis
sonde les lanceurs Python disponibles avec des arguments séparés et sans shell.
Le runner de maintenance exige Python 3.14 ou plus, conformément à la CI.
L'analyse AST de `identical-tests` requiert Python 3.9 ou plus pour
`ast.unparse` et peut donc fonctionner avec un interpréteur compatible même si
`python3` est absent ou cassé. `session:bootstrap` indique si l'interpréteur de
maintenance est disponible sans afficher son chemin local. Pour diagnostiquer
un échec, vérifier la version et l'environnement virtuel avant de relancer le
contrôle concerné.

Depuis `maintenance/python/` :

```powershell
py -3.14 -m venv .venv
.venv/Scripts/python -m pip install --upgrade pip
.venv/Scripts/python -m pip install -r requirements-dev.txt -c requirements-lock.txt
```

`requirements-lock.txt` est régénéré après une mise à jour volontaire des
versions testées, dans un environnement Python 3.14 propre :

```powershell
.venv/Scripts/python -m pip install --upgrade pip
.venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pip freeze --all | Select-String -NotMatch '^pip==' | Set-Content requirements-lock.txt
```

La résolution doit ensuite être vérifiée par `pip check`, les imports, la
compilation et la suite pytest. Le lockfile contient des versions de paquets,
pas des chemins locaux ni des secrets.

## Vérification des dépendances

La CI exécute `python -m pip check` après l’installation des dépendances de
maintenance. Ce contrôle vérifie la cohérence des métadonnées des paquets
installés. Il ne consulte pas de base de vulnérabilités.

`uv pip check --python .venv/Scripts/python.exe` fournit un contrôle de
cohérence comparable dans un environnement existant. Les diagnostics peuvent
différer de ceux de pip. `uv pip compile` résout des exigences et écrit un
résultat sur demande avec `-o`. Il ne remplace pas le verrou testé
`requirements-lock.txt`. Ce verrou contient des versions sans hashes. Les
exigences de développement incluent aussi `fpdf==1.7.2`, dont l’installation
source utilise le contrat séparé `requirements-sonarqube-source.txt`. La CI
conserve cette exception et les hashes de Ruff.

Un audit des vulnérabilités connues nécessite un service d’avis et un outil
distinct. Pour examiner les versions du verrou avec `pip-audit` installé dans
un environnement d’outillage séparé, depuis `maintenance/python/` utiliser
`python -m pip_audit -r requirements-lock.txt --no-deps --disable-pip --strict`.
Cette commande examine les versions épinglées sans vérifier les hashes des
distributions. Elle nécessite un accès réseau aux avis. La CI exécute ce contrôle
en mode bloquant sur les changements Python concernés et en mode `FULL`, avec
`pip-audit==2.10.1` dans un environnement d’outillage séparé. Son contrat
`requirements-pip-audit.txt` épingle les dépendances transitives et leurs hashes
pour Python 3.14 sous Linux x86_64. La CI impose `--only-binary=:all:` et
`--require-hashes` lors de l’installation de cet outillage. Un échec signale
les vulnérabilités ou un problème d’accès aux avis dans les logs du job.
`uv audit` cible les dépendances d’un
projet uv et ne s’applique pas directement à ce verrou de contraintes.

Au 1 janvier 2027, Dependabot #285 reste ouvert sur `pillow==13.0.0`
(CVE-2026-137940) et l'avis ne publie aucune version corrigée. La source
Python suivie ne contient pas d'appel à `PIL.ImageMath`; Pillow est dans le
verrou notamment via `qrcode[pil]`. Le seul prototype de conversion de document
est local, borné à 5 MiB, non intégré au pipeline de production et utilise un
import paresseux de MarkItDown; ce paquet n'est pas installé dans
l'environnement Python courant, et aucune fonction ImageMath n'est appelée
dans le code suivi. L'opération de division/modulo ImageMath décrite par l'avis
n'est donc pas atteinte par les chemins actuellement disponibles. Garder
l'alerte ouverte : l'analyse d'atteignabilité ne corrige pas Pillow. Reprendre
à la publication d'une version corrigée, ou si un consommateur ajoute un appel
ImageMath ou active une conversion image de production; alors relancer l'audit
du lock exact et les tests de l'import concerné.

La CI produit également un SARIF Ruff global. Un job distinct valide l’artefact
et le publie dans GitHub Code Scanning sous la catégorie `quality-ruff-global`.
Les catégories des fichiers modifiés restent `quality-eslint-changed` et
`quality-ruff-changed`.

### Décisions Ruff et ty

Avec Ruff 0.17.8, les 60 diagnostics différés ont été examinés avec la
configuration du dépôt. Les décisions suivantes couvrent les familles de
diagnostics sur `maintenance/python/`.

| Règle | Décision | Motif |
|---|---|---|
| UP034 (30) | CORRIGER_MAINTENANT | Retrait des parenthèses redondantes, sans changement des expressions. |
| RUF046 (5) | CORRIGER_MAINTENANT | Les valeurs sont déjà des entiers Python issus de `len` ou de `round` sans précision. |
| RUF059 (4) | CORRIGER_MAINTENANT | Les résultats graphiques inutilisés restent calculés, leurs noms indiquent qu’ils sont ignorés. |
| RUF001 et RUF002 (6) | CONSERVER_JUSTIFIÉ | L’apostrophe typographique française fait partie du texte et des fixtures d’encodage. Seul ce caractère est autorisé par la configuration. |
| PT011 (2) | CORRIGER_MAINTENANT | Les tests de génération PDF vérifient le chemin de sortie manquant dans le message d’erreur. |
| DTZ005 (12) et DTZ001 (1) | CONSERVER_JUSTIFIÉ | Les horodatages locaux naïfs sont utilisés par les imports et SQLite, les comparaisons de dates et le calendrier des PDF. Le test de cooldown exerce ce même contrat naïf. |

Les appels locaux de `scripts/import_sheet.py` produisent les dates et
`created_at` de l’import. `src/maintenance/cleanup_audit.py` compare le
cooldown aux dates ISO existantes. `src/predictive_ai.py` utilise le jour
local pour le facteur de fin de semaine. `src/report_generator.py` utilise
la date locale du rapport et compare des séries naïves. Enfin,
`src/repositories/submissions_repo.py` écrit la date de soumission dans SQLite.
Une conversion UTC modifierait les dates près de minuit ou rendrait certaines
comparaisons naïves/qualifiées incompatibles. Les règles DTZ restent différées
jusqu’à une migration explicite de ces contrats.

`ty` a été exécuté sur `src/` et `scripts/` avec l’environnement Python
du projet. Sept diagnostics ont été corrigés, notamment les valeurs optionnelles,
les attributs dynamiques et la requête du classement de la newsletter.
Deux imports de `src/main.py` restent à traiter. Les modules
`data_processor` et `map_generator` sont absents du dépôt et aucun contrat
de traitement ou de sortie de carte n’y est défini. Leur restauration nécessite
les sources ou une spécification du pipeline. `ty` reste informatif et
aucun gate global n’est activé.

Lors de l’évaluation sous Python 3.14 sur Windows, la résolution binaire
complète a rencontré l’absence de wheel pour `fpdf==1.7.2`. Le hash Ruff
versionné cible la wheel Linux x86_64 et refuse la wheel Windows. Un audit
ponctuel du verrou avec `pip-audit` a examiné 70 versions sans avis connu au
moment de la consultation. Un essai de `ty` sur `src/` et `scripts/` a
produit 9 diagnostics. Une revue des diagnostics et des annotations est utile
avant d’envisager un gate.

La lane de couverture SonarQube conserve l'installation source explicite de
`fpdf==1.7.2`, car le contrat `fpdf` 1.x de `report_generator.py` ne dispose
pas d'une wheel compatible dans cette lane. Elle n'utilise pas le lockfile
général pour cette exception :
`requirements-sonarqube-source.txt` impose la version exacte et le hash SHA-256
de la distribution source, avec `--no-deps` dans l'environnement CI isolé.
Les autres dépendances de cette lane restent installées avec
`--only-binary=:all:` et les contraintes testées.

## Frontières et règles

- Ne pas importer la logique de maintenance dans `apps/web` ou `apps/mobile`.
- Ne pas traiter un script historique comme une opération runtime supportée
  sans preuve actuelle.
- Toute opération de base de données, d'import ou de nettoyage doit être
  explicite, bornée et réversible lorsque c'est possible.
- Préserver la provenance des données et des artefacts produits.
- Éviter les nouveaux fichiers à la racine ; placer chaque module dans `src/`,
  `scripts/` ou `tests/` selon sa responsabilité.

Les artefacts temporaires et caches doivent rester dans les emplacements
prévus par l'outil ou dans un dossier technique dédié. Les candidates locales
de validation sous `artifacts/` ne sont pas des preuves versionnées ; les
preuves durables relèvent de `documentation/`.

Pour un changement Python, lancer les tests ciblés depuis ce dossier avec son
environnement Python et son fichier `pytest.ini`.
