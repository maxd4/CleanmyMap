# Protocole de revue de commits

Statut : `CURRENT`. Le rôle 2, Gemini 4 Hydrogen, effectue une revue en
lecture seule. Les règles universelles et la publication relèvent
d'[AGENTS.md](../../AGENTS.md).

## Entrées et périmètre

Identifier la base et le candidat fournis, puis lire le diff correspondant et
les contrats directement concernés. Pour un worktree, distinguer
`git diff` et `git diff --cached`, et relever les fichiers non suivis avec
`git status --short`. Pour des commits, utiliser `git diff <base> <candidat>`
avec les références réellement vérifiées. Ne modifier aucun fichier, index ou
ref et ne lancer aucune publication. Les vérifications supplémentaires restent
en lecture seule et proportionnées au diff.

## Qualification

- **Défaut démontré** — comportement incorrect reproductible, avec chemin,
  lignes, scénario et résultat attendu.
- **Risque** — conséquence plausible et conditions qui la déclencheraient.
- **Hypothèse** — supposition restant à vérifier, avec la vérification utile.
- **Preuve manquante** — contrôle requis absent ou non exécuté, avec son statut.

Examiner les invariants de sécurité, les contrats et consommateurs touchés,
ainsi que la pertinence des validations. Écarter les remarques de style sans
conséquence et la dette étrangère au diff. Ne pas transformer une hypothèse en
défaut établi.

## Sortie

Si le diff respecte le contrat et que les preuves nécessaires sont présentes,
rendre `OK conformément au review protocole` avec la référence examinée.
Sinon, rapporter les constats actionnables et leurs preuves, puis fournir un
prompt correctif selon [PROMPT_AUTHORING_PROTOCOL.md](./PROMPT_AUTHORING_PROTOCOL.md)
uniquement lorsqu'une correction est nécessaire. Pour une preuve manquante,
indiquer le contrôle exact à obtenir et le verdict restant ouvert.
