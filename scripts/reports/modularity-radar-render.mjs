import { FILE_KIND_POLICY, getDistanceToReview, isAboveHard, isAboveReview, isExcludedGeneratedRow } from "../checks/top-heavy-policy.mjs";
import { EMPTY_HUMAN_DECISIONS, DEFAULT_TOP } from "./modularity-radar-config.mjs";
import { parseHumanDecisions } from "./modularity-radar-decisions.mjs";

function formatPolicy() {
  return Object.entries(FILE_KIND_POLICY).map(([kind, policy]) => {
    if (policy.review === null) return `| ${kind} | informatif | informatif | informatif | provenance générée + régénérabilité obligatoires |`;
    const preventive = policy.preventive === null
      ? "qualitatif, selon la cohésion"
      : `>=${policy.preventive.lines} lignes (informatif)`;
    return `| ${kind} | >${policy.review.lines} lignes ou >${policy.review.bytes / 1024} KiB | >${policy.hard.lines} lignes ou >${policy.hard.bytes / 1024} KiB | ${preventive} | ${policy.radarSection === "tests" ? "lisibilité/cohésion des scénarios" : "architecture"} |`;
  }).join("\n");
}

function signalText(value) {
  return value.detail ? `${value.state} — ${value.detail}` : value.state;
}

export function compactSignalText(signals) {
  const present = [
    ["complexity", signals.complexity],
    ["cycle", signals.cycle],
    ["dead-code", signals.deadCode],
    ["duplication", signals.duplication],
    ["testability", signals.testability],
  ].filter(([, value]) => value.state === "PRESENT")
    .map(([name, value]) => `${name}: ${value.detail}`)
    .join("<br>");
  if (present) return present;
  const complementary = [signals.complexity, signals.cycle, signals.deadCode, signals.duplication, signals.testability];
  return complementary.some((value) => value.state === "NOT_MEASURED")
    ? "signaux complémentaires non mesurés"
    : "aucun signal actuel mesuré";
}

function renderMarkdownTable(rows, limit, headers, emptyMessage, renderRow) {
  const selected = rows.slice(0, limit);
  if (selected.length === 0) return emptyMessage;
  return [headers[0], headers[1], ...selected.map(renderRow)].join("\n");
}

function formatKilobytes(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function formatReviewDistance(row) {
  const distance = getDistanceToReview(row);
  if (!distance) return "NOT_APPLICABLE";
  return `${distance.lines} lignes / ${formatKilobytes(distance.bytes)}`;
}

function renderPreventiveSignals(signals) {
  const entries = {
    complexity: signals.complexity,
    cycle: signals.cycle,
    "dead-code": signals.deadCode,
    duplication: signals.duplication,
    testability: signals.testability,
  };
  const present = Object.entries(entries).filter(([, value]) => value.state === "PRESENT")
    .map(([name, value]) => `${name}: ${value.detail}`)
    .join("<br>");
  if (present) return present;
  return Object.values(entries).some((value) => value.state === "NOT_MEASURED")
    ? "signaux complémentaires non mesurés"
    : "aucun signal présent dans les mesures";
}

function renderRadarTable(rows, limit, humanByFile, { preventive = false } = {}) {
  const headers = preventive
    ? [
      "| PATH | KIND | LINES | KiB | DISTANCE_REVIEW | SIGNAUX_MESURÉS | DÉCISION_EXISTANTE |",
      "| --- | --- | ---: | ---: | --- | --- | --- |",
    ]
    : [
      "| PATH | REF | LINES | BYTES | KIND | SIZE_SIGNAL | CORRELATIONS | DECISION |",
      "| --- | --- | ---: | ---: | --- | --- | --- | --- |",
    ];
  return renderMarkdownTable(
    rows,
    limit,
    headers,
    preventive ? "_Aucun fichier dans la zone préventive mesurée._" : "_Aucun fichier dans cette section._",
    (row) => {
      const decision = humanByFile.get(row.file)?.ARCHITECTURE_DECISION ?? (preventive ? "NONE_RECORDED" : "REVIEW_REQUIRED");
      if (!preventive) return `| \`${row.file}\` | \`${row.ref}\` | ${row.lines} | ${row.bytes} | ${row.kind} | ${signalText(row.signals.size)} | ${compactSignalText(row.signals)} | ${decision} |`;
      return `| \`${row.file}\` | ${row.kind} | ${row.lines} | ${formatKilobytes(row.bytes)} | ${formatReviewDistance(row)} | ${renderPreventiveSignals(row.signals)} | ${decision} |`;
    },
  );
}

function renderPriorities(entries, radarByFile) {
  if (entries.length === 0) return "_Aucune décision humaine enregistrée._";
  return [
    "| PATH | DECISION | SIZE_SIGNAL | PRIORITY | SIGNALS | BLOCKER / NEXT_TRIGGER |",
    "| --- | --- | --- | --- | --- | --- |",
    ...entries.map((entry) => {
      const row = radarByFile.get(entry.file);
      const trigger = [entry.DEPENDENCY_OR_BLOCKER, entry.NEXT_TRIGGER].filter(Boolean).join(" ; ") || "—";
      return `| \`${entry.file}\` | ${entry.ARCHITECTURE_DECISION} | ${row ? signalText(row.signals.size) : "NOT_MEASURED"} | ${entry.PRIORITY} | ${row ? compactSignalText(row.signals) : "signaux complémentaires non mesurés"} | ${trigger} |`;
    }),
  ].join("\n");
}

function countStructuralSignals(row) {
  return [row.signals.size, row.signals.complexity, row.signals.cycle, row.signals.deadCode, row.signals.duplication, row.signals.testability]
    .filter((item) => item.state === "PRESENT").length;
}

export function buildRadarMarkdown({ report, refInfo, humanBlock, humanDecisions, top = DEFAULT_TOP, generatedAt = new Date().toISOString() }) {
  const humanEntries = humanDecisions ?? parseHumanDecisions(humanBlock ?? EMPTY_HUMAN_DECISIONS);
  const humanByFile = new Map(humanEntries.map((entry) => [entry.file, entry]));
  const radarByFile = new Map(report.radarRows.map((row) => [row.file, row]));
  const rows = report.rows;
  const preventive = (report.preventive ?? []).map((row) => report.radarRows.find((candidate) => candidate.file === row.file));
  const architectural = report.architectural.map((row) => report.radarRows.find((candidate) => candidate.file === row.file));
  const tests = report.tests.map((row) => report.radarRows.find((candidate) => candidate.file === row.file));
  const generated = report.generated.map((row) => report.radarRows.find((candidate) => candidate.file === row.file));
  const hard = rows.filter(isAboveHard).filter((row) => !isExcludedGeneratedRow(row)).length;
  const multiSignals = report.radarRows.filter((row) => isAboveReview(row) && countStructuralSignals(row) >= 2).length;
  const decisionCount = (decision) => humanEntries.filter((entry) => entry.ARCHITECTURE_DECISION === decision).length;
  const sections = [
    renderSnapshotHeader(refInfo, generatedAt),
    renderExecutiveSummary({ rows, preventive, architectural, tests, generated, hard, multiSignals, decisionCount }),
    renderPolicySection(),
    `## D. Priorités architecturales\n\n${renderPriorities(humanEntries, radarByFile)}\n\n## E. Registre des décisions humaines\n\nLes décisions architecturales, leurs rationales, contrats, consommateurs,\nfrontières d'extraction et déclencheurs sont conservés dans le registre\ncanonique [\`modularity-decisions.md\`](./modularity-decisions.md). Le radar\nutilise ce registre pour ses priorités et classifications, sans recopier les\nfiches détaillées.`,
    renderMeasuredRadarSections({ preventive, architectural, tests, generated, humanByFile, top }),
    renderAuditGridSection(),
    renderSignalNotesSection(),
    renderScopeSection(),
  ];
  return `${sections.join("\n\n")}\n<!-- RADAR:GENERATED:END -->\n`;
}

function renderSnapshotHeader(refInfo, generatedAt) {
  return `# Radar de modularisation et dette structurelle

> **Statut documentaire : \`GENERATED / SNAPSHOT\`** — sortie reproductible générée par \`scripts/reports/generate-modularity-radar.mjs\`.

<!-- RADAR:GENERATED:BEGIN -->
## A. En-tête snapshot

\`RADAR_REF=${refInfo.resolved}\`<br>
\`RADAR_GENERATED_AT=${generatedAt}\`<br>
\`RADAR_STATUS=${refInfo.status}\`

Commandes réellement utilisées :

\`node scripts/reports/generate-modularity-radar.mjs --ref=${refInfo.requested}\`

Le snapshot lit l'arbre Git exact de ${refInfo.resolved}. Le statut
CURRENT_AT_GENERATION décrit l'instant de génération ; un document commité
peut donc rester un snapshot reproductible de cette ref sans prétendre suivre
automatiquement un HEAD ultérieur.
`;
}

function renderExecutiveSummary({ rows, preventive, architectural, tests, generated, hard, multiSignals, decisionCount }) {
  return `## B. Résumé exécutif

| Mesure factuelle | Valeur |
| --- | ---: |
| Fichiers mesurés | ${rows.length} |
| Surveillance préventive informative (runtime/tests) | ${preventive.length} |
| REVIEW architectural (runtime + data/config) | ${architectural.length} |
| HARD contrôlé | ${hard} |
| Tests volumineux | ${tests.length} |
| Generated informatifs | ${generated.length} |
| PROACTIVE_SPLIT établi | ${decisionCount("PROACTIVE_SPLIT")} |
| DEFERRED_SPLIT établi | ${decisionCount("DEFERRED_SPLIT")} |
| COHESIVE_SINGLE_FILE établi | ${decisionCount("COHESIVE_SINGLE_FILE")} |
| ALREADY_MODULARIZED établi | ${decisionCount("ALREADY_MODULARIZED")} |
| Candidats avec plusieurs signaux structurels attribués | ${multiSignals} |

La taille déclenche une revue, jamais un split mécanique. Les décisions
humaines et les corrélations sont séparées du ratchet quality:top-heavy.`;
}

function renderPolicySection() {
  return `## C. Politique

La politique par KIND est canonique dans
top-heavy-policy.mjs (../../scripts/checks/top-heavy-policy.mjs) et est
consommée par le même moteur que quality:top-heavy. Le générateur ne
redéfinit aucun seuil.

| KIND | REVIEW | HARD | PRÉVENTIVE | Lecture radar |
| --- | --- | --- | --- | --- |
${formatPolicy()}

Un fichier generated n'est exclu que si sa provenance et sa régénérabilité
sont démontrées. Un test volumineux reste un signal de lisibilité et de
cohésion de scénarios, jamais un monolithe runtime par défaut. La colonne
préventive est strictement informative : elle ne crée ni REVIEW/HARD, ni
baseline, ni décision de split ; data/config reste lu selon la cohésion réelle
du catalogue, sans seuil numérique automatique.`;
}

function renderMeasuredRadarSections({ preventive, architectural, tests, generated, humanByFile, top }) {
  return `## F. Radar brut à auditer

Les tableaux suivants sont mesurés automatiquement. Une ligne sans décision
humaine reste REVIEW_REQUIRED, qui est un état d'audit et non une consigne
de découpage.

### Surveillance préventive — top ${top}

Les lignes suivantes sont dans une zone de lecture située avant REVIEW pour
runtime et tests. La distance est calculée séparément pour les lignes et les
octets ; aucun agrégat numérique global n'est produit. Les signaux affichés sont uniquement
ceux effectivement attribués par les rapports quality disponibles à la ref.

${renderRadarTable(preventive, top, humanByFile, { preventive: true })}

### Radar architectural — top ${top}

${renderRadarTable(architectural, top, humanByFile)}

### Tests volumineux — top ${top}

${renderRadarTable(tests, top, humanByFile)}

### Generated — résumé informatif

${renderRadarTable(generated, top, humanByFile)}`;
}

function renderAuditGridSection() {
  return `## G. Grille d'audit

Chaque candidat audité doit conserver les champs suivants, avec des valeurs
factuelles et traçables :

\`PATH\`, \`REF\`, \`LINES\`, \`BYTES\`, \`KIND\`, \`RESPONSIBILITIES\`,
\`PUBLIC_CONTRACTS\`, \`SIDE_EFFECTS\`, \`MAIN_CONSUMERS\`,
\`TEST_BOUNDARY\`, \`COUPLING\`, \`NATURAL_EXTRACTION_BOUNDARY\`,
\`SIZE_SIGNAL\`, \`COMPLEXITY_SIGNAL\`, \`CYCLE_SIGNAL\`,
\`DEAD_CODE_SIGNAL\`, \`DUPLICATION_SIGNAL\`, \`TESTABILITY_SIGNAL\`,
\`ARCHITECTURE_DECISION\`, \`RATIONALE\`, \`PRIORITY\`,
\`DEPENDENCY_OR_BLOCKER\`, \`NEXT_TRIGGER\`.

Les signaux acceptent uniquement NONE, PRESENT, NOT_APPLICABLE ou
NOT_MEASURED, avec un détail court. NONE signifie que l'outil concerné a
réellement été exécuté sans finding ; NOT_MEASURED signifie qu'aucune mesure
actuelle attribuable à cette ref n'est disponible. Les priorités sont NOW,
AFTER_ACTIVE_CHANGES, LATER ou NONE ; elles ne sont jamais déduites
automatiquement de la taille.`;
}

function renderSignalNotesSection() {
  return `## H. Signaux complémentaires

- SIZE_SIGNAL vient de quality:top-heavy, de classifyFileKind() et
  de la baseline heavy-files ; ce contrôle reste la source de vérité de la
  taille et de ses plafonds.
- La surveillance préventive utilise uniquement les seuils indicatifs
  \`>=300\` lignes pour runtime et \`>=600\` lignes pour test, uniquement sous
  REVIEW. Elle est informative, ne modifie pas \`quality:top-heavy --enforce\`
  et ne crée jamais \`PROACTIVE_SPLIT\`. Data/config n'a pas de seuil numérique
  préventif automatique : la cohésion du catalogue doit être examinée par un
  humain.
- En génération standalone, COMPLEXITY_SIGNAL, DEAD_CODE_SIGNAL,
  DUPLICATION_SIGNAL et CYCLE_SIGNAL proviennent uniquement des cinq rapports
  quality-audits dont les manifests prouvent le même RADAR_REF, une baseline
  stable et un worktree propre. Une preuve absente, invalide ou d'une autre ref
  produit NOT_MEASURED ; aucune baseline historique n'est projetée.
- COMPLEXITY_SIGNAL utilise les mesures de fonctions actuelles et le target de
  la policy complexity, y compris lorsque le ratchet legacy autorise encore la
  valeur. Les findings KEEP_JUSTIFIED, KEEP_INTENTIONAL et NO_ACTION_NOISE
  restent visibles dans les rapports bruts mais ne sont pas des signaux
  structurels actionnables.
- L'orchestration audit:quality all construit cette corrélation après les
  cinq gates à partir de leurs résultats en mémoire, sans relancer d'outil.
- Un candidat cumule plusieurs signaux seulement lorsque plusieurs états
  PRESENT sont réellement attribués ; ce compteur n'est pas un score et ne
  remplace aucune gate.`;
}

function renderScopeSection() {
  return `## I. Portée / reproductibilité

La mesure porte sur les fichiers .ts et .tsx suivis sous
apps/web/src et apps/mobile, lus depuis la ref exacte affichée en tête. Elle
réutilise les mêmes roots, classifications KIND et seuils que quality:top-heavy.
Pour régénérer un snapshot courant, utiliser --ref=HEAD ; une ref ancienne est signalée
HISTORICAL_SNAPSHOT et ne peut pas être présentée comme courante.

Les décisions humaines sont lues depuis le registre canonique lié dans la
section E. REF, LINES, BYTES, KIND, SIZE_SIGNAL et les signaux automatiques
sont toujours régénérés depuis RADAR_REF ; ils ne sont jamais copiés depuis
le registre. Les snapshots historiques antérieurs à cette séparation peuvent
encore lire leur bloc humain intégré. refactor-priorities-plan.md renvoie vers
ce document sans recopier sa liste.`;
}
