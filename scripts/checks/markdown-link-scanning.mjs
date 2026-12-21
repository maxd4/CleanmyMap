export function isHorizontalWhitespace(character) {
  return character === " " || character === "\t";
}

export function scanMarkdownUntil(line, start, delimiter) {
  let position = start;
  while (position < line.length) {
    if (line[position] === delimiter) return { position, recoverAt: -1 };
    if (line[position] === "[") {
      let labelEnd = position + 1;
      while (
        labelEnd < line.length
        && line[labelEnd] !== "]"
        && line[labelEnd] !== delimiter
      ) labelEnd += 1;
      if (labelEnd < line.length && line[labelEnd] === "]" && line[labelEnd + 1] === "(") {
        return { position: line.length, recoverAt: position };
      }
      position = labelEnd;
      continue;
    }
    position += 1;
  }
  return { position: line.length, recoverAt: -1 };
}

export function nextMarkdownLinkStart(line, cursor) {
  while (cursor < line.length) {
    const openBracket = line.indexOf("[", cursor);
    if (openBracket < 0) break;
    const labelScan = scanMarkdownUntil(line, openBracket + 1, "]");
    if (labelScan.recoverAt >= 0) {
      cursor = labelScan.recoverAt;
      continue;
    }
    const labelEnd = labelScan.position;
    if (labelEnd < line.length && line[labelEnd + 1] === "(") return { openBracket, labelEnd };
    cursor = labelEnd < line.length ? labelEnd + 1 : line.length;
  }
  return null;
}
