export function buildTypedFinding(file, message, functions, rules, findingStatus, functionForLine) {
  const functionMetadata = functionForLine(functions, message.line ?? 1);
  const rule = rules[message.ruleId];
  return {
    family: rule?.family ?? (message.ruleId?.includes("promise") ? "ASYNC_SAFETY" : "TYPE_SAFETY"),
    category: message.ruleId?.includes("promise") ? "promise-misuse" : "unsafe-type-operation",
    ruleId: message.ruleId,
    file: file.path,
    functionIdentity: functionMetadata?.functionIdentity ?? null,
    function: functionMetadata?.name ?? null,
    line: message.line ?? null,
    column: message.column ?? null,
    endLine: message.endLine ?? null,
    endColumn: message.endColumn ?? null,
    functionStartLine: functionMetadata?.functionStartLine ?? null,
    functionEndLine: functionMetadata?.functionEndLine ?? null,
    message: message.message,
    severity: message.severity === 2 ? "error" : "warning",
    status: findingStatus(file),
    provenance: "typescript-eslint-typed-lint",
    effectiveCoverage: "TYPED",
  };
}
