import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_INPUT_PATH = "artifacts/audits/over-fragmentation-calibrated.json";
const DEFAULT_RULE = "SINGLE_USE_TRIVIAL_HELPER";
const SUPPORTED_RULES = new Set([DEFAULT_RULE, "SINGLE_USE_SMALL_EXTRACTION"]);

const CATEGORY_PATTERNS = [
  ["anonymous", [/^<anonymous/]],
  ["react_component_or_render", [/^(?:render|[A-Z][A-Za-z0-9]*$)/]],
  ["format_label_display", [/^(?:format|label|describe|title|heading|caption|summary|text|badge|plural|humanize|display)/i, /(?:Label|Text|Title|Format|Message|Copy|Hint|Suffix|Prefix|Class|ClassName|Style|Color|Icon)$/]],
  ["parse_normalize_coerce", [/^(?:parse|normalize|coerce|sanitize|trim|clean|slug|escape|unescape|decode|encode|extract|split|join|strip|round|clamp|to[A-Z]|as[A-Z]|safe[A-Z])/i]],
  ["build_create_map_to", [/^(?:build|create|make|map|project|serialize|deserialize|hydrate|prepare|compose|merge|clone|pick|omit|from[A-Z])/i]],
  ["get_read_load_fetch", [/^(?:get|read|load|fetch|find|lookup|select|list|count|sum|avg|min|max|filter|sort|group|index|collect|query)/i]],
  ["assert_ensure_require_throw", [/^(?:assert|ensure|require|throw|reject|fail|check|verify)/i]],
  ["resolve_compute_calc", [/^(?:resolve|compute|calc|calculate|derive|estimate|evaluate|score|compare|match|detect|classify|infer|choose)/i]],
  ["event_action_mutation", [
    /^(?:set|reset|clear|update|add|remove|delete|insert|upsert|save|write|store|send|emit|log|record|track|notify|apply|handle)/i,
    /^(?:submit|confirm|cancel|close|open|toggle|focus|scroll|start|stop|run|exec|execute|process|sync|refresh|reload|invalidate|cleanup|dispose|abort|retry)/i,
  ]],
];

function matchesNamePatterns(name, patterns) {
  for (const pattern of patterns) if (pattern.test(name)) return true;
  return false;
}

function classifyFinding(item) {
  for (const [category, matches] of CATEGORY_PATTERNS) {
    if (category === "react_component_or_render" && !item.file.endsWith(".tsx")) continue;
    if (matchesNamePatterns(item.function, matches)) return category;
  }
  return "other_named";
}

function analyzeSingleUseHelpers(report, { rule = DEFAULT_RULE } = {}) {
  if (!SUPPORTED_RULES.has(rule)) throw new Error(`Unsupported single-use rule: ${rule}`);
  if (!report || !Array.isArray(report.findings)) {
    throw new TypeError("Over-fragmentation report must contain a findings array.");
  }

  const items = report.findings.filter(
    (finding) => !finding.status && finding.rule === rule,
  );
  const byInstructionCount = {};
  const byCognitiveComplexity = {};
  const byDirectory = {};
  const byFile = {};
  const categoryCounts = {
    anonymous: 0,
    react_component_or_render: 0,
    format_label_display: 0,
    parse_normalize_coerce: 0,
    build_create_map_to: 0,
    get_read_load_fetch: 0,
    assert_ensure_require_throw: 0,
    resolve_compute_calc: 0,
    event_action_mutation: 0,
    other_named: 0,
  };
  const oneStatementDirectCalls = [];
  let namedOneStatement = 0;
  let namedTwoOrThreeStatements = 0;

  for (const item of items) {
    byInstructionCount[item.instructionCount] = (byInstructionCount[item.instructionCount] ?? 0) + 1;
    byCognitiveComplexity[item.cognitiveComplexity] =
      (byCognitiveComplexity[item.cognitiveComplexity] ?? 0) + 1;

    const category = classifyFinding(item);
    categoryCounts[category] += 1;

    const directory = item.file.split("/").slice(0, 4).join("/");
    byDirectory[directory] = (byDirectory[directory] ?? 0) + 1;
    byFile[item.file] = (byFile[item.file] ?? 0) + 1;

    if (!item.function.startsWith("<anonymous")) {
      if (item.instructionCount === 1) {
        namedOneStatement += 1;
        if (Array.isArray(item.callChain) && item.callChain.length >= 2) {
          oneStatementDirectCalls.push({
            file: item.file,
            function: item.function,
            target: item.callChain[1],
          });
        }
      } else {
        namedTwoOrThreeStatements += 1;
      }
    }
  }

  return {
    schemaVersion: 1,
    total: items.length,
    byInstructionCount,
    byCognitiveComplexity,
    namedOneStatement,
    namedTwoOrThreeStatements,
    categoryCounts,
    topDirectories: Object.entries(byDirectory)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en"))
      .slice(0, 15)
      .map(([directory, count]) => ({ directory, count })),
    topFiles: Object.entries(byFile)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en"))
      .slice(0, 20)
      .map(([file, count]) => ({ file, count })),
    oneStatementDirectCalls,
  };
}

function parseArgs(argv) {
  let inputPath = DEFAULT_INPUT_PATH;
  let jsonPath = null;
  let rule = DEFAULT_RULE;
  for (const arg of argv) {
    if (arg.startsWith("--input=")) {
      inputPath = arg.slice("--input=".length).trim();
      if (!inputPath) throw new Error("Missing value for --input=");
    } else if (arg.startsWith("--json=")) {
      jsonPath = arg.slice("--json=".length).trim();
      if (!jsonPath) throw new Error("Missing value for --json=");
    } else if (arg.startsWith("--rule=")) {
      rule = arg.slice("--rule=".length).trim();
      if (!SUPPORTED_RULES.has(rule)) throw new Error(`Unsupported --rule=${rule}`);
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }
  return { inputPath, jsonPath, rule };
}

function formatSummary(summary, rule) {
  const lines = [
    `${rule} actifs: ${summary.total}`,
    `1 instruction (nommes): ${summary.namedOneStatement} | 2-3 instructions (nommes): ${summary.namedTwoOrThreeStatements}`,
    "",
    "Categories:",
    ...Object.entries(summary.categoryCounts).map(([key, count]) => `  ${key}: ${count}`),
    "",
    "Top 10 repertoires:",
    ...summary.topDirectories.slice(0, 10).map((entry) => `  ${entry.count} | ${entry.directory}`),
  ];
  return `${lines.join("\n")}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    const { inputPath, jsonPath, rule } = parseArgs(process.argv.slice(2));
    const report = JSON.parse(fs.readFileSync(path.resolve(inputPath), "utf8"));
    const summary = analyzeSingleUseHelpers(report, { rule });
    if (jsonPath) {
      const destination = path.resolve(jsonPath);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
      process.stderr.write(`JSON: ${jsonPath}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    }
    process.stderr.write(formatSummary(summary, rule));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
