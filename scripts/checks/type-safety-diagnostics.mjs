import tseslint from "typescript-eslint";

function parseSourceAst(file) {
  try {
    return tseslint.parser.parseForESLint(file.source, {
      filePath: file.absolutePath ?? file.path,
      loc: true,
      range: true,
      comment: true,
      jsx: /\.tsx$/i.test(file.path),
    }).ast;
  } catch {
    return null;
  }
}

function positionBeforeOrEqual(left, right) {
  if (left.line < right.line) return true;
  if (left.line === right.line && left.column <= right.column) return true;
  return false;
}

function diagnosticPosition(message, end = false) {
  const line = end ? (message.endLine ?? message.line) : message.line;
  const column = end ? (message.endColumn ?? message.column) : message.column;
  return { line: line ?? 1, column: Math.max(0, (column ?? 1) - 1) };
}

function expressionStatementForDiagnostic(ast, message) {
  if (!ast) return null;
  const start = diagnosticPosition(message);
  const end = diagnosticPosition(message, true);
  let matchingStatement = null;
  const visit = (node) => {
    if (!node || typeof node !== "object" || matchingStatement) return;
    if (node.type === "ExpressionStatement"
      && node.loc?.start
      && node.loc?.end
      && positionBeforeOrEqual(node.loc.start, start)
      && positionBeforeOrEqual(end, node.loc.end)) {
      matchingStatement = node;
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "parent") continue;
      if (Array.isArray(value)) {
        for (const child of value) visit(child);
      } else {
        visit(value);
      }
    }
  };
  visit(ast);
  return matchingStatement;
}

function hasExplicitVoidExpression(ast, message) {
  const statement = expressionStatementForDiagnostic(ast, message);
  return statement?.expression?.type === "UnaryExpression"
    && statement.expression.operator === "void";
}

export function documentedFireAndForget(file, message) {
  const line = message.line ?? 1;
  const lines = file.source.split(/\r?\n/);
  const local = [lines[line - 1] ?? "", lines[line - 2] ?? ""].join(" ");
  const ast = parseSourceAst(file);
  return /fire[- ]and[- ]forget\s*(?:--|:)/i.test(local) && hasExplicitVoidExpression(ast, message);
}
