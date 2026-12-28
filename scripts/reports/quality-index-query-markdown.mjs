function formatRelationsSummary(relations) {
  if (!relations) return "—";
  if (relations.state === "NOT_MEASURED") return "NOT_MEASURED";
  const deps = relations.dependencies.slice(0, 2).map((d) => d.path).join(", ");
  const cons = relations.consumers.slice(0, 2).map((c) => c.path).join(", ");
  return `deps=${relations.dependencies.length}${deps ? ` (${deps})` : ""}; cons=${relations.consumers.length}${cons ? ` (${cons})` : ""}`;
}

function findingRow(item, withRelations) {
  const location = `\`${item.file}\`${item.line ? `:L${item.line}` : ""}`;
  const columns = [
    `\`${item.id}\``, item.priority, item.severity, item.policyImpact, item.baselineStatus,
    item.disposition, item.category, location, item.function ?? "—", item.status, item.origin,
  ];
  if (withRelations) columns.push(formatRelationsSummary(item.relations));
  return `| ${columns.join(" | ")} |`;
}

function findingHeader(withRelations) {
  const columns = ["ID", "Priorité", "Gravité mesurée", "Impact politique", "Baseline", "Disposition", "Catégorie", "Fichier", "Fonction", "Statut", "Origine"];
  if (withRelations) columns.push("Relations");
  return [`| ${columns.join(" | ")} |`, `| ${columns.map(() => "---").join(" | ")} |`];
}

function appendMetadata(lines, result) {
  const { provenance, pagination, filters, view } = result;
  const metadata = result.metadata ?? result.measurement;
  const activeFilters = Object.entries(filters)
    .filter(([, value]) => value !== null && value !== false)
    .map(([key, value]) => `${key}=${value}`)
    .join(", ") || "aucun";
  lines.push(
    `# Quality Index Query — vue \`${view}\``,
    "",
    `- SHA audité : \`${provenance.auditedHead ?? "inconnu"}\` | runId : \`${provenance.runId ?? "inconnu"}\` | provenance : **${provenance.sourceProvenance ?? "inconnu"}**`,
    `- Filtres : ${activeFilters}`,
    `- Résultats : **${pagination.returnedCount}** affichés sur **${pagination.totalMatched}** correspondances (page **${pagination.page}/${pagination.totalPages}**, limite **${pagination.limit}**)`,
    `- Complétude de page : **${pagination.exhaustive ? "EXHAUSTIVE" : "PAGINATED_TRUNCATED"}**`,
  );
  if (!metadata) return;
  const statusLabel = metadata.measurementStatus ?? metadata.state ?? metadata.availability ?? "NOT_MEASURED";
  const availSuffix = metadata.availability && metadata.availability !== statusLabel
    ? ` | disponibilité : **${metadata.availability}**`
    : "";
  lines.push(`- État de mesure de la vue : **${statusLabel}**${metadata.reason ? ` (${metadata.reason})` : ""}${availSuffix}`);
}

function appendFindingGroups(lines, grouping) {
  if (!grouping) return;
  lines.push(
    `## Regroupement par ${grouping.by} (toutes les correspondances : ${grouping.totalMatched})`,
    "",
    "| Valeur | Findings |",
    "| --- | ---: |",
  );
  for (const group of grouping.groups) lines.push(`| ${group.value} | ${group.count} |`);
  lines.push("");
}

function appendResultItems(lines, result) {
  const { items, view, filters } = result;
  if (items.length === 0) {
    lines.push("_Aucun élément correspondant aux filtres._");
    return;
  }
  if (view !== "findings") {
    lines.push("```json", JSON.stringify(items, null, 2), "```");
    return;
  }
  appendFindingGroups(lines, result.grouping);
  const withRelations = Boolean(filters.withRelations);
  lines.push(...findingHeader(withRelations));
  for (const item of items) lines.push(findingRow(item, withRelations));
}

function appendPagination(lines, pagination) {
  if (!pagination.truncated) return;
  const summary = `> Résultat paginé (${pagination.returnedCount}/${pagination.totalMatched}) : `
    + "ne pas interpréter cette page comme exhaustive.";
  const nextPage = pagination.hasNextPage
    ? ` Page suivante : \`--page=${pagination.page + 1} --limit=${pagination.limit}\`.`
    : "";
  lines.push("", `${summary}${nextPage}`);
}

export function formatQualityIndexQueryMarkdown(result) {
  const lines = [];
  appendMetadata(lines, result);
  lines.push("");
  appendResultItems(lines, result);
  appendPagination(lines, result.pagination);
  return `${lines.join("\n")}\n`;
}
