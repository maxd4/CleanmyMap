import {
  COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  COVERAGE_RISK_FAMILIES,
  COVERAGE_RISK_POLICY_FINGERPRINT,
  COVERAGE_SCOPE_FINGERPRINT,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
  classifyCoverageFile,
} from "../checks/coverage-policy.mjs";

const METRICS = ["statements", "branches", "functions", "lines"];

export function metricDeficit(metric, threshold) {
  if (threshold === null || threshold === undefined || metric?.total === null || metric?.total === undefined || metric.total <= 0) {
    return { target: null, deltaPp: null, additional: null };
  }
  const exact = metric.covered / metric.total * 100;
  return {
    target: threshold,
    deltaPp: Number(Math.max(0, threshold - exact).toFixed(6)),
    additional: Math.max(0, Math.ceil(threshold * metric.total / 100) - metric.covered),
  };
}

export function addDeficits(file, target) {
  return Object.fromEntries(METRICS.map((metric) => [metric, metricDeficit(file.metrics?.[metric], target?.[metric] ?? null)]));
}

export function aggregateFiles(files) {
  return Object.fromEntries(METRICS.map((metric) => {
    const rows = files.filter((file) => file.metrics?.[metric]?.total !== null);
    const total = rows.reduce((sum, file) => sum + file.metrics[metric].total, 0);
    const covered = rows.reduce((sum, file) => sum + file.metrics[metric].covered, 0);
    return [metric, {
      covered,
      total,
      uncovered: total - covered,
      pct: total === 0 ? null : Number((covered / total * 100).toFixed(2)),
    }];
  }));
}

function moduleFor(scope, filePath) {
  const parts = filePath.split("/");
  if (scope === "web") {
    if (parts[0] === "apps" && parts[1] === "web" && parts[2] === "src") return parts.slice(0, 5).join("/");
    return parts.slice(0, 3).join("/");
  }
  if (scope === "mobile") return parts.slice(0, 3).join("/");
  if (scope === "python") return parts.slice(0, 3).join("/");
  return parts.slice(0, 2).join("/");
}

export function fileRow(file, scope) {
  const classification = scope === "web" ? classifyCoverageFile(file.path) : {
    domain: null,
    attribution: "scope-without-risk-families",
    pattern: null,
  };
  const target = scope === "web" ? COVERAGE_RISK_FAMILIES[classification.domain]?.target ?? null : null;
  const deficits = addDeficits(file, target);
  return {
    scope,
    family: classification.domain,
    classification,
    path: file.path,
    module: moduleFor(scope, file.path),
    source: file.provenance?.source ?? null,
    metrics: file.metrics,
    deficits,
    uncoveredBranchLines: file.uncoveredBranchLines ?? [],
    uncoveredBranches: file.uncoveredBranches ?? 0,
    priority: file.priority,
    proofState: file.provenance?.state ?? "UNKNOWN",
  };
}

export function topDelta(files) {
  return files
    .filter((file) => Object.values(file.deficits).some((entry) => entry.deltaPp !== null && entry.deltaPp > 0))
    .map((file) => ({
      ...file,
      maxDeltaPp: Math.max(...Object.values(file.deficits).map((entry) => entry.deltaPp ?? 0)),
      maxAdditional: Math.max(...Object.values(file.deficits).map((entry) => entry.additional ?? 0)),
    }))
    .sort((left, right) => (right.classification.domain === "security" ? 1 : 0) - (left.classification.domain === "security" ? 1 : 0)
      || right.maxDeltaPp - left.maxDeltaPp
      || right.maxAdditional - left.maxAdditional
      || left.path.localeCompare(right.path))
    .slice(0, 50);
}

export function topAbsoluteDeficit(files) {
  return files
    .filter((file) => (file.deficits.lines.additional ?? 0) > 0 || (file.deficits.branches.additional ?? 0) > 0)
    .sort((left, right) => (right.deficits.lines.additional ?? 0) - (left.deficits.lines.additional ?? 0)
      || (right.deficits.branches.additional ?? 0) - (left.deficits.branches.additional ?? 0)
      || left.path.localeCompare(right.path))
    .slice(0, 50);
}

export function aggregateGroups(files, key) {
  const groups = new Map();
  for (const file of files) {
    const name = file[key] ?? "UNCLASSIFIED";
    groups.set(name, [...(groups.get(name) ?? []), file]);
  }
  return Object.fromEntries([...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, group]) => [name, {
      files: group.length,
      metrics: aggregateFiles(group),
      topFiles: topAbsoluteDeficit(group).slice(0, 10).map((file) => file.path),
    }]));
}

export function buildCoverageFamilyAggregates(files) {
  return Object.fromEntries(Object.keys(COVERAGE_RISK_FAMILIES).map((domain) => {
    const group = files.filter((file) => file.family === domain);
    const metrics = aggregateFiles(group);
    return [domain, { files: group.length, metrics, deficits: addDeficits({ metrics }, COVERAGE_RISK_FAMILIES[domain]?.target ?? null) }];
  }));
}

export function markdown(reference) {
  const scopeByName = new Map(reference.scopes.map((scope) => [scope.scope, scope]));
  const lines = appendOverview(reference, scopeByName);
  const webFiles = appendFamilySummary(lines, scopeByName);
  appendRankings(lines, reference, webFiles);
  appendProvenanceAndLimits(lines, reference, scopeByName);
  return `${lines.join("\n")}\n`;
}

function appendOverview(reference, scopeByName) {
  const web = scopeByName.get("web");
  const mobile = scopeByName.get("mobile");
  const node = scopeByName.get("node");
  const python = scopeByName.get("python");
  const provenanceSummary = [web, node, mobile, python]
    .filter(Boolean)
    .map((scope) => `${scope.scope}=${scope.proofState}`)
    .join(", ");
  const measurementSummary = [
    `États de provenance vérifiés par le générateur : ${provenanceSummary || "aucun scope"}. Les compteurs décrivent la mesure fournie par le rapport de chaque scope ;`,
    "pour Web, le type et la méthode décrivent la portée de la campagne, séparément de la preuve de publication.",
  ].join(" ");
  const publicationSummary = "La preuve de publication Web peut rester ciblée sur les fichiers instrumentables du candidat, même lorsque le rapport source vient d'une campagne globale. Un scope n'est marqué 'CI_EXACT_SHA' qu'après validation de la preuve, de l'identité du candidat, des empreintes des rapports consommés et des validateurs canoniques.";
  const observationSummary = "Les observations instrumentées locales non attestées restent sous `observed` (`OBSERVED_NOT_ATTESTED`). Les preuves PostgreSQL, RLS, RPC, concurrence, Clerk réel et device natif ne sont pas exécutées par cette photographie.";
  const lines = [
    `# Audit des mesures de couverture — référence ${reference.date}`,
    "",
    "**Nature :** `AUDIT / SNAPSHOT` — photographie descriptive, sans modification de politique.",
    `**SHA mesuré :** \`${reference.auditedSha}\``,
    "**SHA de publication :** le commit Git qui contient cette photographie est vérifié par le compte rendu final ; il est distinct du SHA mesuré lorsque le document est ajouté après la mesure.",
    "",
    "## Résumé exécutif",
    "",
    `${measurementSummary} ${publicationSummary} ${observationSummary}`,
    "",
    "Aucun seuil n'est activé : toutes les familles restent `OBSERVE`. Les domaines sans cible canonique restent `NO_TARGET_DEFINED` ou `RISK_CLASSIFICATION_REQUIRED`.",
    "",
    "## Mesures par scope",
    "",
    "| Scope | Type de mesure | Preuve de publication | Provenance | Statut observation | Origine campagne | Statements | Branches | Functions | Lines |",
    "| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |",
  ];
  for (const scope of reference.scopes) {
    const obs = scope.observed ?? { status: scope.state, metrics: scope.metrics };
    const m = obs.metrics;
    const prov = reference.provenance?.[scope.scope];
    const origin = prov?.campaignOrigin ?? "UNKNOWN";
    const fmt = (value) => !value || value.total === 0 ? "NOT_MEASURED" : `${value.covered}/${value.total} — ${value.pct.toFixed(2)} %`;
    const cells = [
      scope.scope,
      scope.measurement?.kind ?? "UNKNOWN",
      scope.measurement?.publicationProofKind ?? "UNVERIFIED",
      scope.proofState,
      obs.status,
      origin,
      fmt(m.statements),
      fmt(m.branches),
      fmt(m.functions),
      fmt(m.lines),
    ];
    lines.push(`| ${cells.join(" | ")} |`);
  }
  if (Array.isArray(reference.campaigns?.runs) && reference.campaigns.runs.length > 0) {
    lines.push(
      "",
      "## Exécution des campagnes et comparaison",
      "",
      "| Scope | Commande | Résultat observé | Détail |",
      "| --- | --- | --- | --- |",
    );
    for (const run of reference.campaigns.runs) {
      lines.push(`| ${run.scope} | \`${run.command}\` | ${run.status} | ${run.detail} |`);
    }
    if (reference.campaigns.comparisonNote) lines.push("", reference.campaigns.comparisonNote);
    const ciRun = reference.campaigns.ciRun;
    if (ciRun) {
      lines.push(
        "",
        `Le run CI \`${ciRun.runId}\` est ${ciRun.status}; les jobs ${ciRun.skippedJobs.map((job) => `\`${job}\``).join(", ")} ont été ignorés et n'attestent aucune mesure V8.`,
      );
    }
  }
  lines.push(
    "",
    "## Seuils et politique",
    "",
    `- Empreinte politique : \`${COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT}\` ; empreinte risques : \`${COVERAGE_RISK_POLICY_FINGERPRINT}\`.`,
    `- Empreintes de scope : Web \`${COVERAGE_SCOPE_FINGERPRINT}\`, Mobile \`${MOBILE_COVERAGE_SCOPE_FINGERPRINT}\`.`,
    "- Web security : 90/85/90/90 ; business : 85/80/85/85 ; api-persistence : 85/80/85/85 (S/B/F/L).",
    "- Web ui-presentational : `NO_TARGET_DEFINED` ; Web unclassified : `RISK_CLASSIFICATION_REQUIRED` ; Web new-code-non-critical : non mesuré car aucun préfixe n'est qualifié.",
    "- Mobile, Node et Python : `NO_TARGET_DEFINED` dans la politique actuelle.",
    "- Toutes les entrées de `COVERAGE_ENFORCEMENT_POLICY` sont `OBSERVE`; aucune activation `ENFORCE` n'est proposée comme effective.",
    "",
    "## Familles Web",
    "",
    "| Famille | Fichiers | Statements | Branches | Functions | Lines | Écart S/B/F/L (pp) | Unités S/B/F/L | Objectif | Verdict |",
    "| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- |",
  );
  return lines;
}

function appendFamilySummary(lines, scopeByName) {
  const web = scopeByName.get("web");
  const webFiles = web?.observed?.files ?? web?.files ?? [];
  for (const [domain, family] of Object.entries(COVERAGE_RISK_FAMILIES)) {
    const files = webFiles.filter((file) => file.family === domain);
    const m = aggregateFiles(files);
    const fmt = (value) => value.total === 0 ? "NOT_MEASURED" : `${value.covered}/${value.total} — ${value.pct.toFixed(2)} %`;
    const hasTarget = Object.values(family.target).some((value) => value !== null);
    const target = hasTarget
      ? Object.entries(family.target).map(([key, value]) => `${key} ${value}% (min ${family.minimum[key] ?? "—"}%)`).join(", ")
      : "NO_TARGET_DEFINED";
    const verdict = domain === "unclassified" ? "RISK_CLASSIFICATION_REQUIRED" : !hasTarget ? "NO_TARGET_DEFINED" : files.length === 0 ? "NOT_MEASURED" : "OBSERVE";
    const deficits = addDeficits({ metrics: m }, family.target);
    const deltas = METRICS.map((metric) => deficits[metric].deltaPp === null ? "—" : deficits[metric].deltaPp.toFixed(2)).join(" / ");
    const additional = METRICS.map((metric) => deficits[metric].additional === null ? "—" : deficits[metric].additional).join(" / ");
    lines.push(`| ${domain} | ${files.length} | ${fmt(m.statements)} | ${fmt(m.branches)} | ${fmt(m.functions)} | ${fmt(m.lines)} | ${deltas} | ${additional} | ${target} | ${verdict} |`);
  }
  return webFiles;
}

function appendRankings(lines, reference, webFiles) {
  const allObservedFiles = reference.scopes.flatMap((scope) => scope.observed?.files ?? scope.files ?? []);
  lines.push("", "## Top 50 — plus grands deltas", "", "Le détail exhaustif est dans le JSON lié. Les deltas sont calculés sur les compteurs exacts, jamais sur les pourcentages arrondis.", "", "| Rang | Scope | Famille | Fichier | Delta max pp | Unités additionnelles max |", "| ---: | --- | --- | --- | ---: | ---: |");
  for (const [index, file] of topDelta(allObservedFiles).entries()) lines.push(`| ${index + 1} | ${file.scope} | ${file.family ?? "NO_TARGET_DEFINED"} | \`${file.path}\` | ${file.maxDeltaPp.toFixed(2)} | ${file.maxAdditional} |`);
  lines.push("", "## Top 50 — plus grand volume manquant", "", "Lignes et branches sont affichées séparément ; elles ne sont pas additionnées entre métriques.", "", "| Rang | Scope | Famille | Fichier | Lignes à couvrir | Branches à couvrir |", "| ---: | --- | --- | --- | ---: | ---: |");
  for (const [index, file] of topAbsoluteDeficit(webFiles).entries()) lines.push(`| ${index + 1} | ${file.scope} | ${file.family} | \`${file.path}\` | ${file.deficits.lines.additional ?? "—"} | ${file.deficits.branches.additional ?? "—"} |`);
  lines.push("", "## Branches critiques non couvertes", "", "Les lignes ci-dessous sont des points de branchement instrumentés non couverts dans les familles Web classées security, api-persistence ou business. Elles sont des priorités de test, pas une interprétation automatique de l'intention métier.", "");
  const critical = webFiles.filter((file) => ["security", "api-persistence", "business"].includes(file.family) && file.uncoveredBranches > 0).flatMap((file) => file.uncoveredBranchLines.map((line) => ({ path: file.path, family: file.family, line }))).slice(0, 80);
  for (const entry of critical) lines.push(`- \`${entry.family}\` — \`${entry.path}:${entry.line}\``);
  if (critical.length === 0) lines.push("- Aucune branche critique mesurable dans les rapports retenus.");
}

function appendProvenanceAndLimits(lines, reference, scopeByName) {
  const web = scopeByName.get("web");
  const mobile = scopeByName.get("mobile");
  const node = scopeByName.get("node");
  const python = scopeByName.get("python");
  appendProvenanceTable(lines, reference, scopeByName);
  lines.push(
    "",
    "## Instrumentation et artefacts",
    "",
    "- Web : Vitest `4.1.12` avec `@vitest/coverage-v8` `4.1.12` (V8), résumé JSON et LCOV.",
    "- Mobile : Vitest `4.1.12` avec `@vitest/coverage-v8` `4.1.12` (V8), résumé JSON et LCOV.",
    "- Node/scripts : `c8` `12.0.0`, résumé JSON et LCOV.",
    "- Python : `coverage.py` `7.16.2` et `pytest` `9.1.1`, rapport Cobertura ; statements/functions ne sont pas exposés par ce producteur.",
    "- Les empreintes des rapports source et des preuves sont conservées dans l'artefact JSON ; elles ne valent pas à elles seules une preuve d'intégration externe.",
    "",
    "## Producteurs et preuves",
    "",
    "| Producteur | Commande | Résultat | Niveau de preuve | Limite |",
    "| --- | --- | --- | --- | --- |",
    `| Web | \`npm run test:coverage\` puis \`npm run quality:coverage\` | ${web?.state ?? "NOT_MEASURED"} | ${web?.observed?.status ?? "NOT_MEASURED"} / ${web?.proofState ?? "NOT_MEASURED"} | publication et rapports consommés vérifiés lorsque l'état est CI_EXACT_SHA |`,
    `| Mobile | \`npm run quality:mobile-coverage\` | ${mobile?.state ?? "NOT_MEASURED"} | ${mobile?.observed?.status ?? "NOT_MEASURED"} / ${mobile?.proofState ?? "NOT_MEASURED"} | preuve d'intégration absente si le scope reste non attesté |`,
    `| Node/scripts | \`npm run test:coverage:node\` | ${node?.state ?? "NOT_MEASURED"} | ${node?.observed?.status ?? "NOT_MEASURED"} / ${node?.proofState ?? "NOT_MEASURED"} | pas de cible canonique ; le rapport couvre le périmètre réel du producteur |`,
    `| Python | \`npm run test:coverage:python\` | ${python?.state ?? "NOT_MEASURED"} | ${python?.observed?.status ?? "NOT_MEASURED"} / ${python?.proofState ?? "NOT_MEASURED"} | aucune preuve CI exacte si le scope reste non attesté |`,
    "| PostgreSQL/Supabase | workflow `e2e-supabase-ephemeral` | NOT_EXECUTED | DB_SEMANTICS_NOT_EXECUTED | exécution PostgreSQL non effectuée dans cette photographie |",
    "| E2E/natif/Clerk réel | workflows et appareils | NOT_MEASURED | NOT_MEASURED | non requis pour produire les rapports de couverture code |",
    "",
    "## Méthode, limites et verdict",
    "",
    `Les compteurs par fichier sont conservés dans \`coverage-reference-${reference.date}.json\`, avec le type de mesure (\`GLOBAL\`, \`TARGETED\` ou \`UNKNOWN\`), la méthode, les empreintes sources et les déficits. Pour Web, les métriques du rapport et le sous-ensemble ciblé utilisé pour la preuve de publication sont indiqués séparément. Les mesures attestées (\`metrics\` / \`CI_EXACT_SHA\`) restent distinctes des observations locales non attestées (\`observed\` / \`OBSERVED_NOT_ATTESTED\`).`,
    "",
    `**STOP CONDITION : ${reference.scopes.every((s) => s.proofState === "CI_EXACT_SHA") ? "COMPLÈTE" : "PARTIELLE (attestation CI absente)"}.**`,
    "Les données JSON et les tableaux Markdown partagent la structure `reference`. Aucun faux PASS ni changement de baseline, seuil, exclusion ou politique n'a été introduit.",
    "",
    `Artefact structuré : [\`coverage-reference-${reference.date}.json\`](coverage-reference-${reference.date}.json).`,
  );
}

function appendProvenanceTable(lines, reference, scopeByName) {
  lines.push(
    "",
    "## Provenance et divergences d'empreintes",
    "",
    "| Scope | Type de mesure | Méthode | Fichiers instrumentés | Origine campagne | SHA preuve | Divergences d'empreintes |",
    "| --- | --- | --- | ---: | --- | --- | --- |",
  );
  for (const scopeName of ["web", "node", "mobile", "python"]) {
    const provenance = reference.provenance?.[scopeName];
    if (!provenance) continue;
    const divergence = provenance.hashDivergences?.length
      ? provenance.hashDivergences.map((entry) => `${entry.artifact}: MISMATCH`).join(", ")
      : "Aucune divergence";
    const scope = scopeByName.get(scopeName);
    const cells = [
      scopeName,
      scope?.measurement?.kind ?? "UNKNOWN",
      scope?.measurement?.method ?? "N/A",
      scope?.measurement?.instrumentedFileCount ?? "N/A",
      provenance.campaignOrigin ?? "UNKNOWN",
      `\`${provenance.evidenceSha ?? "N/A"}\``,
      divergence,
    ];
    lines.push(`| ${cells.join(" | ")} |`);
  }
}
