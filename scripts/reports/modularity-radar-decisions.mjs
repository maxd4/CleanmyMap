import { EMPTY_HUMAN_DECISIONS, HUMAN_BEGIN, HUMAN_END, HUMAN_FIELDS, LEGACY_MODULARITY_PLAN_PATH, MODULARITY_DECISIONS_PATH, SUMMARY_OWNED_FIELDS } from "./modularity-radar-config.mjs";

function splitTableRow(line) {
  if (!line.startsWith("|") || !line.endsWith("|")) return [];
  return line.slice(1, -1).split("|").map((cell) => cell.trim());
}

export function extractHumanDecisions(markdown) {
  const start = markdown.indexOf(HUMAN_BEGIN);
  const end = markdown.indexOf(HUMAN_END);
  if (start >= 0 && end > start) return markdown.slice(start + HUMAN_BEGIN.length, end).trim();

  const legacyStart = markdown.indexOf("## Décisions déjà prises");
  if (legacyStart < 0) return "_Aucune décision humaine enregistrée._";
  const after = markdown.slice(legacyStart);
  const nextHeading = after.indexOf("\n## ", 4);
  return (nextHeading >= 0 ? after.slice(0, nextHeading) : after).trim();
}


function canonicalRegistryError(reason) {
  return new Error("Registre canonique des décisions illisible (" + MODULARITY_DECISIONS_PATH + "): " + reason);
}

function canonicalMarkerBlock(markdown) {
  if (typeof markdown !== "string" || markdown.trim() === "") {
    throw canonicalRegistryError("contenu vide");
  }

  const begin = markdown.indexOf(HUMAN_BEGIN);
  const end = markdown.indexOf(HUMAN_END);
  if (begin < 0) throw canonicalRegistryError("marqueur de début manquant");
  if (end < 0) throw canonicalRegistryError("marqueur de fin manquant");
  if (markdown.lastIndexOf(HUMAN_BEGIN) !== begin) throw canonicalRegistryError("marqueur de début dupliqué");
  if (markdown.lastIndexOf(HUMAN_END) !== end) throw canonicalRegistryError("marqueur de fin dupliqué");
  if (end <= begin) throw canonicalRegistryError("ordre des marqueurs incohérent");

  const block = markdown.slice(begin + HUMAN_BEGIN.length, end).trim();
  if (!block || block === EMPTY_HUMAN_DECISIONS) throw canonicalRegistryError("registre vide");
  return block;
}

function parseCanonicalSummary(humanBlock) {
  const expectedHeader = ["PATH", "ARCHITECTURE_DECISION", "PRIORITY", "DEPENDENCY_OR_BLOCKER", "NEXT_TRIGGER"];
  const lines = humanBlock.split(/\r?\n/);
  const headerIndexes = lines.flatMap((line, index) => JSON.stringify(splitTableRow(line)) === JSON.stringify(expectedHeader) ? [index] : []);
  if (headerIndexes.length !== 1) throw canonicalRegistryError("tableau récapitulatif absent ou dupliqué");

  const headerIndex = headerIndexes[0];
  if (lines.slice(0, headerIndex).some((line) => line.trim() !== "")) {
    throw canonicalRegistryError("contenu inattendu avant le tableau récapitulatif");
  }
  const summarySeparator = splitTableRow(lines[headerIndex + 1] ?? "");
  if (summarySeparator.length !== expectedHeader.length || !summarySeparator.every((cell) => /^:?-{3,}:?$/.test(cell))) {
    throw canonicalRegistryError("séparateur du tableau récapitulatif manquant ou invalide");
  }

  const firstDetailIndex = lines.findIndex((line, index) => index > headerIndex + 1 && /^#### \x60[^\x60]+\x60\s*$/.test(line));
  const summaryLines = lines.slice(headerIndex + 2, firstDetailIndex >= 0 ? firstDetailIndex : lines.length);
  const entries = [];
  const files = new Set();
  for (const line of summaryLines) {
    if (line.trim() === "" || line.trim() === "### Décisions établies — grille détaillée") continue;
    const cells = splitTableRow(line);
    if (cells.length !== expectedHeader.length || cells.some((cell) => cell === "")) {
      throw canonicalRegistryError("entrée récapitulative invalide: " + line);
    }
    if (!/^\x60[^\x60]+\x60$/.test(cells[0])) throw canonicalRegistryError("chemin récapitulatif invalide: " + cells[0]);
    const file = cells[0].slice(1, -1);
    if (files.has(file)) throw canonicalRegistryError("chemin dupliqué dans le résumé: " + file);
    files.add(file);
    entries.push({ file, decision: cells[1], priority: cells[2], dependency: cells[3], nextTrigger: cells[4] });
  }
  if (entries.length === 0) throw canonicalRegistryError("aucune décision dans le tableau récapitulatif");
  return entries;
}

function parseCanonicalDetailFields(lines, file) {
  const headers = lines.flatMap((line, index) => JSON.stringify(splitTableRow(line)) === JSON.stringify(["Champ", "Valeur"]) ? [index] : []);
  if (headers.length !== 1) throw canonicalRegistryError("tableau détaillé absent ou dupliqué: " + file);
  const headerIndex = headers[0];
  const separator = splitTableRow(lines[headerIndex + 1] ?? "");
  if (separator.length !== 2 || !separator.every((cell) => /^:?-{3,}:?$/.test(cell))) {
    throw canonicalRegistryError("séparateur du tableau détaillé invalide: " + file);
  }
  const fields = new Map();
  for (const line of lines.slice(headerIndex + 2)) {
    if (line.trim() === "") continue;
    const cells = splitTableRow(line);
    if (cells.length !== 2 || cells[0] === "") throw canonicalRegistryError("champ détaillé invalide pour " + file + ": " + line);
    if (fields.has(cells[0])) throw canonicalRegistryError("champ détaillé dupliqué pour " + file + ": " + cells[0]);
    fields.set(cells[0], cells[1]);
  }
  return fields;
}

function validateCanonicalDetailFields(fields, file) {
  for (const field of HUMAN_FIELDS) {
    if (!SUMMARY_OWNED_FIELDS.has(field) && !fields.has(field)) {
      throw canonicalRegistryError("champ détaillé manquant pour " + file + ": " + field);
    }
  }
  for (const field of SUMMARY_OWNED_FIELDS) {
    if (fields.has(field) && !fields.get(field)) {
      throw canonicalRegistryError("champ décisionnel détaillé vide pour " + file + ": " + field);
    }
  }
}

function parseCanonicalDetails(humanBlock) {
  const headings = [...humanBlock.matchAll(/^#### \x60([^\x60]+)\x60\s*$/gm)];
  if (headings.length === 0) throw canonicalRegistryError("fiches détaillées absentes");
  const details = new Map();
  for (let index = 0; index < headings.length; index += 1) {
    const file = headings[index][1];
    if (details.has(file)) throw canonicalRegistryError("fiche détaillée dupliquée: " + file);
    const start = headings[index].index + headings[index][0].length;
    const end = headings[index + 1]?.index ?? humanBlock.length;
    const fields = parseCanonicalDetailFields(humanBlock.slice(start, end).split(/\r?\n/), file);
    validateCanonicalDetailFields(fields, file);
    details.set(file, fields);
  }
  return details;
}

function parseCanonicalRegistry(markdown) {
  const humanBlock = canonicalMarkerBlock(markdown);
  const summaries = parseCanonicalSummary(humanBlock);
  const details = parseCanonicalDetails(humanBlock);
  const summaryFiles = new Set(summaries.map((entry) => entry.file));
  for (const file of summaryFiles) {
    if (!details.has(file)) throw canonicalRegistryError("fiche détaillée absente pour " + file);
  }
  for (const file of details.keys()) {
    if (!summaryFiles.has(file)) throw canonicalRegistryError("fiche détaillée sans résumé: " + file);
  }
  for (const summary of summaries) {
    const fields = details.get(summary.file);
    const comparisons = {
      ARCHITECTURE_DECISION: summary.decision,
      PRIORITY: summary.priority,
      DEPENDENCY_OR_BLOCKER: summary.dependency,
      NEXT_TRIGGER: summary.nextTrigger,
    };
    for (const [field, expected] of Object.entries(comparisons)) {
      if (fields.has(field) && fields.get(field) !== expected) {
        throw canonicalRegistryError("incohérence résumé/détail pour " + summary.file + ": " + field);
      }
    }
  }
  const decisions = parseHumanDecisions(humanBlock);
  if (decisions.length !== summaries.length) throw canonicalRegistryError("nombre de décisions incohérent après analyse");
  return decisions;
}

export function readHumanDecisionsFromView(view, { requireRegistry = false } = {}) {
  if (view.isFile(MODULARITY_DECISIONS_PATH)) {
    let markdown;
    try {
      markdown = view.readText(MODULARITY_DECISIONS_PATH);
    } catch (error) {
      throw canonicalRegistryError("lecture impossible: " + (error?.message ?? String(error)));
    }
    return {
      sourcePath: MODULARITY_DECISIONS_PATH,
      legacy: false,
      markdown,
      decisions: parseCanonicalRegistry(markdown),
    };
  }

  const legacyMarkdown = view.isFile(LEGACY_MODULARITY_PLAN_PATH)
    ? view.readText(LEGACY_MODULARITY_PLAN_PATH)
    : "";
  const legacyBlock = extractHumanDecisions(legacyMarkdown);
  const pointsToSeparateRegistry = legacyMarkdown.includes("modularity-decisions.md");
  if (requireRegistry || pointsToSeparateRegistry) {
    throw new Error(`Registre canonique des décisions absent: ${MODULARITY_DECISIONS_PATH}`);
  }

  return {
    sourcePath: LEGACY_MODULARITY_PLAN_PATH,
    legacy: true,
    markdown: legacyBlock,
    decisions: parseHumanDecisions(legacyBlock),
  };
}

export function parseDecisionSummary(humanBlock) {
  const canonicalHeader = ["PATH", "ARCHITECTURE_DECISION", "PRIORITY", "DEPENDENCY_OR_BLOCKER", "NEXT_TRIGGER"];
  const isCanonicalSummary = humanBlock.split(/\r?\n/)
    .some((line) => JSON.stringify(splitTableRow(line)) === JSON.stringify(canonicalHeader));
  const entries = [];
  for (const line of humanBlock.split(/\r?\n/)) {
    const cells = splitTableRow(line);
    if (cells.length !== 5 || cells[0] === "PATH" || /^-+$/.test(cells[0])) continue;
    const [file, decision, priority, fourth, fifth] = cells;
    if (!file || !decision || !priority || file.startsWith("_") || file.startsWith("###")) continue;
    if (decision === "DECISION" || decision === "ARCHITECTURE_DECISION") continue;
    const isCanonical = isCanonicalSummary || cells[3] === "DEPENDENCY_OR_BLOCKER";
    entries.push({
      file: file.replaceAll("`", ""),
      decision,
      priority,
      dependency: isCanonical ? fourth : fifth,
      nextTrigger: isCanonical ? fifth : "",
    });
  }
  return entries;
}

function parseHumanDetailTables(humanBlock) {
  const details = new Map();
  const headings = [...humanBlock.matchAll(/^#### `([^`]+)`\s*$/gm)];
  for (let index = 0; index < headings.length; index += 1) {
    const file = headings[index][1];
    const start = headings[index].index + headings[index][0].length;
    const end = headings[index + 1]?.index ?? humanBlock.length;
    const fields = {};
    for (const line of humanBlock.slice(start, end).split(/\r?\n/)) {
      const cells = splitTableRow(line);
      if (cells.length !== 2 || cells[0] === "Champ" || /^-+$/.test(cells[0])) continue;
      const field = cells[0];
      if (HUMAN_FIELDS.includes(field)) fields[field] = cells[1];
    }
    details.set(file, fields);
  }
  return details;
}

export function parseHumanDecisions(humanBlock) {
  const summaries = parseDecisionSummary(humanBlock);
  const details = parseHumanDetailTables(humanBlock);
  const files = new Set([...summaries.map((entry) => entry.file), ...details.keys()]);
  return [...files].map((file) => {
    const summary = summaries.find((entry) => entry.file === file) ?? {};
    const detail = details.get(file) ?? {};
    return {
      file,
      ARCHITECTURE_DECISION: detail.ARCHITECTURE_DECISION ?? summary.decision ?? "REVIEW_REQUIRED",
      PRIORITY: detail.PRIORITY ?? summary.priority ?? "NONE",
      DEPENDENCY_OR_BLOCKER: detail.DEPENDENCY_OR_BLOCKER ?? summary.dependency ?? "",
      NEXT_TRIGGER: detail.NEXT_TRIGGER ?? summary.nextTrigger ?? "",
      ...Object.fromEntries(HUMAN_FIELDS
        .filter((field) => !["ARCHITECTURE_DECISION", "PRIORITY", "DEPENDENCY_OR_BLOCKER", "NEXT_TRIGGER"].includes(field))
        .map((field) => [field, detail[field] ?? ""])),
    };
  });
}
