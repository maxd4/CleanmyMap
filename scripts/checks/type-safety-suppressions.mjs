import { listFunctionMetadata } from "./complexity-policy.mjs";

export function functionForLine(functions, line) {
  const matches = functions.filter((candidate) => candidate.line === line
    || (candidate.functionStartLine <= line && candidate.functionEndLine >= line));
  matches.sort((left, right) => (left.functionEndLine - left.functionStartLine)
    - (right.functionEndLine - right.functionStartLine));
  return matches[0] ?? null;
}

export function findingStatus(file) {
  if (file.fixture) return "FIXTURE";
  if (!file.tracked) return "NEW_CANDIDATE_UNVERIFIED";
  return file.gitStatus ? "NEW_CANDIDATE_UNVERIFIED" : "HISTORICAL";
}

function suppressionReason(text) {
  const normalized = text.trim();
  if (!normalized) return null;
  for (let index = 0; index < normalized.length; index += 1) {
    const isMarker = normalized[index] === ":" || normalized[index] === "-" && normalized[index + 1] === "-";
    if (!isMarker || index > 0 && !/\s/u.test(normalized[index - 1])) continue;
    const marker = normalized[index] === ":" ? ":" : "--";
    const reason = normalized.slice(index + marker.length).trim();
    if (reason) return `${marker} ${reason}`;
  }
  return null;
}

function suppressionFamily(kind, directive, rules, suppressionRules) {
  if (kind !== "eslint-suppression") return "TYPE_SAFETY";
  const asyncRules = [...suppressionRules].filter((ruleId) => rules[ruleId]?.family === "ASYNC_SAFETY");
  const typeRules = [...suppressionRules].filter((ruleId) => rules[ruleId]?.family === "TYPE_SAFETY");
  const hasAsyncRule = asyncRules.some((ruleId) => directive.includes(ruleId));
  const hasTypeRule = typeRules.some((ruleId) => directive.includes(ruleId));
  return hasAsyncRule && !hasTypeRule ? "ASYNC_SAFETY" : "TYPE_SAFETY";
}

export function suppressionFindings(file, { rules, suppressionRules }) {
  const findings = [];
  const exceptions = [];
  const lines = file.source.split(/\r?\n/);
  const patterns = [
    { regex: /@ts-(ignore|nocheck|expect-error)\b([^\n]*)/g, kind: "typescript-suppression" },
    { regex: new RegExp(["eslint", "-", "disable", "(?:-next-line|-line)?", "\\b([^\\n]*)"].join(""), "g"), kind: "eslint-suppression" },
  ];
  for (const { regex, kind } of patterns) {
    for (const [lineIndex, line] of lines.entries()) {
      regex.lastIndex = 0;
      let match;
      while ((match = regex.exec(line)) !== null) {
        const directive = match[0];
        if (kind === "eslint-suppression" && ![...suppressionRules].some((ruleId) => directive.includes(ruleId))) continue;
        const reasonText = kind === "typescript-suppression" ? match[2] : match[1];
        const reason = suppressionReason(reasonText ?? "");
        const lineNumber = lineIndex + 1;
        const column = match.index + 1;
        const item = {
          family: suppressionFamily(kind, directive, rules, suppressionRules),
          category: "suppression",
          ruleId: kind === "typescript-suppression" ? `typescript/${directive.match(/@ts-([\w-]+)/)?.[1] ?? "unknown"}` : "eslint/suppression",
          file: file.path,
          line: lineNumber,
          column,
          message: reason ? `Suppression documentée: ${directive}` : `Suppression sans justification locale: ${directive}`,
          severity: reason ? "informational" : "warning",
          status: findingStatus(file),
          provenance: "textual-suppression-inventory",
          effectiveCoverage: "TEXTUAL_SUPPRESSION_INVENTORY",
          functionIdentity: functionForLine(listFunctionMetadata(file.path, file.source), lineNumber)?.functionIdentity ?? null,
          documentedException: Boolean(reason),
        };
        if (reason) exceptions.push({ ...item, reason });
        else findings.push(item);
      }
    }
  }
  return { findings, exceptions };
}
