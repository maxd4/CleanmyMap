import { QUALITY_INDEX_AUDITS } from "./quality-index-primitives.mjs";
import { buildQualityFileIndexTriage, escapeMarkdown } from "./quality-index-triage.mjs";

function stateLabel(value) {
  return value?.state ?? "NOT_MEASURED";
}

function triageQuantitativeText(candidate) {
  if (!candidate.quantitative) return "—";
  if (candidate.quantitative.details) return candidate.quantitative.details.join(" ; ");
  if (candidate.metric) return `${candidate.metric}=${candidate.value ?? "NOT_MEASURED"}${candidate.line ? ` (L${candidate.line})` : ""}`;
  return `${candidate.quantitative.level} — ${candidate.quantitative.lines ?? "NOT_MEASURED"} lignes / ${candidate.quantitative.bytes ?? "NOT_MEASURED"} octets`;
}

function triageRows(candidates, { documentation = false } = {}) {
  if (candidates.length === 0) return ["_Aucun candidat dans cette projection._"];
  const lines = ["| Candidat | Niveau existant | Dépassement quantitatif | Problème mesuré | Décision architecturale humaine | Preuve / provenance |", "| --- | --- | --- | --- | --- | --- |"];
  for (const candidate of candidates) {
    const functionSignals = candidate.functionSignals?.length > 0
      ? ` — fonctions cumulées : ${candidate.functionSignals.map((item) => `${item.functionIdentity} [${item.signals.join("+")}]`).join(" ; ")}`
      : "";
    const detail = documentation ? `${candidate.detail}${candidate.lifecycle.length > 0 ? ` — ${candidate.lifecycle.join(" / ")}` : " — cycle NOT_STATED"}` : `${candidate.detail ?? "—"}${functionSignals}`;
    lines.push(`| \`${escapeMarkdown(candidate.path)}\` | ${candidate.level} | ${escapeMarkdown(triageQuantitativeText(candidate))} | ${escapeMarkdown(detail)} | ${escapeMarkdown(candidate.decision)} | ${candidate.evidence} — ${escapeMarkdown(candidate.provenance)} |`);
  }
  return lines;
}

function decisionTriageRows(candidates) {
  if (candidates.length === 0) return ["_Aucun candidat dans cette vue._"];
  const lines = ["| Rang | Priorité | Catégorie / finding | Fichiers | Bénéfice potentiel et preuve | Effort apparent | Prudence | Confiance / lacunes | Recommandation | Validations nécessaires |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"];
  for (const candidate of candidates.slice(0, 10)) {
    const benefit = `${candidate.benefitPotential.level} — ${candidate.benefitPotential.proof}`;
    const measures = `fichiers=${candidate.benefitPotential.measures.files}, paires=${candidate.benefitPotential.measures.occurrencePairs ?? "NOT_APPLICABLE"}, lignes distinctes=${candidate.benefitPotential.measures.distinctLinesAcrossFiles ?? "NOT_ESTIMABLE"}`;
    const confidence = `${candidate.confidence}${candidate.gaps.length > 0 ? ` — ${candidate.gaps.join(" ; ")}` : ""}`;
    lines.push(`| ${candidate.rank} | ${candidate.proposedPriority} | \`${escapeMarkdown(candidate.auditCategory)} / ${escapeMarkdown(candidate.findingId)}\` | ${escapeMarkdown(candidate.files.join(", ") || "NOT_MEASURED")} | ${escapeMarkdown(`${benefit} (${measures})`)} | ${escapeMarkdown(candidate.effort.level)} | ${escapeMarkdown(candidate.prudence.level)} | ${escapeMarkdown(confidence)} | ${escapeMarkdown(candidate.recommendation)} | ${escapeMarkdown(candidate.validations.join(" ; "))} |`);
  }
  if (candidates.length > 10) lines.push("", `_Vue Markdown limitée aux 10 meilleurs candidats ; le JSON conserve les ${candidates.length} candidats._`);
  return lines;
}

function historicalComparisonRows(comparison) {
  if ((comparison?.candidates ?? []).length === 0) return ["_Aucune fonction modifiée dans cette comparaison._"];
  const lines = ["| Fichier | Fonction | Comparabilité | Changements observés |", "| --- | --- | --- | --- |"];
  for (const candidate of comparison.candidates.slice(0, 30)) {
    const changes = candidate.changes.map((change) => `${change.metric}:${change.direction}${change.delta === undefined ? "" : ` (${change.delta > 0 ? "+" : ""}${change.delta})`}`).join(" ; ");
    lines.push(`| \`${escapeMarkdown(candidate.path)}\` | \`${escapeMarkdown(candidate.functionIdentity)}\` | ${candidate.comparability} | ${escapeMarkdown(changes || "—")} |`);
  }
  if (comparison.candidates.length > 30) lines.push("", `_Vue Markdown limitée à 30 fonctions ; le JSON conserve les ${comparison.candidates.length} fonctions comparées._`);
  return lines;
}

function renderTriageSummary(index) {
  const triage = index.triage ?? buildQualityFileIndexTriage({ files: index.files, audits: index.audits, source: index.source, candidateGroups: index.candidateGroups, comparison: index.comparison });
  const historical = triage.decision?.historicalComparison ?? {};
  return [
    "## Synthèse de triage", "",
    "Cette synthèse est une projection lisible du quality-index : elle ne crée ni score, ni seuil, ni verdict, ni décision de monolithe. Les niveaux sont ceux des mesures existantes ; `NOT_MEASURED` et `STALE_EVIDENCE` restent distincts de `PRESENT`. Les décisions humaines ne sont affichées que si elles sont déjà présentes dans l’index.", "",
    "### 1. Code", "", `État : **${triage.code.state}** — runtime et data/config ; ${triage.code.candidates.length} candidat(s), maximum 10.`, "", ...triageRows(triage.code.candidates), "",
    "### 2. Tests", "", `État : **${triage.tests.state}** — fichiers volumineux et problèmes structurels mesurés ; ${triage.tests.candidates.length} candidat(s), maximum 10.`, "", ...triageRows(triage.tests.candidates), "",
    "### 3. Documentation", "", `État : **${triage.documentation.state}** — ${triage.documentation.candidates.length} document(s) retenu(s), maximum 10 au total ; cycle de vie absent sur ${triage.documentation.missingLifecycle} document(s) retenu(s).`, "", "#### CURRENT / PLAN", "", ...triageRows(triage.documentation.currentPlan, { documentation: true }), "", "#### HISTORY / AUDIT", "", ...triageRows(triage.documentation.historyAudit, { documentation: true }), "", "Les documents sans marqueur de cycle de vie ne sont pas artificiellement classés CURRENT/PLAN ou HISTORY/AUDIT ; leur état reste `NOT_STATED` dans l’index détaillé.", "",
    "### 4. Fonctions", "", `État : **${triage.functions.state}** — dépassements functionLength et complexité présents dans les findings mesurés ; ${triage.functions.candidates.length} candidat(s), maximum 10.`, "", ...triageRows(triage.functions.candidates), "", `Preuves périmées conservées dans les findings détaillés : **${triage.functions.staleEvidenceCount ?? 0}**.`, "", `Provenance de la projection : **${escapeMarkdown(triage.provenance)}**. Les résultats détaillés restent accessibles dans FILE INDEX et les domaines d’audit ci-dessous.`, "",
    "### 5. Gains rapides et maîtrisés", "", "Classement informatif : `P1` + prudence `R1/R2` + effort `APPARENTLY_LIMITED` + confiance `HIGH` + recommandation `CORRECT`. Les lignes ci-dessous ne remplacent aucun verdict, seuil, baseline ou décision humaine.", "", ...decisionTriageRows(triage.decision?.views?.quickWins ?? []), "",
    "### 6. Corrections importantes sous revue renforcée", "", "Cette vue conserve les problèmes `P0/P2`, les périmètres `R3/R4`, les responsabilités indéterminées et les preuves manquantes. `REVIEW_REQUIRED` et `INVESTIGATE` signifient qu’une preuve supplémentaire est requise ; ils ne constituent pas un finding inventé.", "", ...decisionTriageRows(triage.decision?.views?.reinforcedReview ?? []), "", `Classement décisionnel : **${triage.decision?.candidates?.length ?? 0}** candidat(s) JSON, dont **${triage.decision?.views?.quickWins?.length ?? 0}** gain(s) rapide(s) et **${triage.decision?.views?.reinforcedReview?.length ?? 0}** revue(s) renforcée(s).`, "", ...(triage.decision?.limitations ?? []).map((limitation) => `- ${escapeMarkdown(limitation)}`), "",
    "### 7. Comparaison historique non bloquante", "", `État : **${historical.state ?? "NOT_MEASURED"}** — comparabilité **${historical.comparability ?? "NOT_COMPARABLE"}** — raison **${escapeMarkdown(historical.reason ?? "NOT_MEASURED")}**. Cette vue compare uniquement les identités exactes des deux rapports Quality Audit ; elle ne transforme pas une dégradation en verdict ou priorité critique.`, "", `Fonctions comparées : **${historical.summary?.functionsCompared ?? "NOT_MEASURED"}** ; modifiées : **${historical.summary?.functionsChanged ?? "NOT_MEASURED"}** ; fichiers modifiés : **${historical.summary?.filesChanged ?? "NOT_MEASURED"}**.`, "", `Dette consolidée : **${historical.debt?.state ?? "NOT_MEASURED"}** (${historical.debt?.comparability ?? "NOT_COMPARABLE"}; ${escapeMarkdown(historical.debt?.reason ?? "NOT_MEASURED")}). Nouveaux : **${historical.debt?.summary?.new ?? "NOT_MEASURED"}** ; persistants : **${historical.debt?.summary?.persistent ?? "NOT_MEASURED"}** ; résolus : **${historical.debt?.summary?.resolved ?? "NOT_MEASURED"}** ; déplacés/renommés : **${historical.debt?.summary?.renamed ?? "NOT_MEASURED"}** ; ambigus : **${historical.debt?.summary?.ambiguous ?? "NOT_MEASURED"}**. Les réapparitions restent **${historical.debt?.reappeared?.state ?? "NOT_MEASURED"}** sans troisième campagne compatible.`, "", ...historicalComparisonRows(historical), "",
  ];
}

function renderExecutiveSummary(index, triage) {
  const historical = triage.decision?.historicalComparison ?? {};
  const unresolvedImports = index.architecture?.graphSummary?.unresolvedInternalImports ?? 0;
  const staleFunctionsCount = triage.functions?.staleEvidenceCount ?? 0;
  const deadCounts = index.audits.deadCode?.findingCounts ?? null;
  const cxCounts = index.audits.complexity?.findingCounts ?? null;
  const thCounts = index.audits.topHeavy?.initialVerdict?.evaluation?.counts ?? null;
  const dupScopes = index.audits.duplication?.scopes ?? [];
  const dupRuntime = dupScopes.find((s) => s.scope === "runtime")?.metrics ?? null;
  const dupTests = dupScopes.find((s) => s.scope === "tests")?.metrics ?? null;
  const staleComplexity = cxCounts?.stale ?? index.audits.complexity?.stale?.length ?? 0;
  const staleDeadCode = deadCounts?.staleKeepJustifications ?? index.audits.deadCode?.staleKeepJustifications?.length ?? 0;
  const totalStaleEvidence = staleFunctionsCount + staleComplexity + staleDeadCode;

  const auditRows = [];
  for (const audit of QUALITY_INDEX_AUDITS) {
    const key = audit === "top-heavy" ? "topHeavy" : audit === "dead-code" ? "deadCode" : audit === "type-safety" ? "typeSafety" : audit === "ui-density" ? "uiDensity" : audit;
    const summary = index.audits[key] ?? {};
    const source = index.source.sourceReports.find((entry) => entry.audit === audit);
    const manifest = index.source.auditManifests?.[audit];
    let completeness;
    if (audit === "cycles") {
      completeness = summary.state === "NOT_MEASURED" ? "INCOMPLETE" : unresolvedImports > 0 ? `PARTIAL (${unresolvedImports} non résolus)` : "COMPLETE";
    } else if (audit === "coverage" && Array.isArray(summary.scopes)) {
      const measured = summary.scopes.filter((s) => s.state === "MEASURED").length;
      completeness = `${measured}/${summary.scopes.length} scopes mesurés`;
    } else if (audit === "testability" && summary.measurementStatus) {
      completeness = `${summary.measuredDomains ?? 0} domaines (${summary.measurementStatus})`;
    } else {
      completeness = summary.state === "NOT_MEASURED" ? (summary.reason ?? "ABSENT") : summary.state ?? "PRESENT";
    }
    const status = source?.status ?? manifest?.status ?? "NOT_MEASURED";
    const provenance = source?.readProvenance ?? manifest?.readProvenance ?? "NOT_MEASURED";
    const attention = manifest?.attentionRequired === true ? "yes" : manifest?.attentionRequired === false ? "no" : "—";
    auditRows.push(`| ${audit} | **${status}** | ${summary.state ?? "PRESENT"} | ${provenance} | ${escapeMarkdown(String(completeness))} | ${attention} |`);
  }
  auditRows.push(`| documentation-maintainability | **${index.source.documentation.status}** | ${index.audits.documentation.state} | ${index.source.documentation.readProvenance} | ${index.audits.documentation.reason ?? "COMPLETE"} | ${index.source.documentation.attentionRequired ? "yes" : "no"} |`);

  const blockingItems = [
    index.audits.deadCode?.state === "NOT_MEASURED"
      ? "- `dead-code` : **NOT_MEASURED**"
      : `- \`dead-code\` nouveaux : **${deadCounts?.newFindings ?? index.audits.deadCode?.newFindings?.length ?? 0}** ; actionnables historiques : **${deadCounts?.historicalActionableFindings ?? index.audits.deadCode?.historicalActionable?.length ?? 0}**`,
    index.audits.duplication?.state === "NOT_MEASURED"
      ? "- `duplication` : **NOT_MEASURED**"
      : `- \`duplication\` runtime nouveaux clones : **${dupRuntime?.newClones ?? "NOT_MEASURED"}** (total ${dupRuntime?.clones ?? "NOT_MEASURED"}) ; tests nouveaux clones : **${dupTests?.newClones ?? "NOT_MEASURED"}** (total ${dupTests?.clones ?? "NOT_MEASURED"}) ; justifications périmées : **${(index.audits.duplication?.staleKeepIntentional?.length ?? 0) + (index.audits.duplication?.staleNoActionNoise?.length ?? 0)}**`,
    index.audits.topHeavy?.state === "NOT_MEASURED"
      ? "- `top-heavy` : **NOT_MEASURED**"
      : `- \`top-heavy\` HARD nouveaux : **${thCounts?.newHardOffenders ?? "NOT_MEASURED"}** (total HARD ${thCounts?.hardOffenders ?? "NOT_MEASURED"}) ; REVIEW nouveaux : **${thCounts?.newReviewOffenders ?? "NOT_MEASURED"}** (ratchet : **${thCounts?.reviewRatchetViolations ?? "NOT_MEASURED"}**)`,
    index.audits.complexity?.state === "NOT_MEASURED"
      ? "- `complexity` : **NOT_MEASURED**"
      : `- \`complexity\` violations : **${cxCounts?.failures ?? index.audits.complexity?.failures?.length ?? 0}** ; périmés : **${staleComplexity}**`,
    index.audits.cycles?.state === "NOT_MEASURED"
      ? `- \`cycles\` : **NOT_MEASURED** (imports internes non résolus : **${unresolvedImports}**)`
      : `- \`cycles\` runtime bloquants : **${index.audits.cycles?.cycles?.length ?? 0}** (imports internes non résolus : **${unresolvedImports}**)`,
    `- \`architecture\` frontières bloquantes : **${index.architecture?.boundary?.state === "NOT_MEASURED" ? "NOT_MEASURED" : (index.architecture?.boundary?.blocking?.length ?? 0)}**`,
  ];

  const historicalDebt = [
    `- \`dead-code\` KEEP_JUSTIFIED : **${index.audits.deadCode?.state === "NOT_MEASURED" ? "NOT_MEASURED" : (deadCounts?.keepJustifiedFindings ?? index.audits.deadCode?.keepJustified?.length ?? 0)}**`,
    `- \`duplication\` classés : **${index.audits.duplication?.state === "NOT_MEASURED" ? "NOT_MEASURED" : `KEEP_INTENTIONAL ${index.audits.duplication?.classificationCounts?.KEEP_INTENTIONAL ?? 0} ; NO_ACTION_NOISE ${index.audits.duplication?.classificationCounts?.NO_ACTION_NOISE ?? 0}`}**`,
    `- \`cycles\` type-only informatifs : **${index.audits.cycles?.classificationCounts?.typeOnly ?? "NOT_MEASURED"}** ; tests : **${index.audits.cycles?.classificationCounts?.tests ?? "NOT_MEASURED"}**`,
    `- \`structure\` dossiers à revoir : **${index.architecture?.structure?.summary?.foldersRequiringReview ?? "NOT_MEASURED"}**`,
    `- Preuves périmées (\`STALE_EVIDENCE\`) détectées : **${totalStaleEvidence}**`,
  ];

  const priorityCandidates = [
    ...(triage.decision?.views?.quickWins ?? []).slice(0, 5),
    ...(triage.decision?.views?.reinforcedReview ?? []).slice(0, 5),
  ];
  const priorityLines = priorityCandidates.length > 0
    ? priorityCandidates.map((c) => `- [${c.proposedPriority}] \`${escapeMarkdown(c.auditCategory)}/${escapeMarkdown(c.findingId)}\` (${escapeMarkdown(c.recommendation)}) : ${escapeMarkdown(c.files.slice(0, 3).join(", ") || "NOT_MEASURED")}${c.files.length > 3 ? ` (+${c.files.length - 3})` : ""}`)
    : ["- _Aucun chantier prioritaire classé dans cette projection._"];

  const lines = [
    "## Synthèse exécutive",
    "",
    "Vue compacte (< 5 000 tokens) conçue pour les agents (ChatGPT, Codex, Antigravity). Pour explorer les détails sans charger l'index JSON complet, utiliser `npm run report:quality-index -- --query --index=<index.json> ...`.",
    "",
    `- Verdict initial : **${index.source.initialStatus}** | Attention requise : **${index.source.attentionRequired ? "oui" : "non"}**`,
    `- Provenance : **${index.source.provenance}** | Preuves périmées : **${totalStaleEvidence}** | Imports internes non résolus : **${unresolvedImports}**`,
    "",
    "### Verdicts, provenance et complétude",
    "",
    "| Audit | Verdict | État mesure | Provenance | Complétude / Preuve | Attention |",
    "| --- | --- | --- | --- | --- | --- |",
    ...auditRows,
    "",
    "### Anomalies bloquantes et deltas",
    "",
    ...blockingItems,
    "",
    "### Dette historique et preuves périmées",
    "",
    ...historicalDebt,
    "",
    "### Évolutions (comparaison historique)",
    "",
    `- État : **${historical.state ?? "NOT_MEASURED"}** | Comparabilité : **${historical.comparability ?? "NOT_COMPARABLE"}** | Raison : **${escapeMarkdown(historical.reason ?? "NOT_MEASURED")}**`,
    `- Fonctions comparées : **${historical.summary?.functionsCompared ?? "NOT_MEASURED"}** | Modifiées : **${historical.summary?.functionsChanged ?? "NOT_MEASURED"}** | Fichiers modifiés : **${historical.summary?.filesChanged ?? "NOT_MEASURED"}**`,
    "",
    `- Dette consolidée : **${historical.debt?.state ?? "NOT_MEASURED"}** | Nouveaux : **${historical.debt?.summary?.new ?? "NOT_MEASURED"}** | Persistants : **${historical.debt?.summary?.persistent ?? "NOT_MEASURED"}** | Résolus : **${historical.debt?.summary?.resolved ?? "NOT_MEASURED"}** | Déplacés/renommés : **${historical.debt?.summary?.renamed ?? "NOT_MEASURED"}`,
    "### Chantiers prioritaires (extrait borné)",
    "",
    ...priorityLines,
    "",
    "### Consultation ciblée en lecture seule (streaming)",
    "",
    "- Filtrer par audit / catégorie / gravité / origine : `npm run report:quality-index -- --query --index=<index.json> --audit=complexity --origin=new --page=1 --limit=25`",
    "- Filtrer par runtime / domaine / fichier / fonction : `npm run report:quality-index -- --query --index=<index.json> --runtime=web --domain=route --function=plan --with-relations`",
    "- Consulter groupes, couverture, testabilité, maintenabilité ou évolutions : ajouter `--view=groups|coverage|testability|maintainability|evolution` (et `--json` pour sortie machine).",
    "",
    "<!-- END_EXECUTIVE_SUMMARY -->",
    "",
  ];
  return lines;
}

export function buildQualityFileIndexMarkdown(index) {
  const triage = index.triage ?? buildQualityFileIndexTriage({ files: index.files, audits: index.audits, source: index.source, candidateGroups: index.candidateGroups, comparison: index.comparison });
  const lines = [
    "# Quality Audit — index consolidé par fichier et domaine",
    "",
    `- SHA audité : \`${index.auditedHead}\``,
    `- runId : \`${index.runId}\``,
    `- Mode de projection : **${index.mode}**`,
    `- Provenance globale : **${index.source.provenance}**`,
    `- Verdict initial du run : **${index.source.initialStatus}**`,
    `- Fichiers indexés : **${index.globalCounts.files}**`,
    `- Groupes candidats relationnels : **${index.globalCounts.candidateGroups}**`,
    "",
    ...renderExecutiveSummary(index, triage),
    "La projection lit les cinq moteurs de gate, les audits auxiliaires de maintenabilité, sûreté typée/asynchrone, couverture détaillée, hotspots et testabilité, ainsi que la dimension documentaire du run identifié lorsqu'ils existent. Elle ne modifie ni les rapports, ni les manifestes, ni les baselines. La comparaison historique éventuelle est dérivée de deux runs exacts et reste informative.",
    "",
    ...renderTriageSummary({ ...index, triage }),
    "## États et audits",
    "",
    "| Audit | État | Verdict initial | Provenance |",
    "| --- | --- | --- | --- |",
  ];
  for (const audit of QUALITY_INDEX_AUDITS) {
    const summary = index.audits[audit === "top-heavy" ? "topHeavy" : audit === "dead-code" ? "deadCode" : audit === "type-safety" ? "typeSafety" : audit === "ui-density" ? "uiDensity" : audit];
    const source = index.source.sourceReports.find((entry) => entry.audit === audit);
    lines.push(`| ${audit} | ${summary.state ?? "PRESENT"} | ${source?.status ?? "NOT_MEASURED"} | ${source?.readProvenance ?? "NOT_MEASURED"} |`);
  }
  lines.push(`| documentation-maintainability | ${index.audits.documentation.state} | ${index.source.documentation.status} | ${index.source.documentation.readProvenance} |`, "", "## Top-heavy : verdict initial et réévaluation dérivée", "", "| Vue | État | Statut | Violations ratchet REVIEW |", "| --- | --- | --- | ---: |", `| Initiale | ${index.audits.topHeavy.initialVerdict.evaluation.state} | ${index.audits.topHeavy.initialVerdict.status} | ${index.audits.topHeavy.initialVerdict.evaluation.counts.reviewRatchetViolations ?? 0} |`, `| Dérivée | ${index.audits.topHeavy.derivedReevaluation.state} | ${index.audits.topHeavy.derivedReevaluation.status ?? "NOT_MEASURED"} | ${index.audits.topHeavy.derivedReevaluation.counts?.reviewRatchetViolations ?? 0} |`, "", "## DOCUMENTATION MAINTAINABILITY", "", `- État : **${index.audits.documentation.state}**`, `- Raison : **${index.audits.documentation.reason ?? (index.audits.documentation.state === "PRESENT" ? "MEASURED" : index.source.documentation.reason ?? "NOT_MEASURED")}**`, `- Diagnostic : **${index.audits.documentation.error?.message ?? "—"}**`, `- Documents suivis : **${index.globalCounts.documentationFiles}**`, `- Surveillance : **${index.audits.documentation.summary?.surveillance ?? "NOT_MEASURED"}**`, `- REVIEW_REQUIRED : **${index.audits.documentation.summary?.reviewRequired ?? "NOT_MEASURED"}**`, `- ARCHITECTURE_REVIEW : **${index.audits.documentation.summary?.architectureReview ?? "NOT_MEASURED"}**`, `- Références internes invalides : **${index.audits.documentation.summary?.invalidReferences ?? "NOT_MEASURED"}**`, `- Références non vérifiées : **${index.globalCounts.documentationUnverifiedReferences ?? "NOT_MEASURED"}**`, `- Contrats critiques : **${index.globalCounts.documentationCriticalContracts ?? "NOT_MEASURED"}**`, `- Contrats DOCUMENTED : **${index.globalCounts.documentationDocumentedContracts ?? "NOT_MEASURED"}**`, `- Contrats REVIEW_REQUIRED : **${index.globalCounts.documentationReviewRequiredContracts ?? "NOT_MEASURED"}**`, `- Contrats NOT_MEASURED : **${index.globalCounts.documentationNotMeasuredContracts ?? "NOT_MEASURED"}**`, "", "| Rang | Document | Niveau | Lignes | Plus grande section | Références invalides | Cycle de vie |", "| ---: | --- | --- | ---: | --- | ---: | --- |");
  for (const [rank, document] of (index.audits.documentation.ranking ?? []).slice(0, 20).entries()) lines.push(`| ${rank + 1} | \`${escapeMarkdown(document.path)}\` | ${document.level} | ${document.lines} | ${document.largestSection ? `L${document.largestSection.startLine}-${document.largestSection.endLine} (${document.largestSection.lines}) : ${escapeMarkdown(document.largestSection.title)}` : "—"} | ${document.internalLinks?.invalid?.length ?? 0} | ${document.lifecycle?.statuses?.join(" / ") || "NOT_STATED"} |`);
  const contractInventory = index.audits.documentation.contractInventory;
  lines.push("", `Historique SQL des migrations : ${contractInventory?.sqlMigrations?.occurrenceCount ?? "NOT_MEASURED"} définitions, ${contractInventory?.sqlMigrations?.dropCount ?? "NOT_MEASURED"} suppressions ; ${contractInventory?.sqlMigrations?.sourceCandidateCount ?? "NOT_MEASURED"} dernières signatures source. Présence PostgreSQL : ${contractInventory?.sqlMigrations?.runtimePresence ?? "NOT_MEASURED"}.`, `Candidats non intégrés exclus du runtime : ${contractInventory?.excludedCandidateSources?.items?.length ?? "NOT_MEASURED"}.`);
  for (const candidate of (contractInventory?.excludedCandidateSources?.items ?? []).slice(0, 3)) lines.push(`- \`${escapeMarkdown(candidate.path)}\` — ${candidate.reason}.`);
  lines.push("", "### Contrats critiques et traçabilité documentaire", "", "Les statuts sont descriptifs et non bloquants. `NOT_MEASURED` signifie qu'aucune preuve documentaire attribuable n'a été retenue ; il ne transforme pas une recherche négative en absence démontrée. Les références indiquent la ligne d'attribution ou de preuve dans le document CURRENT. Les preuves d'un fichier de test dans le code et les preuves de tests dans la documentation sont séparées ; aucune référence ne prouve l'exécution.", "", "| Code / symbole | Type | Statut | Tests code / documentation | Références vérifiables | Raisons |", "| --- | --- | --- | --- | --- | --- |");
  for (const review of (index.audits.documentation.contractReviews ?? []).slice(0, 50)) {
    const attributions = (review.documentsExamined ?? []).flatMap((document) => (document.attributions ?? []).map((attribution) => `${document.path}:L${attribution.line} (${attribution.matchKind})`));
    const proofs = Object.values(review.evidence?.dimensionProofs ?? {}).flatMap((items) => items.map((proof) => `${proof.documentPath}:L${proof.line} (${proof.section})`));
    const refs = [...new Set([...attributions, ...proofs])];
    const label = `${review.path}${review.symbol ? `#${review.symbol}` : ""}`;
    const codeTests = review.evidence?.tests?.code?.status ?? "NOT_MEASURED";
    const docTests = review.evidence?.tests?.documentation?.status ?? "NOT_MEASURED";
    lines.push(`| \`${escapeMarkdown(label)}\` | ${review.kind} | ${review.status} | ${codeTests} / ${docTests} | ${refs.map((reference) => `\`${escapeMarkdown(reference)}\``).join(", ") || "—"} | ${escapeMarkdown(review.reasons?.join(" ; ") || "—")} |`);
  }
  if ((index.audits.documentation.contractReviews?.length ?? 0) > 50) lines.push("", `_Vue limitée à 50 contrats ; le JSON conserve les ${index.audits.documentation.contractReviews.length} contrats._`);
  lines.push("", "## HOTSPOTS", "", `- État : **${index.audits.hotspots.state}**`, `- Fichiers suivis examinés : **${index.audits.hotspots.trackedFilesExamined ?? "NOT_MEASURED"}**`, `- Fichiers rapportés : **${index.audits.hotspots.filesReported ?? index.audits.hotspots.measuredFiles ?? "NOT_MEASURED"}**`, `- Activité élevée : **${index.audits.hotspots.findingCounts?.highActivityFiles ?? "NOT_MEASURED"}**`, `- Dette structurelle : **${index.audits.hotspots.findingCounts?.structuralDebtFiles ?? "NOT_MEASURED"}**`, `- Disponibilité dette structurelle : **${index.audits.hotspots.structuralDebtAvailability?.state ?? "NOT_MEASURED"}**`, `- Candidats activité + dette : **${index.globalCounts.hotspotCandidates ?? "NOT_MEASURED"}**`, `- Récurrence des régressions : **${index.audits.hotspots.summary?.regressionRecurrence ?? "NOT_MEASURED"}**`, "", "L'activité Git est descriptive et n'est pas un défaut en soi. Les candidats combinent activité élevée et signaux de dette ; le couplage est joint depuis le graphe architectural exact lorsque disponible. Une dette structurelle n'est déclarée NONE que lorsque les rapports structurels attendus sont tous exploitables.");
  lines.push("", "## TESTABILITY", "", `- État : **${index.audits.testability.state}**`, `- Domaines/modules mesurés : **${index.audits.testability.measuredDomains ?? "NOT_MEASURED"}**`, `- Domaines critiques sans preuve suffisante : **${index.audits.testability.criticalDomainsWithoutSufficientEvidence ?? "NOT_MEASURED"}**`, "", "Les preuves absentes, périmées ou non attribuables restent NOT_MEASURED. Aucune absence de fichier voisin et aucune correspondance fonction-test ne sont inventées.");
  lines.push("", "## Couplage architectural", "", `- État : **${index.architecture?.state ?? "NOT_MEASURED"}**`, `- Imports : **${index.architecture?.graphSummary?.imports ?? "NOT_MEASURED"}**`, `- Frontières bloquantes : **${index.architecture?.boundary?.blocking?.length ?? "NOT_MEASURED"}**`, `- Imports internes non résolus : **${index.architecture?.graphSummary?.unresolvedInternalImports ?? "NOT_MEASURED"}**`, "", "Les métriques de centralité sont informatives ; seuls les findings de frontière explicitement interdits sont bloquants.");
  const structure = index.architecture?.structure;
  lines.push("", "## Structure des dossiers et cohésion", "", `- État : **${structure?.status ?? "NOT_MEASURED"}**`, `- Dossiers mesurés : **${structure?.summary?.foldersMeasured ?? "NOT_MEASURED"}**`, `- Dossiers avec revue concordante : **${structure?.summary?.foldersRequiringReview ?? "NOT_MEASURED"}**`, `- Signaux descriptifs : **${structure?.summary?.descriptiveSignals ?? "NOT_MEASURED"}**`, `- Décisions humaines annotées : **${structure?.summary?.humanDecisionAnnotations ?? "NOT_MEASURED"}**`, "", "Cette analyse est non bloquante. Elle exige des familles de signaux indépendantes et des clusters de dépendances réellement distincts avant une revue structurelle ; le nombre de fichiers et les préfixes lexicaux seuls ne prouvent aucune anomalie. Les décisions humaines sont des annotations datées d'un SHA, jamais des exceptions automatiques.", "", "| Dossier | Fichiers directs / sous-dossiers directs avec source incluse / fichiers récursifs | Part directe | Imports sortants / entrants | Zones cibles | Clusters | Revue | Preuve et éléments non prouvés |", "| --- | ---: | ---: | ---: | --- | ---: | --- | --- |");
  for (const folder of (structure?.foldersRequiringReview ?? []).slice(0, 30)) {
    const proof = folder.review?.proof ?? {};
    const measured = proof.measured ?? {};
    const imports = measured.imports ?? {};
    const decision = folder.humanDecision ? ` ; décision ${folder.humanDecision.classification} (${folder.humanDecision.reviewedSha === structure.auditedHead ? "même SHA" : `SHA ${folder.humanDecision.reviewedSha?.slice(0, 7) ?? "inconnu"}`}, annotation)` : "";
    const metrics = `direct ${measured.directFiles ?? "NOT_MEASURED"}/${measured.recursiveFiles ?? "NOT_MEASURED"}; interne ${imports.internalRecursive ?? "NOT_MEASURED"}; share ${imports.internalShare ?? "NOT_MEASURED"}`;
    lines.push(`| \`${escapeMarkdown(folder.path)}\` | ${folder.files.direct ?? "NOT_MEASURED"} / ${folder.subfolders?.direct ?? "NOT_MEASURED"} / ${folder.files.recursive ?? "NOT_MEASURED"} | ${folder.concentration.directFileShare ?? "NOT_MEASURED"} | ${folder.imports.externalOutgoing ?? "NOT_MEASURED"} / ${folder.imports.externalIncoming ?? "NOT_MEASURED"} | ${escapeMarkdown(imports.targetAreas?.join(", ") ?? "NOT_MEASURED")} | ${imports.dependencyClusters?.length ?? "NOT_MEASURED"} | ${folder.review.recommendation}${decision} | ${escapeMarkdown(`${metrics}; raisons : ${folder.review.reason}; non prouvé : ${(proof.unproven ?? []).join(" / ") || "—"}`)} |`);
  }
  const decisions = (structure?.folders ?? []).filter((folder) => folder.humanDecision);
  if (decisions.length) {
    lines.push("", "### Annotations du registre de décisions humaines", "", "Ces entrées ne suppriment aucun signal et ne modifient pas la recommandation automatique.", "", "| Dossier | Décision | SHA de revue | Scope | Justification | Réexamen | Source |", "| --- | --- | --- | --- | --- | --- | --- |");
    for (const folder of decisions) {
      const decision = folder.humanDecision;
      lines.push(`| \`${escapeMarkdown(folder.path)}\` | ${decision.classification} | \`${decision.reviewedSha}\` (${decision.reviewedSameSha ? "même SHA" : "antérieur/différent"}) | ${escapeMarkdown(decision.reviewedScope ?? "NOT_MEASURED")} | ${escapeMarkdown(decision.justification ?? "NOT_MEASURED")} | ${escapeMarkdown(decision.reexaminationCondition ?? "NOT_MEASURED")} | \`${escapeMarkdown(`${decision.source}:L${decision.sourceLine}`)}\` |`);
    }
  }
  if ((structure?.foldersRequiringReview?.length ?? 0) > 30) lines.push("", `_Vue limitée à 30 dossiers ; le JSON conserve les ${structure.foldersRequiringReview.length} dossiers._`);
  lines.push("", "## COVERAGE", "", `- État : **${index.audits.coverage.state}**`, `- Seuil informatif couverture : **<${index.audits.coverage.thresholds?.coverageWarningPct ?? "NOT_MEASURED"}%**`, `- Seuil informatif duplication : **>${index.audits.coverage.thresholds?.duplicationWarningPct ?? "NOT_MEASURED"}%**`, `- Avertissements : **${index.audits.coverage.warnings?.length ?? "NOT_MEASURED"}**`, `- Fichiers avec branches non couvertes : **${index.audits.coverage.findingCounts?.uncoveredBranchFiles ?? "NOT_MEASURED"}**`, "", "Les quatre métriques (statements, branches, functions, lines) restent séparées. Les rapports absents, périmés ou non attestés restent NOT_MEASURED/EVIDENCE_UNVERIFIED ; aucun warning de seuil n'est fabriqué dans ce cas. Le classement complet des points de décision vient de LCOV BRDA ou des branches Cobertura réellement présentes.", "", "| Scope | État | Statements | Branches | Functions | Lines | Avertissements |", "| --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const scope of index.audits.coverage.scopes ?? []) {
    const value = (name) => scope.metrics?.[name]?.state === "MEASURED" ? `${scope.metrics[name].pct}% (${scope.metrics[name].covered}/${scope.metrics[name].total})` : scope.metrics?.[name]?.state ?? "NOT_MEASURED";
    lines.push(`| ${scope.scope} | ${scope.state} | ${value("statements")} | ${value("branches")} | ${value("functions")} | ${value("lines")} | ${scope.warnings?.length ?? 0} |`);
  }
  lines.push("", "### Top 20 fichiers par branches non couvertes", "", "| Rang | Scope | Fichier | Branches non couvertes | Lignes | Priorité |", "| ---: | --- | --- | ---: | --- | --- |");
  for (const [rank, item] of (index.audits.coverage.scopes ?? []).flatMap((scope) => scope.files ?? []).filter((item) => item.uncoveredBranches > 0).slice(0, 20).entries()) lines.push(`| ${rank + 1} | ${item.scope} | \`${escapeMarkdown(item.path)}\` | ${item.uncoveredBranches} | ${item.uncoveredBranchLines.join(", ") || "—"} | ${item.priority} |`);
  const controlFlowItems = index.files.flatMap((file) => (file.metrics.controlFlowStructure?.items ?? []).map((profile) => ({ file, profile })))
    .sort((left, right) => right.profile.decisionPoints - left.profile.decisionPoints || right.profile.maxDecisionNestingDepth - left.profile.maxDecisionNestingDepth || `${left.file.path}:${left.profile.functionIdentity}`.localeCompare(`${right.file.path}:${right.profile.functionIdentity}`));
  lines.push("", "## FUNCTION CONTROL-FLOW STRUCTURE", "", "Profil descriptif local construit à partir de l'AST TypeScript/TSX/JS/MJS. Il n'émule pas CodeScene et ne crée ni seuil, ni verdict, ni recommandation. Le JSON conserve toutes les fonctions ; le résumé montre les 30 sous-arbres les plus chargés.", "", `- Fonctions profilées : **${controlFlowItems.length}**`, `- Points de décision : **${controlFlowItems.reduce((sum, item) => sum + item.profile.decisionPoints, 0)}**`, `- Fonctions avec décisions imbriquées : **${controlFlowItems.filter((item) => item.profile.nestedDecisionCount > 0).length}**`, "", "| Fichier | Fonction | Lignes | Décisions | Profondeur max | Décisions imbriquées | Sous-arbre le plus chargé | Référence cyclomatique / longueur / cognitive |", "| --- | --- | ---: | ---: | ---: | ---: | --- | --- |", ...controlFlowItems.slice(0, 30).map(({ file, profile }) => {
    const busiest = profile.busiestSubtree ? `L${profile.busiestSubtree.line}-${profile.busiestSubtree.endLine} ${profile.busiestSubtree.kind} (${profile.busiestSubtree.decisionPoints})` : "—";
    const relation = profile.relation ?? {};
    return `| \`${escapeMarkdown(file.path)}\` | \`${escapeMarkdown(profile.functionIdentity)}\` | L${profile.functionStartLine}-${profile.functionEndLine} | ${profile.decisionPoints} | ${profile.maxDecisionNestingDepth} | ${profile.nestedDecisionCount} | ${escapeMarkdown(busiest)} | ${relation.cyclomaticComplexity?.value ?? "NOT_MEASURED"} / ${relation.functionLength?.value ?? "NOT_MEASURED"} / ${relation.cognitiveComplexity?.value ?? "NOT_MEASURED"} |`;
  }), ...(controlFlowItems.length > 30 ? ["", `_Vue Markdown limitée à 30 fonctions ; le JSON conserve les ${controlFlowItems.length} profils._`] : []));
  const MAX_MARKDOWN_FILE_INDEX_ROWS = 50;
  const MAX_MARKDOWN_DOMAIN_IDS = 15;
  const MAX_MARKDOWN_FUNCTIONAL_DOMAINS = 30;
  const findingCategories = ["topHeavy", "complexity", "functionLength", "cognitiveComplexity", "localMaintainability", "typeSafety", "asyncSafety", "coverage", "hotspots", "testability", "deadCode", "duplication", "cycles", "documentation"];
  const activeFindingCount = (file) => findingCategories.reduce((count, category) => count + (file.findings?.[category]?.state === "PRESENT" ? 1 : 0), 0);
  const displayedFiles = index.files.length > MAX_MARKDOWN_FILE_INDEX_ROWS
    ? index.files.filter((file) => activeFindingCount(file) > 0).sort((left, right) => activeFindingCount(right) - activeFindingCount(left) || left.path.localeCompare(right.path)).slice(0, MAX_MARKDOWN_FILE_INDEX_ROWS)
    : index.files;
  lines.push("", "## FILE INDEX", "", "| Fichier | Catégories d'audit | Domaines fonctionnels | Top-heavy | Complexité cyclomatique | Longueur de fonction | Complexité cognitive | Défaut local de maintenabilité | TYPE_SAFETY | ASYNC_SAFETY | Coverage | Hotspots | Testabilité | Dead-code | Duplication | Cycles | Documentation | Architecture |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const file of displayedFiles) lines.push(`| \`${escapeMarkdown(file.path)}\` | ${escapeMarkdown(file.auditCategories.join(", ") || "—")} | ${escapeMarkdown(file.functionalDomains.join(", ") || "—")} | ${stateLabel(file.findings.topHeavy)} | ${stateLabel(file.findings.complexity)} | ${stateLabel(file.findings.functionLength)} | ${stateLabel(file.findings.cognitiveComplexity)} | ${stateLabel(file.findings.localMaintainability)} | ${stateLabel(file.findings.typeSafety)} | ${stateLabel(file.findings.asyncSafety)} | ${stateLabel(file.findings.coverage)} | ${stateLabel(file.findings.hotspots)} | ${stateLabel(file.findings.testability)} | ${stateLabel(file.findings.deadCode)} | ${stateLabel(file.findings.duplication)} | ${stateLabel(file.findings.cycles)} | ${stateLabel(file.findings.documentation)} | ${stateLabel(file.metrics.architecture)} |`);
  if (index.files.length > displayedFiles.length) lines.push("", `_Vue Markdown limitée aux ${displayedFiles.length} premiers fichiers avec findings actifs sur ${index.files.length} fichiers indexés ; le JSON conserve l'inventaire complet._`);
  lines.push("", "## AUDIT CATEGORY INDEX", "", "Les catégories décrivent les familles de contrôles ; elles ne constituent pas des domaines fonctionnels.", "");
  for (const domain of index.auditCategories) {
    lines.push(`### ${domain.id}`, "", `Responsabilité : ${domain.responsibility}`, "", `- Fichiers : ${domain.files.length}`, `- Findings dédupliqués : ${domain.findingIds.length}`, `- Groupes candidats : ${domain.candidateGroups.length}`, "");
    if (domain.coupling) lines.push(`- Fan-in runtime/type-only/tests : ${domain.coupling.runtimeFanIn}/${domain.coupling.typeOnlyFanIn}/${domain.coupling.testFanIn}`, `- Fan-out runtime/type-only/tests : ${domain.coupling.runtimeFanOut}/${domain.coupling.typeOnlyFanOut}/${domain.coupling.testFanOut}`, "");
    if (domain.candidateGroups.length > 0) lines.push(`Groupes : ${domain.candidateGroups.slice(0, MAX_MARKDOWN_DOMAIN_IDS).map((id) => `\`${id}\``).join(", ")}${domain.candidateGroups.length > MAX_MARKDOWN_DOMAIN_IDS ? ` (+${domain.candidateGroups.length - MAX_MARKDOWN_DOMAIN_IDS} dans le JSON)` : ""}`, "");
  }
  lines.push("## DOCUMENTATION DOMAIN INDEX", "", `État : **${index.documentationDomains.state}**`, index.documentationDomains.detail, "", "| Domaine | Fichiers | Cycle de vie | Niveaux | Références invalides |", "| --- | ---: | --- | --- | ---: |");
  for (const domain of index.documentationDomains.items) lines.push(`| ${domain.id} | ${domain.files.length} | ${escapeMarkdown(Object.entries(domain.lifecycleStatuses).map(([status, count]) => `${status}:${count}`).join(", ") || "NOT_STATED")} | ${escapeMarkdown(Object.entries(domain.levels).map(([level, count]) => `${level}:${count}`).join(", "))} | ${domain.invalidReferences} |`);
  lines.push("", "## FUNCTIONAL DOMAIN INDEX", "", `État : **${index.functionalDomains.state}**`, index.functionalDomains.detail, "");
  const displayedFunctionalDomains = index.files.length > MAX_MARKDOWN_FILE_INDEX_ROWS && index.functionalDomains.items.length > MAX_MARKDOWN_FUNCTIONAL_DOMAINS
    ? [...index.functionalDomains.items].sort((left, right) => right.findingIds.length - left.findingIds.length || left.id.localeCompare(right.id)).slice(0, MAX_MARKDOWN_FUNCTIONAL_DOMAINS)
    : index.functionalDomains.items;
  for (const domain of displayedFunctionalDomains) {
    lines.push(`### ${domain.id}`, "", `Responsabilité : ${domain.responsibility}`, "", `- Fichiers : ${domain.files.length}`, `- Relations de contrôle : ${domain.findingIds.length}`, "", `- Findings qualité : ${domain.qualityFindingIds.length}`, `- Violations de frontières : ${domain.boundaryViolationIds.length}`, `- Violations de frontières bloquantes : ${domain.blockingBoundaryViolationIds.length}`, `- Relations architecturales informatives : ${domain.informativeRelationIds.length}`, "");
    if (domain.findingIds.length > 0) lines.push(`- Références FILE INDEX : ${domain.findingIds.slice(0, MAX_MARKDOWN_DOMAIN_IDS).map((id) => `\`${id}\``).join(", ")}${domain.findingIds.length > MAX_MARKDOWN_DOMAIN_IDS ? ` (+${domain.findingIds.length - MAX_MARKDOWN_DOMAIN_IDS} dans le JSON)` : ""}`, "");
    if (domain.informativeRelationIds.length > 0) lines.push(`- Références architecturales informatives : ${domain.informativeRelationIds.slice(0, MAX_MARKDOWN_DOMAIN_IDS).map((id) => `\`${id}\``).join(", ")}${domain.informativeRelationIds.length > MAX_MARKDOWN_DOMAIN_IDS ? ` (+${domain.informativeRelationIds.length - MAX_MARKDOWN_DOMAIN_IDS} dans le JSON)` : ""}`, "");
    if (domain.coupling) lines.push(`- Fan-in runtime/type-only/tests : ${domain.coupling.runtimeFanIn}/${domain.coupling.typeOnlyFanIn}/${domain.coupling.testFanIn}`, `- Fan-out runtime/type-only/tests : ${domain.coupling.runtimeFanOut}/${domain.coupling.typeOnlyFanOut}/${domain.coupling.testFanOut}`, "");
  }
  if (index.functionalDomains.items.length > displayedFunctionalDomains.length) {
    lines.push(`_Vue Markdown limitée aux ${displayedFunctionalDomains.length} domaines les plus actifs sur ${index.functionalDomains.items.length} ; utiliser \`npm run report:quality-index -- --query --domain=<id>\` pour consulter un domaine spécifique._`, "");
  }
  lines.push("## Limites conservées", "", ...index.limitations.map((limitation) => `- ${limitation}`), "");
  lines.push("## Densité de texte UI", "", `- État de revue : **${index.audits.uiDensity.state}**`, `- Composants mesurés : **${index.audits.uiDensity.componentsMeasured ?? "NOT_MEASURED"}**`, `- Caractères statiques : **${index.audits.uiDensity.staticTextCharacters ?? "NOT_MEASURED"}**`, `- Signaux heuristiques : **${index.audits.uiDensity.reviewSignals ?? "NOT_MEASURED"}**`, `- Contenus dynamiques/conditionnels non mesurés : **${index.audits.uiDensity.dynamicOrConditionalLocations ?? "NOT_MEASURED"}**`, "", "Cette mesure statique ne prouve pas la densité visuelle et ne modifie aucune gate historique.", "");
  return `${lines.join("\n")}\n`;
}
