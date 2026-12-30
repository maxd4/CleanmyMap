export const SCOPE_INTEGRITY_TOOLS = Object.freeze([
  "coverage",
  "duplication",
  "naming",
  "import-graph-cycles",
  "complexity-maintainability",
  "structure",
  "knip",
  "test-selection-sql",
  "type-safety",
  "workspace-lint",
]);

export const BLIND_SPOT_CODES = Object.freeze({
  EXECUTABLE_UNCOVERED_BY_ANY_TOOL: "EXECUTABLE_UNCOVERED_BY_ANY_TOOL",
  RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA: "RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA",
  TEST_HELPER_CLASSIFIED_AS_RUNTIME: "TEST_HELPER_CLASSIFIED_AS_RUNTIME",
  FORGOTTEN_EXTENSION: "FORGOTTEN_EXTENSION",
  CONTRADICTORY_EXCLUSION: "CONTRADICTORY_EXCLUSION",
  INCOMPATIBLE_MULTI_CATEGORY_SELECTION: "INCOMPATIBLE_MULTI_CATEGORY_SELECTION",
  CONFIG_INVENTORY_DRIFT: "CONFIG_INVENTORY_DRIFT",
  UNCOVERED_NEW_FILE: "UNCOVERED_NEW_FILE",
  OBSOLETE_REFERENCE_OR_ENTRYPOINT: "OBSOLETE_REFERENCE_OR_ENTRYPOINT",
});

export const SUPPORTED_SCOPES = new Set(["web", "mobile", "node", "python", "sql", "all"]);
export const SOURCE_CONTENT_INSPECT_RE = /\.(?:[cm]?[jt]sx?)$/i;
export const MAINTAINABILITY_EXT_RE = /\.(?:cjs|mjs|js|jsx|ts|tsx)$/;
export const IMPORT_GRAPH_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;
export const IMPORT_GRAPH_ROOTS = Object.freeze(["apps/web/src", "apps/mobile", "scripts", "e2e"]);
export const COMPLEXITY_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;
export const COMPLEXITY_ROOTS = Object.freeze(["apps/web/src", "apps/mobile", "scripts"]);
export const STRUCTURE_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;
export const STRUCTURE_ROOTS = Object.freeze(["apps/web/src", "apps/mobile", "scripts"]);
export const IGNORED_TREE_SEGMENTS = new Set([
  "node_modules", ".git", ".next", ".expo", ".turbo", "dist", "build",
  "coverage", ".venv", "venv", "__pycache__", ".pytest_cache", "artifacts", "vendor",
]);
