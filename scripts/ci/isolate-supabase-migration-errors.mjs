export function extractSafePostgresError(output, migrationVersion) {
  const structured = collectStructuredErrorFields(output);
  const sqlstate = structured.sqlstate
    ?? String(output).match(/(?:SQLSTATE|SQL\s+state)\s*[:=]?\s*([0-9A-Z]{5})/iu)?.[1]?.toUpperCase()
    ?? String(output).match(/\bERROR\s*:\s*([0-9A-Z]{5})\s*:/iu)?.[1]?.toUpperCase()
    ?? "unavailable";
  const position = structured.position
    ?? Number(String(output).match(/(?:position|character)\s*[:=]?\s*(\d+)/iu)?.[1] ?? NaN);
  const errorText = [structured.message, String(output)].filter(Boolean).join(" ");
  const typeCandidate = errorText.match(/invalid input syntax for type ([a-z][a-z0-9_ ]*):/iu)?.[1]?.trim().toLowerCase();
  const type = typeCandidate && ALLOWED_TYPES.has(typeCandidate) ? typeCandidate : "unavailable";
  return {
    migrationVersion,
    sqlstate: /^[0-9A-Z]{5}$/u.test(sqlstate) ? sqlstate : "unavailable",
    expectedType: type,
    statementPosition: Number.isSafeInteger(position) && position > 0 ? position : null,
  };
}

export function classifyPrivateFailure(output) {
  const text = String(output ?? "");
  if (/cannot use subquery in check constraint/iu.test(text)) return "POSTGRES_CHECK_CONSTRAINT_SUBQUERY";
  if (/\b0A000\b/iu.test(text)) return "POSTGRES_FEATURE_NOT_SUPPORTED";
  if (/\b22P02\b|invalid input syntax for type/iu.test(text)) return "POSTGRES_INVALID_TEXT_REPRESENTATION";
  if (/\b42501\b|permission denied|insufficient privilege/iu.test(text)) return "LOCAL_DATABASE_PERMISSION";
  if (/\bSQLSTATE\s*[:=]?\s*42/iu.test(text)) return "POSTGRES_SQL_DEPENDENCY_OR_SYNTAX";
  if (/connection refused|could not connect|connection timed out/iu.test(text)) return "LOCAL_DATABASE_CONNECTION";
  if (/unknown flag|unknown command|flag provided but not defined/iu.test(text)) return "SUPABASE_CLI_USAGE";
  if (/error|failed|fatal/iu.test(text)) return "UNCLASSIFIED_COMMAND_FAILURE";
  return "NO_ERROR_TEXT_OBSERVED";
}

export function classifyPrefixReplayAttempt(result) {
  if (result.commandError) return "COMMAND_ERROR";
  if (result.status === 0) return "PASS";
  const diagnostic = extractSafePostgresError(result.output, null);
  if (diagnostic.sqlstate !== "unavailable") return "POSTGRES_FAIL";
  const failureClass = classifyPrivateFailure(result.output);
  if (["LOCAL_DATABASE_CONNECTION", "SUPABASE_CLI_USAGE"].includes(failureClass)) return "COMMAND_ERROR";
  return "UNPROVEN_FAILURE";
}

export function compareMigrationExecutors({ cliStatus, cliError = null, psqlStatus, psqlError = null }) {
  if (!["PASS", "FAIL"].includes(cliStatus) || !["PASS", "FAIL"].includes(psqlStatus)) {
    return { result: "INCONCLUSIVE", divergence: null };
  }
  if (cliStatus === "PASS" && psqlStatus === "PASS") {
    return { result: "MATCH", divergence: null };
  }
  if (cliStatus === "FAIL" && psqlStatus === "FAIL" && (!cliError?.sqlstate || !psqlError?.sqlstate)) {
    return { result: "INCONCLUSIVE", divergence: null };
  }
  if (cliStatus === "FAIL" && psqlStatus === "FAIL" && cliError?.sqlstate && cliError.sqlstate === psqlError?.sqlstate) {
    return { result: "MATCH", divergence: null };
  }
  let divergence = "DIFFERENT_POSTGRES_FAILURES";
  if (cliStatus === "FAIL" && psqlStatus === "PASS") divergence = "CLI_FAILS_PSQL_PASSES";
  else if (cliStatus === "PASS" && psqlStatus === "FAIL") divergence = "CLI_PASSES_PSQL_FAILS";
  return { result: "DIVERGED", divergence };
}

export function buildSupplementalPsqlInvocation(sql, dbContainer) {
  return {
    args: ["exec", "-i", dbContainer, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"],
    input: String(sql ?? ""),
  };
}

function collectStructuredErrorFields(output) {
  const text = String(output ?? "").trim();
  const objects = [];
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object") objects.push(parsed);
  } catch {
    for (const line of text.split(/\r?\n/u)) {
      const jsonStart = line.indexOf("{");
      if (jsonStart < 0) continue;
      try {
        const parsed = JSON.parse(line.slice(jsonStart));
        if (parsed && typeof parsed === "object") objects.push(parsed);
      } catch {
        // Non-JSON CLI progress lines are ignored; only structured fields below are used.
      }
    }
  }
  let fallback = { sqlstate: null, position: null, message: "" };
  for (const rootObject of objects) {
    const fields = { sqlstate: null, position: null, message: "" };
    const visit = (value, depth = 0) => {
    if (!value || typeof value !== "object" || depth > 8) return;
    for (const [key, nested] of Object.entries(value)) {
      if (/^(?:sqlstate|sql_state|sql_state_code|state_code|code)$/iu.test(key) && /^[0-9A-Z]{5}$/iu.test(String(nested ?? ""))) {
        fields.sqlstate ??= String(nested).toUpperCase();
      } else if (/^(?:position|internalposition|internal_position|character_position|statement_position)$/iu.test(key) && Number.isSafeInteger(Number(nested)) && Number(nested) > 0) {
        fields.position ??= Number(nested);
      } else if (/^(?:message|detail|context|hint)$/iu.test(key) && typeof nested === "string") {
        fields.message = `${fields.message} ${nested}`.trim();
      }
      if (nested && typeof nested === "object") visit(nested, depth + 1);
    }
  };
    visit(rootObject);
    if (fields.sqlstate && fields.sqlstate !== "00000") return fields;
    if (!fallback.sqlstate) fallback.sqlstate = fields.sqlstate;
    if (fallback.position === null) fallback.position = fields.position;
    fallback.message = `${fallback.message} ${fields.message}`.trim();
  }
  return fallback;
}

function collectPrivateStatementFields(value, fields, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8) return;
  for (const [key, nested] of Object.entries(value)) {
    if (/^(?:sqlstate|sql_state|sql_state_code|state_code|code)$/iu.test(key) && /^[0-9A-Z]{5}$/iu.test(String(nested ?? ""))) {
      fields.sqlstate ??= String(nested).toUpperCase();
    } else if (/^(?:statement|query)$/iu.test(key) && typeof nested === "string") {
      fields.statements.push(nested);
    } else if (/^(?:statement_position|internal_position|position|character_position)$/iu.test(key) && Number.isSafeInteger(Number(nested)) && Number(nested) > 0) {
      fields.position ??= Number(nested);
    }
    if (nested && typeof nested === "object") collectPrivateStatementFields(nested, fields, depth + 1);
  }
}

export function locatePrivateStatementSourceLine(output, migrationSql, expectedSqlState) {
  const sqlState = String(expectedSqlState ?? "").toUpperCase();
  if (!/^[0-9A-Z]{5}$/u.test(sqlState)) return null;
  const matches = [];
  for (const line of String(output ?? "").split(/\r?\n/u)) {
    const jsonStart = line.indexOf("{");
    if (jsonStart < 0) continue;
    let parsed;
    try {
      parsed = JSON.parse(line.slice(jsonStart));
    } catch {
      continue;
    }
    const fields = { sqlstate: null, statements: [], position: null };
    collectPrivateStatementFields(parsed, fields);
    if (fields.sqlstate !== sqlState) continue;
    for (const statement of fields.statements) {
      const sourceIndex = String(migrationSql ?? "").indexOf(statement);
      if (sourceIndex < 0 || String(migrationSql).indexOf(statement, sourceIndex + 1) >= 0) continue;
      const sourceLine = String(migrationSql).slice(0, sourceIndex).split("\n").length;
      matches.push({ sourceLine, position: fields.position });
    }
  }
  return matches.length === 1 ? matches[0] : null;
}
export const ALLOWED_TYPES = new Set([
  "smallint", "integer", "bigint", "numeric", "real", "double precision", "boolean",
  "character", "character varying", "text", "uuid", "json", "jsonb", "date", "time",
  "timestamp", "timestamp with time zone", "timestamp without time zone", "interval",
  "inet", "cidr", "macaddr", "bytea", "enum", "array",
]);
