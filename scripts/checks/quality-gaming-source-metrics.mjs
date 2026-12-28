import ts from "typescript";

function ignoredSourceRanges(sourceFile) {
  const ignored = [];
  const semicolons = [];
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.JSX, sourceFile.text);
  let token = scanner.scan();
  while (token !== ts.SyntaxKind.EndOfFileToken) {
    const start = scanner.getTokenPos();
    const end = scanner.getTextPos();
    if ([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead,
      ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail, ts.SyntaxKind.SingleLineCommentTrivia,
      ts.SyntaxKind.MultiLineCommentTrivia].includes(token)) ignored.push([start, end]);
    else if (token === ts.SyntaxKind.SemicolonToken) semicolons.push(start);
    token = scanner.scan();
  }
  const visit = (node) => {
    if (ts.isJsxText(node)) ignored.push([node.getStart(sourceFile), node.end]);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { ignored, semicolons };
}

function countCodeSemicolons(lines, sourceFile, ignored, semicolons) {
  for (const position of semicolons) {
    if (ignored.some(([start, end]) => position >= start && position < end)) continue;
    lines[sourceFile.getLineAndCharacterOfPosition(position).line].semicolons += 1;
  }
}

function subtractIgnoredSourceText(lines, sourceFile, ignored) {
  for (const [start, end] of ignored) {
    const first = sourceFile.getLineAndCharacterOfPosition(start).line;
    const last = sourceFile.getLineAndCharacterOfPosition(Math.max(start, end - 1)).line;
    for (let line = first; line <= last; line += 1) {
      const lineStart = sourceFile.getPositionOfLineAndCharacter(line, 0);
      const lineEnd = lineStart + lines[line].codeChars;
      lines[line].codeChars -= Math.max(0, Math.min(end, lineEnd) - Math.max(start, lineStart));
    }
  }
}

export function measureSourceLineMetrics(sourceFile) {
  const lines = sourceFile.text.split(/\r?\n/).map((text) => ({ codeChars: text.length, semicolons: 0 }));
  const { ignored, semicolons } = ignoredSourceRanges(sourceFile);
  countCodeSemicolons(lines, sourceFile, ignored, semicolons);
  subtractIgnoredSourceText(lines, sourceFile, ignored);
  return lines;
}
