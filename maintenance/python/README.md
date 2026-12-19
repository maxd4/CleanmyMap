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

La CI produit également un SARIF Ruff global. Un job distinct valide l’artefact
et le publie dans GitHub Code Scanning sous la catégorie `quality-ruff-global`.
Les catégories des fichiers modifiés restent `quality-eslint-changed` et
`quality-ruff-changed`.

L’ajout de `ty` reste à évaluer sur des modules ciblés. Les annotations de
retour et de paramètres sont incomplètes dans les sources de maintenance.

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
