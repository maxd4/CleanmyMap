export const MODULARITY_DECISIONS_PATH = "documentation/architecture/modularity-decisions.md";
export const OUTPUT_PATH = "documentation/architecture/monolith-split-plan.md";
export const LEGACY_MODULARITY_PLAN_PATH = OUTPUT_PATH;
export const HUMAN_BEGIN = "<!-- RADAR:HUMAN_DECISIONS:BEGIN -->";
export const HUMAN_END = "<!-- RADAR:HUMAN_DECISIONS:END -->";
export const EMPTY_HUMAN_DECISIONS = "_Aucune décision humaine enregistrée._";
export const DEFAULT_TOP = 25;
export const SIGNAL_STATES = new Set(["NONE", "PRESENT", "NOT_APPLICABLE", "NOT_MEASURED"]);
export const HUMAN_FIELDS = Object.freeze([
  "RESPONSIBILITIES", "PUBLIC_CONTRACTS", "SIDE_EFFECTS", "MAIN_CONSUMERS", "TEST_BOUNDARY", "COUPLING",
  "NATURAL_EXTRACTION_BOUNDARY", "ARCHITECTURE_DECISION", "RATIONALE", "PRIORITY",
  "DEPENDENCY_OR_BLOCKER", "NEXT_TRIGGER",
]);
export const SUMMARY_OWNED_FIELDS = new Set(["ARCHITECTURE_DECISION", "PRIORITY", "DEPENDENCY_OR_BLOCKER", "NEXT_TRIGGER"]);
export const QUALITY_AUDITS = Object.freeze(["dead-code", "duplication", "top-heavy", "complexity", "cycles"]);
