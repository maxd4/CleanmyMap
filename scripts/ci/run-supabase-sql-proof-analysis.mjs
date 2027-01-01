import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { classifyProofFailure } from "./run-supabase-sql-proof-process.mjs";
import { CONTRACT_MARKERS, MULTISESSION_PROOFS, repositoryRoot, pgtapDirectory, applicationContractDirectory, e2eContractDirectory } from "./run-supabase-sql-proof-config.mjs";

export function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/");
}

export function inventorySqlProofs(root = repositoryRoot) {
  const pgtapFiles = readdirSync(resolve(root, pgtapDirectory), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".pgtap.sql"))
    .map((entry) => normalizePath(`${pgtapDirectory}/${entry.name}`))
    .sort((left, right) => left.localeCompare(right));
  const applicationContracts = listFilesFromRoot(root, applicationContractDirectory, ".sql")
    .filter((filePath) => !filePath.endsWith(".pgtap.sql"));
  const e2eContracts = listFilesFromRoot(root, e2eContractDirectory, ".sql");
  const multisession = [
    ...listFilesFromRoot(root, pgtapDirectory, ".mjs").filter((filePath) =>
      filePath.endsWith("-concurrency.mjs") || filePath.endsWith("-concurrency.test.mjs")),
    ...listFilesFromRoot(root, e2eContractDirectory, ".mjs")
      .filter((filePath) => filePath.endsWith("-concurrency.mjs") || filePath.endsWith("security-02-two-sessions.mjs")),
  ].sort((left, right) => left.localeCompare(right));

  const unregistered = [
    ...applicationContracts,
    ...e2eContracts,
  ].filter((filePath) => !CONTRACT_MARKERS.has(filePath));
  const unregisteredMultisession = multisession.filter((filePath) => !MULTISESSION_PROOFS.has(filePath));

  return {
    pgtap: pgtapFiles,
    contracts: [...applicationContracts, ...e2eContracts].sort((left, right) => left.localeCompare(right)),
    multisession,
    unregistered: [...unregistered, ...unregisteredMultisession].sort((left, right) => left.localeCompare(right)),
  };
}

function listFilesFromRoot(root, relativeDirectory, extension) {
  return readdirSync(resolve(root, relativeDirectory), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => normalizePath(`${relativeDirectory}/${entry.name}`))
    .sort((left, right) => left.localeCompare(right));
}

export function extractPlan(sql) {
  const match = sql.match(/\bselect\s+plan\(\s*(\d+)\s*\)/i);
  return match ? Number(match[1]) : null;
}

function parseSummaryCounter(output, label) {
  const matches = [...output.matchAll(new RegExp(`(?:\\b${label}\\s*=\\s*(\\d+)\\b|\\b(\\d+)\\s+${label}\\b)`, "gi"))]
    .map((match) => Number(match[1] ?? match[2]));
  if (matches.length > 1) {
    throw new Error(`pg_prove summary is ambiguous: duplicate ${label} counter`);
  }
  if (matches.length === 0 && new RegExp(`\\b${label}\\b`, "i").test(output)) {
    throw new Error(`pg_prove summary is incomplete: ${label} counter has no numeric value`);
  }
  return matches[0] ?? null;
}

const publicEvidenceForbiddenTerm = /\b(?:authorization|cookie|set-cookie|bearer|storageState|access_token|refresh_token|session(?:_?id|_?token)?|clerk(?:_?session)?|supabase(?:_?service)?_?role)\b/gi;

export function sanitizePublicEvidenceText(value) {
  return String(value ?? "").replace(publicEvidenceForbiddenTerm, "<redacted-term>");
}

export function proofPhase(value) {
  const phase = String(value ?? "").match(/\b(?:PROOF_PHASE|PERSONAL_AI_PHASE)=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return phase ? { phase } : {};
}

export function proofLocation(value) {
  const text = String(value ?? "");
  const internalPosition = text.match(/\bINTERNAL\s+POSITION\s*:\s*(\d+)\b/i)?.[1];
  const position = internalPosition ? undefined : text.match(/\bPOSITION\s*:\s*(\d+)\b/i)?.[1];
  const sourceLine = text.match(/(?:^|\n)psql:[^\r\n:]+:(\d+):\s*(?:ERROR|FATAL|PANIC):/i)?.[1];
  const line = text.match(/^\s*LINE\s+(\d+)\s*:/im)?.[1];
  const functionContext = text.match(/\bPL\/pgSQL function\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*)\s*\([^\r\n)]*\)\s+line\s+(\d+)\b/i);
  return {
    ...(position ? { position: Number(position) } : {}),
    ...(internalPosition ? { internalPosition: Number(internalPosition) } : {}),
    ...(line ? { line: Number(line) } : {}),
    ...(sourceLine ? { sourceLine: Number(sourceLine) } : {}),
    ...(functionContext ? { contextRoutine: functionContext[1].toLowerCase(), functionLine: Number(functionContext[2]) } : {}),
  };
}

export function proofMissingFunction(value) {
  const name = String(value ?? "").match(/\bfunction\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*\s*\([^\r\n)]{0,120}\))\s+does not exist/i)?.[1];
  return name ? { missingFunction: name.replace(/\s+/g, " ").trim().toLowerCase() } : {};
}

export function mergeSqlProofDiagnosticFailure(primaryFailure, diagnosticResult) {
  if (proofMissingFunction(diagnosticResult?.output).missingFunction === "plan(integer)") return primaryFailure;
  const diagnosticFailure = {
    ...classifyProofFailure(diagnosticResult),
    ...proofPhase(diagnosticResult?.output),
    ...proofMissingFunction(diagnosticResult?.output),
    ...proofLocation(diagnosticResult?.output),
  };
  const merged = { ...diagnosticFailure, ...primaryFailure };
  for (const [key, value] of Object.entries(diagnosticFailure)) {
    if (merged[key] === null || merged[key] === undefined || merged[key] === "UNPROVEN" || merged[key] === "UNKNOWN") {
      merged[key] = value;
    }
  }
  return merged;
}

export function pgTapFailureAssertions(value) {
  const numbers = [...String(value ?? "").matchAll(/^\s*not ok\s+(\d+)\b/gim)]
    .map((match) => Number(match[1]))
    .filter((number) => Number.isSafeInteger(number) && number > 0);
  return numbers.length > 0 ? { failedAssertions: numbers.slice(0, 20) } : {};
}

export function proofConstraint(value) {
  const constraint = String(value ?? "").match(/\bPROOF_CONSTRAINT=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return constraint ? { constraint } : {};
}

export function proofErrorCode(value) {
  const errorCode = String(value ?? "").match(/\bPROOF_ERROR_CODE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return errorCode ? { errorCode } : {};
}

export function proofRoutine(value) {
  const routine = String(value ?? "").match(/\bPROOF_ROUTINE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return routine ? { routine } : {};
}

export function proofExpectedErrorAssertion(value) {
  return /\bPROOF_EXPECTED_ERROR_ASSERTION=1\b/i.test(String(value ?? ""))
    ? { expectedErrorAssertion: true }
    : {};
}

function safeComparisonValue(value) {
  const text = String(value ?? "").trim();
  if (/^(?:null|true|false)$/i.test(text)) return text.toLowerCase();
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && text.length <= 48) return text;
  if (text.startsWith("'") || text.startsWith('"')) return "<redacted:string>";
  if (text.startsWith("{") || text.startsWith("[")) return "<redacted:structured>";
  return text === "" ? "<empty>" : "<redacted:value>";
}

export function proofComparisonValues(value) {
  const text = String(value ?? "");
  const lines = text.split(/\r?\n/u);
  const comparisons = [];
  for (let index = 0; index < lines.length; index += 1) {
    const actual = lines[index].match(/^\s*#\s*have:\s*(.*?)\s*$/i)?.[1];
    if (actual === undefined) continue;
    const expected = lines.slice(index + 1).find((line) => /^\s*#\s*want:/i.test(line))?.match(/^\s*#\s*want:\s*(.*?)\s*$/i)?.[1];
    if (expected !== undefined) comparisons.push({ actual: safeComparisonValue(actual), expected: safeComparisonValue(expected) });
  }
  if (comparisons.length === 0) return {};
  return {
    actual: comparisons[0].actual,
    expected: comparisons[0].expected,
    comparisons: comparisons.slice(0, 20),
  };
}

export function sanitizeProofFailureExcerpt(output) {
  const lines = String(output ?? "")
    .split(/\r?\n/u)
    .map((line) => line.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const safeLines = lines.map((line) => {
    const phase = line.match(/\b(?:PROOF_PHASE|PERSONAL_AI_PHASE)=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const sqlstate = line.match(/\b(?:SQLSTATE|SQL\s+state)\s*[:=]?\s*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase()
      ?? line.match(/\b(?:ERROR|FATAL|PANIC):\s*([0-9A-Z]{5}):/i)?.[1]?.toUpperCase();
    const constraint = line.match(/\bPROOF_CONSTRAINT=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const errorCode = line.match(/\bPROOF_ERROR_CODE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const routine = line.match(/\bPROOF_ROUTINE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const missingFunction = line.match(/\bfunction\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*\s*\([^\r\n)]{0,120}\))\s+does not exist/i)?.[1]?.replace(/\s+/g, " ").trim().toLowerCase();
    const internalPosition = line.match(/\bINTERNAL\s+POSITION\s*:\s*(\d+)\b/i)?.[1];
    const position = internalPosition ? undefined : line.match(/\bPOSITION\s*:\s*(\d+)\b/i)?.[1];
    const sourceLine = line.match(/^\s*LINE\s+(\d+)\s*:/i)?.[1];
    const fileLine = line.match(/\bpsql:[^\s:]+:(\d+):\s*(?:ERROR|FATAL|PANIC):/i)?.[1];
    const functionContext = line.match(/\bPL\/pgSQL function\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*)\s*\([^\r\n)]*\)\s+line\s+(\d+)\b/i);
    const location = internalPosition
      ? ` INTERNAL_POSITION=${internalPosition}`
      : position
        ? ` POSITION=${position}`
        : functionContext
          ? ` ROUTINE=${functionContext[1].toLowerCase()} FUNCTION_LINE=${functionContext[2]}`
          : sourceLine
            ? ` LINE=${sourceLine}`
            : "";
    const expectedErrorAssertion = /\bPROOF_EXPECTED_ERROR_ASSERTION=1\b/i.test(line);
    if (phase && sqlstate && expectedErrorAssertion) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_EXPECTED_ERROR_ASSERTION=1${location}`;
    if (sqlstate && missingFunction) return `SQLSTATE=${sqlstate} MISSING_FUNCTION=${missingFunction}${fileLine ? ` SOURCE_LINE=${fileLine}` : location}`;
    if (phase && sqlstate && constraint && errorCode && routine) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_CONSTRAINT=${constraint} PROOF_ERROR_CODE=${errorCode} PROOF_ROUTINE=${routine}${location}`;
    if (phase && sqlstate && constraint) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_CONSTRAINT=${constraint}${location}`;
    if (phase && sqlstate && errorCode) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_ERROR_CODE=${errorCode}${location}`;
    if (phase && sqlstate) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate}${location}`;
    if (phase) return `PROOF_PHASE=${phase}${location}`;
    if (sqlstate && internalPosition) return `SQLSTATE=${sqlstate} INTERNAL_POSITION=${internalPosition}`;
    if (sqlstate && position) return `SQLSTATE=${sqlstate} POSITION=${position}`;
    if (sqlstate) return `SQLSTATE=${sqlstate}`;
    if (internalPosition) return `INTERNAL_POSITION=${internalPosition}`;
    if (position) return `POSITION=${position}`;
    if (functionContext) return `ROUTINE=${functionContext[1].toLowerCase()} FUNCTION_LINE=${functionContext[2]}`;
    if (sourceLine) return `LINE=${sourceLine}`;
    const assertion = line.match(/^\s*not ok\s+(\d+)\b/i);
    if (assertion) return `not ok ${assertion[1]}`;
    const counts = line.match(/\bFiles\s*=\s*(\d+)\s*,\s*Tests\s*=\s*(\d+)/i);
    if (counts) return `Files=${counts[1]}, Tests=${counts[2]}`;
    const result = line.match(/\bResult\s*:\s*(PASS|FAIL)\b/i);
    if (result) return `Result: ${result[1].toUpperCase()}`;
    if (/test count mismatch/i.test(line)) return "TEST_COUNT_MISMATCH";
    if (/\bbail out!/i.test(line)) return "Bail out!";
    if (/\bpermission denied\b/i.test(line)) return "permission denied";
    const territorialPhase = line.match(/\bTERRITORIAL_PHASE=([A-Z0-9_-]{1,40})\b/i);
    if (territorialPhase) return `TERRITORIAL_PHASE=${territorialPhase[1]}`;
    if (/\b(?:ERROR|FATAL|PANIC):/i.test(line)) return "ERROR (details withheld)";
    if (/\b(?:timeout|timed out|connection refused|could not connect)\b/i.test(line)) return "PROCESS OR CONNECTION FAILURE";
    if (/\b(?:invalid|violates|duplicate key|does not exist)\b/i.test(line)) return "DATABASE REJECTION (details withheld)";
    return null;
  }).filter(Boolean);
  return [...new Set(safeLines)].slice(0, 12).join(" | ").slice(0, 1200) || "unavailable";
}

function parsePgProveSummary(output, expectedPlan) {
  const filesMatches = [...output.matchAll(/\bFiles\s*=\s*(\d+)\b/gi)];
  const testsMatches = [...output.matchAll(/\bTests\s*=\s*(\d+)\b/gi)];
  const resultMatches = [...output.matchAll(/\bResult\s*:\s*(PASS|FAIL)\b/gi)];

  if (filesMatches.length === 0 || testsMatches.length === 0 || resultMatches.length === 0) {
    throw new Error("pg_prove summary is incomplete: expected exactly one Files, Tests and Result field");
  }
  if (filesMatches.length !== 1 || testsMatches.length !== 1 || resultMatches.length !== 1) {
    throw new Error("pg_prove summary is ambiguous: duplicate Files, Tests or Result fields");
  }

  const files = Number(filesMatches[0][1]);
  const tests = Number(testsMatches[0][1]);
  const result = resultMatches[0][1].toUpperCase();
  const counterLines = String(output).split(/\r?\n/u).filter((line) =>
    /\b(?:Files|Tests)\s*=|\bResult\s*:|\b(?:Failed|Ignored|Todo|Skipped)\s*=|\b\d+\s+(?:Failed|Ignored|Todo|Skipped)\b/i.test(line),
  );
  const summaryCounters = counterLines.join("\n");
  const failed = parseSummaryCounter(summaryCounters, "Failed");
  const ignored = parseSummaryCounter(summaryCounters, "Ignored");
  const todo = parseSummaryCounter(summaryCounters, "Todo");
  const skipped = parseSummaryCounter(summaryCounters, "Skipped");

  if (result !== "PASS") throw new Error(`pg_prove reported Result: ${result}`);
  if ((failed ?? 0) !== 0) {
    throw new Error("pg_prove summary reports failed tests");
  }
  if ((ignored ?? 0) !== 0 || (todo ?? 0) !== 0 || (skipped ?? 0) !== 0) {
    throw new Error("pg_prove summary does not prove that every planned assertion was executed and passed");
  }
  if (/\bnot ok\b/i.test(output)) throw new Error("pg_prove summary contains a failing TAP assertion");
  if (files !== 1) throw new Error(`pg_prove summary expected one file, received ${files}`);
  if (tests !== expectedPlan) throw new Error(`pg_prove summary test count mismatch: expected ${expectedPlan}, received ${tests}`);

  return {
    expectedPlan,
    actualPlan: null,
    planned: expectedPlan,
    executed: tests,
    passed: tests,
    failures: 0,
    files,
    tests,
    failed,
    ignored,
    todo,
    skipped,
    verificationMode: "pg-prove-summary",
  };
}

function isHorizontalWhitespace(character) {
  return character === " " || character === "\t";
}

function trimHorizontalStart(value) {
  let start = 0;
  while (start < value.length && isHorizontalWhitespace(value[start])) start += 1;
  return value.slice(start);
}

function trimHorizontal(value) {
  const trimmed = trimHorizontalStart(value);
  let end = trimmed.length;
  while (end > 0 && isHorizontalWhitespace(trimmed[end - 1])) end -= 1;
  return trimmed.slice(0, end);
}

export function parsePlanLine(line) {
  const trimmed = trimHorizontal(line);
  if (!trimmed.startsWith("1..")) return null;
  const digits = trimmed.slice(3);
  if (!digits || [...digits].some((character) => character < "0" || character > "9")) return null;
  return Number(digits);
}

function parseAssertionLine(line) {
  const trimmed = trimHorizontalStart(line);
  const lower = trimmed.toLowerCase();
  let status;
  let cursor;
  if (lower.startsWith("not ok")) {
    status = "not ok";
    cursor = 6;
  } else if (lower.startsWith("ok")) {
    status = "ok";
    cursor = 2;
  } else {
    return null;
  }
  if (!isHorizontalWhitespace(trimmed[cursor])) return null;
  while (cursor < trimmed.length && isHorizontalWhitespace(trimmed[cursor])) cursor += 1;
  const numberStart = cursor;
  while (cursor < trimmed.length && trimmed[cursor] >= "0" && trimmed[cursor] <= "9") cursor += 1;
  if (cursor === numberStart) return null;
  const next = trimmed[cursor];
  if (next && /[A-Za-z0-9_]/u.test(next)) return null;
  const description = trimmed.slice(cursor);
  const directive = description.match(/(?:^|\s)#\s*(skip|todo)(?:\s|$)/i);
  return { status, number: Number(trimmed.slice(numberStart, cursor)), directive: directive?.[1].toUpperCase() ?? null };
}

function hasBailOut(lines) {
  return lines.some((line) => {
    const trimmed = trimHorizontalStart(line);
    if (trimmed.slice(0, 9).toLowerCase() !== "bail out!") return false;
    const next = trimmed[9];
    return next === undefined || isHorizontalWhitespace(next);
  });
}

export function parsePgTapOutput(output, expectedPlan) {
  if (expectedPlan === null) throw new Error("pgTAP source has no explicit plan() assertion");

  const lines = String(output ?? "").split(/\r?\n/u);
  if (hasBailOut(lines)) {
    throw new Error("pgTAP output contains a Bail out! interruption");
  }

  const planMatches = lines.map(parsePlanLine).filter((plan) => plan !== null);
  if (planMatches.length > 1) throw new Error("pgTAP output contains multiple plans");
  const assertions = lines.map(parseAssertionLine).filter((assertion) => assertion !== null);
  const hasSummaryFields = /\b(?:Files|Tests)\s*=|\bResult\s*:/i.test(output);

  if (assertions.length === 0 && hasSummaryFields) {
    if (planMatches.length > 0) throw new Error("pgTAP output contains an incomplete TAP stream alongside a pg_prove summary");
    return parsePgProveSummary(output, expectedPlan);
  }
  if (assertions.length === 0) throw new Error("pgTAP output contains neither a complete TAP stream nor a pg_prove summary");

  const failures = assertions.filter((assertion) => assertion.status === "not ok").length;
  const passed = assertions.filter((assertion) => assertion.status === "ok").length;
  const actualPlan = planMatches.length === 1 ? planMatches[0] : null;
  if (actualPlan !== expectedPlan) throw new Error(`pgTAP output plan mismatch: expected ${expectedPlan}, received ${actualPlan ?? "missing"}`);
  const duplicateOrOutOfRange = assertions.find((assertion, index) => assertion.number !== index + 1 || assertion.number < 1 || assertion.number > expectedPlan);
  if (duplicateOrOutOfRange) {
    throw new Error(`pgTAP output assertion numbering is incomplete or inconsistent at assertion ${duplicateOrOutOfRange.number}`);
  }
  const directive = assertions.find((assertion) => assertion.directive !== null);
  if (directive) {
    throw new Error(`pgTAP output contains a ${directive.directive} assertion that was not executed`);
  }
  if (failures > 0) throw new Error(`pgTAP output contains ${failures} failing assertion(s)`);
  if (passed !== expectedPlan) throw new Error(`pgTAP output is incomplete: expected ${expectedPlan} passing assertions, received ${passed}`);

  if (hasSummaryFields) {
    const summary = parsePgProveSummary(output, expectedPlan);
    if (summary.executed !== assertions.length || summary.passed !== passed) {
      throw new Error(`pgTAP and pg_prove assertion counts disagree: TAP=${passed}, summary=${summary.passed}`);
    }
  }

  return { expectedPlan, actualPlan, planned: expectedPlan, executed: assertions.length, passed, failures, verificationMode: "tap-detailed" };
}

export function validateSqlContractMarkerPlacement(sql, marker) {
  const markerPosition = sql.indexOf(marker);
  const lastAssertionPosition = Math.max(
    sql.toLowerCase().lastIndexOf("raise exception"),
    sql.toLowerCase().lastIndexOf("assert"),
  );
  if (markerPosition < 0) throw new Error("SQL contract completion marker is absent from the source");
  if (markerPosition < lastAssertionPosition) throw new Error("SQL contract completion marker precedes a later assertion");
  return true;
}
