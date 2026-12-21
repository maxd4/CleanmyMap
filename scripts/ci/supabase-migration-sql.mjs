import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const MUTATION_PATTERN = /\b(?:insert\s+into|update\s+(?:[a-z0-9_]+\.)?[a-z0-9_]+|delete\s+from|truncate\b|select\s+setval\s*\()/i;
const DESTRUCTIVE_PATTERN = /^(?:delete\s+from|truncate\b|drop\s+(?:table|column|schema)\b)/i;

function dollarQuoteAt(sql, index) {
  const match = sql.slice(index).match(/^\$[a-zA-Z_][a-zA-Z0-9_]*\$|^\$\$/);
  return match?.[0] ?? "";
}

// Skip a single- or double-quoted SQL token using doubled quote escapes.
// Return -1 for an unterminated token so callers can apply their own error policy.
export function sqlQuotedTokenEnd(sql, start) {
  const quote = sql[start];
  if (quote !== "'" && quote !== '"') return -1;
  for (let index = start + 1; index < sql.length; index += 1) {
    if (sql[index] !== quote) continue;
    if (sql[index + 1] === quote) index += 1;
    else return index + 1;
  }
  return -1;
}

export function splitSqlStatements(sql) {
  const statements = [];
  let start = 0;
  let quote = "";
  let dollarQuote = "";
  let lineComment = false;
  let blockComment = false;
  let blockDepth = 0;
  let escaped = false;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];
    if (lineComment) {
      if (character === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === "/" && next === "*") {
        blockDepth += 1;
        index += 1;
      } else if (character === "*" && next === "/") {
        blockDepth -= 1;
        index += 1;
        if (blockDepth === 0) blockComment = false;
      }
      continue;
    }
    if (dollarQuote) {
      if (sql.startsWith(dollarQuote, index)) {
        index += dollarQuote.length - 1;
        dollarQuote = "";
      }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\" && quote === "'") escaped = true;
      else if (character === quote) {
        if (sql[index + 1] === quote) index += 1;
        else quote = "";
      }
      continue;
    }
    if (character === "-" && next === "-") {
      lineComment = true;
      index += 1;
    } else if (character === "/" && next === "*") {
      blockComment = true;
      blockDepth = 1;
      index += 1;
    } else if (character === "'" || character === '"') {
      quote = character;
    } else {
      const delimiter = dollarQuoteAt(sql, index);
      if (delimiter) {
        dollarQuote = delimiter;
        index += delimiter.length - 1;
      } else if (character === ";") {
        if (sql.slice(start, index).trim()) statements.push(sql.slice(start, index).trim());
        start = index + 1;
      }
    }
  }
  if (sql.slice(start).trim()) statements.push(sql.slice(start).trim());
  return statements;
}

export function stripSqlComments(sql) {
  let output = "";
  let quote = "";
  let dollarQuote = "";
  let lineComment = false;
  let blockDepth = 0;
  let escaped = false;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];
    if (lineComment) {
      if (character === "\n") { lineComment = false; output += "\n"; }
      else output += " ";
      continue;
    }
    if (blockDepth > 0) {
      if (character === "/" && next === "*") { blockDepth += 1; output += "  "; index += 1; }
      else if (character === "*" && next === "/") { blockDepth -= 1; output += "  "; index += 1; }
      else output += character === "\n" ? "\n" : " ";
      continue;
    }
    if (quote) {
      output += character;
      if (escaped) escaped = false;
      else if (character === "\\" && quote === "'") escaped = true;
      else if (character === quote) {
        if (sql[index + 1] === quote) { output += quote; index += 1; }
        else quote = "";
      }
      continue;
    }
    if (dollarQuote) {
      if (sql.startsWith(dollarQuote, index)) {
        output += dollarQuote;
        index += dollarQuote.length - 1;
        dollarQuote = "";
      } else if (character === "-" && next === "-") { lineComment = true; output += "  "; index += 1; }
      else if (character === "/" && next === "*") { blockDepth = 1; output += "  "; index += 1; }
      else if (character === "'" || character === '"') { quote = character; output += character; }
      else output += character;
      continue;
    }
    if (character === "-" && next === "-") { lineComment = true; output += "  "; index += 1; }
    else if (character === "/" && next === "*") { blockDepth = 1; output += "  "; index += 1; }
    else if (character === "'" || character === '"') { quote = character; output += character; }
    else {
      const delimiter = dollarQuoteAt(sql, index);
      if (delimiter) { dollarQuote = delimiter; output += delimiter; index += delimiter.length - 1; }
      else output += character;
    }
  }
  return output;
}

function functionStatement(statement) {
  return /^create\s+(?:or\s+replace\s+)?(?:function|procedure)\b/i.test(statement);
}

function functionBodyMutation(statement) {
  return functionStatement(statement) && MUTATION_PATTERN.test(statement);
}

function topLevelMutation(statement) {
  return /^(?:insert\s+into|update\s+(?:[a-z0-9_]+\.)?[a-z0-9_]+|delete\s+from|truncate\b|select\s+setval\s*\()/i.test(statement)
    || (/^do\b/i.test(statement) && MUTATION_PATTERN.test(statement));
}

function containsDynamicSqlExecution(statement) {
  if (/^\s*(?:do\b|create\s+(?:or\s+replace\s+)?(?:function|procedure)\b)/i.test(statement)) {
    return /\bexecute\s+(?!on\b)/i.test(statement);
  }
  return /\bexecute\s+(?:format\s*\(|replace\s*\(|['"]|\()/i.test(statement);
}

function declaredDollarQuotedText(statement, variable) {
  const declaration = new RegExp(`\\b${variable}\\s+constant\\s+text\\s*:=\\s*\\$([a-z_][a-z0-9_]*)\\$([\\s\\S]*?)\\$\\1\\$`, "i");
  return statement.match(declaration)?.[2] ?? null;
}

function replacesAuthorizationGuardDynamically(statement) {
  const replacement = statement.match(/\bexecute\s+replace\s*\(\s*(?<definition>[a-z_][a-z0-9_]*)\s*,\s*(?<oldGuard>[a-z_][a-z0-9_]*)\s*,\s*(?<newGuard>[a-z_][a-z0-9_]*)\s*\)/i);
  if (!replacement) return false;
  const { definition, oldGuard, newGuard } = replacement.groups;
  if (!new RegExp(`\\b${definition}\\s*:=\\s*pg_get_functiondef\\s*\\(`, "i").test(statement)) return false;
  const oldText = declaredDollarQuotedText(statement, oldGuard);
  const newText = declaredDollarQuotedText(statement, newGuard);
  const authorizationPredicate = /(?:auth\.(?:role|uid)\s*\(|current_setting\s*\(\s*['"]request\.jwt\.claim(?:\.role)?['"])/i;
  return Boolean(oldText && newText && oldText !== newText
    && authorizationPredicate.test(oldText) && authorizationPredicate.test(newText));
}

const approvalManifest = JSON.parse(readFileSync(new URL("./supabase-migration-approvals.json", import.meta.url), "utf8"));
if (approvalManifest.version !== 1 || !Array.isArray(approvalManifest.approvals)) {
  throw new Error("Supabase migration approval manifest has an unsupported schema.");
}
export const reviewedMigrationApprovals = Object.freeze(approvalManifest.approvals.map((entry) => Object.freeze(entry)));

function reviewedMigrationApproval(sql, migration) {
  const approval = reviewedMigrationApprovals.find((entry) => entry.id === migration?.id
    && entry.path?.endsWith(`/${migration?.file}`)
    && entry.kind === "BOUNDED_IDEMPOTENT_BACKFILL"
    && typeof entry.justification === "string" && entry.justification.trim().length > 0
    && Array.isArray(entry.proofs) && entry.proofs.length > 0
    && entry.proofs.every((proof) => typeof proof.path === "string" && /^[0-9a-f]{64}$/i.test(proof.sha256)));
  if (!approval) return null;
  const normalizedSql = String(sql).replace(/\r\n/g, "\n");
  const digest = createHash("sha256").update(normalizedSql).digest("hex");
  return digest === approval.sha256 ? approval : null;
}

export function classifyMigrationSql(sql = "", migration = null) {
  const statements = splitSqlStatements(stripSqlComments(sql));
  let dataMutation = false;
  let destructive = false;
  let embeddedDml = false;
  let reviewRequired = false;
  let authorizationChanges = false;
  const classifications = [];

  for (const statement of statements) {
    if (containsDynamicSqlExecution(statement)) {
      if (replacesAuthorizationGuardDynamically(statement)) {
        authorizationChanges = true;
        classifications.push("DYNAMIC_AUTHORIZATION");
      } else {
        reviewRequired = true;
        classifications.push("REVIEW_REQUIRED");
      }
    }
    if (functionStatement(statement)) {
      if (functionBodyMutation(statement)) {
        embeddedDml = true;
        classifications.push("FUNCTION_BODY_DML");
      }
      continue;
    }
    if (topLevelMutation(statement)) {
      dataMutation = true;
      destructive ||= DESTRUCTIVE_PATTERN.test(statement);
      classifications.push("EXECUTED_DML");
      continue;
    }
    if (DESTRUCTIVE_PATTERN.test(statement)) {
      destructive = true;
      classifications.push("DESTRUCTIVE_DDL");
    }
  }

  const approvedBackfill = dataMutation && !destructive && !reviewRequired
    ? reviewedMigrationApproval(sql, migration)
    : null;
  return {
    dataMutation: dataMutation && !approvedBackfill,
    destructive,
    embeddedDml,
    reviewRequired,
    authorizationChanges,
    ...(approvedBackfill ? { reviewedDataMutation: approvedBackfill.id, approval: approvedBackfill } : {}),
    classification: [...new Set(classifications)],
  };
}

function qualifiedObjectName(match) {
  return `public.${match[1].toLowerCase()}`;
}

function functionNames(sql, keyword) {
  const names = [];
  const pattern = new RegExp(`\\b${keyword}\\s+(?:if\\s+exists\\s+)?(?:public\\.)?([a-z_][a-z0-9_]*)`, "gi");
  for (const match of sql.matchAll(pattern)) names.push(qualifiedObjectName(match));
  return [...new Set(names)];
}

export function findSqlContractCompatibilityIssues(sql = "", applicationSource = "") {
  const dropped = functionNames(sql, "drop\\s+(?:function|procedure)");
  const created = new Set(functionNames(sql, "create\\s+(?:or\\s+replace\\s+)?(?:function|procedure)"));
  const issues = [];
  for (const name of dropped.filter((candidate) => !created.has(candidate))) {
    const shortName = name.slice("public.".length);
    const rpcPattern = new RegExp(`\\.rpc\\(\\s*[\\"']${shortName}[\\"']`, "i");
    if (rpcPattern.test(applicationSource)) issues.push({ contract: name, consumer: "rpc" });
  }
  return issues;
}
