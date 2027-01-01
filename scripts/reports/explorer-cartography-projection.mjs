import path from "node:path";
import { pathToFileURL } from "node:url";

export function validateExplorerCartographyRecord(record) {
  if (record === null || typeof record !== "object" || Array.isArray(record)) return false;
  if (record.editorialDecision !== "APPROVED") return false;
  if (record.visibility !== "PUBLIC" || record.ambiguous !== false) return false;
  if ([record.pageId, record.title].some((value) => typeof value !== "string" || !value.trim())) return false;
  if (
    typeof record.route !== "string" ||
    !record.route.startsWith("/") ||
    record.route.startsWith("//") ||
    record.route.includes("\\") ||
    /\s/u.test(record.route)
  ) return false;
  return Array.isArray(record.relations) && record.relations.every((relation) =>
    relation !== null && typeof relation === "object" && !Array.isArray(relation) &&
    [relation.targetPageId, relation.type].every((value) => typeof value === "string" && Boolean(value.trim())),
  );
}
export function createExplorerCartographyPublicProjection(records) {
  if (!Array.isArray(records)) throw new TypeError("Cartography inventory must be an array");
  const candidates = records.filter(validateExplorerCartographyRecord);
  const pageIdCounts = new Map();
  for (const { pageId } of candidates) pageIdCounts.set(pageId, (pageIdCounts.get(pageId) ?? 0) + 1);
  const approved = candidates.filter(({ pageId }) => pageIdCounts.get(pageId) === 1);
  const pageIds = new Set(approved.map(({ pageId }) => pageId));

  return approved
    .map(({ pageId, title, route, relations }) => ({
      pageId,
      title,
      route,
      relations: relations
        .filter(({ targetPageId }) => pageIds.has(targetPageId))
        .map(({ targetPageId, type }) => ({ targetPageId, type })),
    }))
    .sort((a, b) => a.pageId.localeCompare(b.pageId, "en"));
}

export function serializeExplorerCartographyPublicProjection(records) {
  return `${JSON.stringify(createExplorerCartographyPublicProjection(records), null, 2)}\n`;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const inputArgument = process.argv.slice(2).find((argument) => argument.startsWith("--input="));
  if (!inputArgument) {
    process.stderr.write("Usage: node scripts/reports/explorer-cartography-projection.mjs --input=<json-file>\n");
    process.exitCode = 2;
  } else {
    const { readFile } = await import("node:fs/promises");
    const inputPath = inputArgument.slice("--input=".length);
    const inventory = JSON.parse(await readFile(inputPath, "utf8"));
    process.stdout.write(serializeExplorerCartographyPublicProjection(inventory));
  }
}
