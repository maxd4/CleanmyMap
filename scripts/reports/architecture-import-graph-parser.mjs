import ts from "typescript";

function parseImportKind(node) {
  const clause = node.importClause;
  if (!clause) return "runtime";
  if (clause.isTypeOnly) return "type-only";
  if (!clause.name && clause.namedBindings?.kind === ts.SyntaxKind.NamedImports && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((element) => element.isTypeOnly)) {
    return "type-only";
  }
  return "runtime";
}

function parseExportKind(node) {
  if (node.isTypeOnly) return "type-only";
  const clause = node.exportClause;
  if (clause && ts.isNamedExports(clause) && clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly)) {
    return "type-only";
  }
  return "runtime";
}

function moduleSpecifierText(node) {
  return node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier) ? node.moduleSpecifier.text : null;
}

export function parseImports(filePath, source) {
  const scriptKind = filePath.endsWith(".tsx") || filePath.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKind);
  const imports = [];
  function add(node, specifier, kind, form) {
    if (!specifier) return;
    const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    imports.push({ specifier, kind, form, line: position.line + 1 });
  }
  function visit(node) {
    if (ts.isImportDeclaration(node)) add(node, moduleSpecifierText(node), parseImportKind(node), "import");
    else if (ts.isExportDeclaration(node)) add(node, moduleSpecifierText(node), parseExportKind(node), "export");
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) add(node, moduleSpecifierText(node.moduleReference), "runtime", "import-equals");
    else if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node, node.arguments[0].text, "runtime", "dynamic-import");
      else if (ts.isIdentifier(node.expression) && node.expression.text === "require") add(node, node.arguments[0].text, "runtime", "require");
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return imports;
}
