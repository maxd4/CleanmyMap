function readTopHeavyScope(text, name) {
  const expression = name === "TOP_HEAVY_SCAN_ROOTS"
    ? new RegExp(`export const ${name} = Object\\.freeze\\((\\[[^\\]]*\\])\\);`)
    : new RegExp(`export const ${name} = new Set\\((\\[[^\\]]*\\])\\);`);
  const match = text.match(expression);
  if (!match) return null;
  try {
    const values = JSON.parse(match[1]);
    return Array.isArray(values) && values.every((value) => typeof value === "string") ? values : null;
  } catch {
    return null;
  }
}

function hasScopeOnlyAppend(beforeText, afterText, name) {
  const before = readTopHeavyScope(beforeText, name);
  const after = readTopHeavyScope(afterText, name);
  return Boolean(before && after && after.length >= before.length
    && before.every((value, index) => after[index] === value));
}

function withoutTopHeavyScopeDeclarations(text) {
  return text
    .replace(/export const TOP_HEAVY_SCAN_ROOTS = Object\.freeze\(\[[^\]]*\]\);/, "TOP_HEAVY_SCAN_ROOTS = <scope>;")
    .replace(/export const HEAVY_FILE_EXTENSIONS = new Set\(\[[^\]]*\]\);/, "HEAVY_FILE_EXTENSIONS = <scope>;");
}

export function isAppendOnlyTopHeavyScopeExpansion(record) {
  if (record.path !== "scripts/checks/top-heavy-measurement.mjs") return false;
  const rootBefore = readTopHeavyScope(record.beforeText, "TOP_HEAVY_SCAN_ROOTS");
  const rootAfter = readTopHeavyScope(record.afterText, "TOP_HEAVY_SCAN_ROOTS");
  const extensionBefore = readTopHeavyScope(record.beforeText, "HEAVY_FILE_EXTENSIONS");
  const extensionAfter = readTopHeavyScope(record.afterText, "HEAVY_FILE_EXTENSIONS");
  if (!rootBefore || !rootAfter || !extensionBefore || !extensionAfter) return false;
  const expanded = rootBefore.length < rootAfter.length || extensionBefore.length < extensionAfter.length;
  return expanded
    && hasScopeOnlyAppend(record.beforeText, record.afterText, "TOP_HEAVY_SCAN_ROOTS")
    && hasScopeOnlyAppend(record.beforeText, record.afterText, "HEAVY_FILE_EXTENSIONS")
    && withoutTopHeavyScopeDeclarations(record.beforeText) === withoutTopHeavyScopeDeclarations(record.afterText);
}
