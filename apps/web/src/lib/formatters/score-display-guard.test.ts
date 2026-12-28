import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE_ROOTS = [
  resolve(__dirname, "../../components"),
  resolve(__dirname, "../../app/(app)"),
];
const LEGACY_SCORE_DISPLAY = /(?:\/\s*100(?!\d)(?!\s*m\b)|\bsur\s+100\b)/i;
const TECHNICAL_SCORE_FORMULA =
  /^\s*const offset = circumference - \(safeValue \/ 100\) \* circumference;\s*$/;
const BUBBLE_ANCHOR_CONVERSION_FILE = resolve(
  __dirname,
  "../../components/sections/rubriques/annuaire/paris-network-3d-bubble.tsx",
);
const BUBBLE_ANCHOR_PERCENT_CONVERSION =
  /^\s*const desired(?:Left|Top) = \(params\.anchorPosition\.(?:left|top)Percent \/ 100\) \* (?:params\.)?container(?:Width|Height);\s*$/;
const AI_COLLECTION_SCENARIO_FILES = [
  "ai-collection-scenario-panel.tsx",
  "ai-collection-scenario-calculations.ts",
  "ai-collection-scenario-form.ts",
].map((file) => resolve(__dirname, `../../components/learn/${file}`));
const PRIVATE_PRICE_CENTS_CONVERSION_FILE = resolve(
  __dirname,
  "../../components/actions/action-declaration/utils/private-price-hydration.ts",
);
const PRIVATE_PRICE_CENTS_CONVERSION =
  /^\s*return \{ status: "paid", euros: String\(body\.amountCents \/ 100\), loadState: "loaded" \};\s*$/;
const AI_COLLECTION_PERCENT_CONVERSION =
  /(?:buttTreatmentFraction|percent|recyclePercent|treatmentPercent|yieldPercent|0\), 0\)|typeof parsed === "number" && parsed <= 100 \? parsed)\s*\/\s*100\b/;
const AI_COLLECTION_RECYCLE_SHARE_CONVERSION =
  /^\s*const recycleShare = \(share \* recyclePercent\) \/ 100;\s*$/;
const AI_COLLECTION_DECLARED_SHARE_CONVERSION = /^\s*\) \/ 100;\s*$/;
const AI_COLLECTION_CALCULATIONS_FILE = resolve(
  __dirname,
  "../../components/learn/ai-collection-scenario-calculations.ts",
);
const THEORETICAL_RELEVANCE_CARD = resolve(
  __dirname,
  "../../components/sections/rubriques/route/components/route-pollution-relevance-card.tsx",
);
const AUTHORIZED_THEORETICAL_INDEX = [
  {
    file: THEORETICAL_RELEVANCE_CARD,
    pattern: /(?:Indice conservé pour audit|Index retained for audit).*\/\s*100(?!\d)/i,
  },
  {
    file: THEORETICAL_RELEVANCE_CARD,
    pattern: /Number\.isInteger\(score\) \? score : score\.toFixed\(2\)\} \/ 100/,
  },
  {
    file: THEORETICAL_RELEVANCE_CARD,
    pattern: /bestAttempt\.score \?\? "—"\} \/ 100 · \{fr \? "insuffisant" : "insufficient"\}/,
  },
  {
    file: resolve(
      __dirname,
      "../../components/sections/rubriques/route/components/route-alternative-comparison.tsx",
    ),
    pattern: /Number\.isInteger\(score\) \? score : score\.toFixed\(1\)\} \/ 100/,
  },
  {
    file: resolve(
      __dirname,
      "../../components/sections/rubriques/route/components/route-map-risk-layer.tsx",
    ),
    pattern: /(?:opacity: 0\.3 \+ \(Math\.max\(0, Math\.min\(100, value\)\) \/ 100\) \* 0\.55|heatmapCategoryLabel\(category, fr\).*Math\.round\(value\).*\/\s*100)/,
  },
];

function isAuthorizedTheoreticalIndex(file: string, line: string): boolean {
  return AUTHORIZED_THEORETICAL_INDEX.some((entry) => entry.file === file && entry.pattern.test(line));
}

function isForbiddenLegacyScoreLine(file: string, line: string): boolean {
  if (!LEGACY_SCORE_DISPLAY.test(line)) {
    return false;
  }
  if (TECHNICAL_SCORE_FORMULA.test(line)) {
    return false;
  }
  if (
    file === BUBBLE_ANCHOR_CONVERSION_FILE &&
    BUBBLE_ANCHOR_PERCENT_CONVERSION.test(line)
  ) {
    return false;
  }
  if (
    AI_COLLECTION_SCENARIO_FILES.includes(file) &&
    (AI_COLLECTION_PERCENT_CONVERSION.test(line) ||
      (file === AI_COLLECTION_CALCULATIONS_FILE &&
        (AI_COLLECTION_RECYCLE_SHARE_CONVERSION.test(line) ||
          AI_COLLECTION_DECLARED_SHARE_CONVERSION.test(line))))
  ) {
    return false;
  }
  if (
    file === PRIVATE_PRICE_CENTS_CONVERSION_FILE &&
    PRIVATE_PRICE_CENTS_CONVERSION.test(line)
  ) {
    return false;
  }
  return !isAuthorizedTheoreticalIndex(file, line);
}

function collectSourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      return collectSourceFiles(path);
    }
    if (
      !entry.name.endsWith(".tsx") &&
      !entry.name.endsWith(".ts")
    ) {
      return [];
    }
    if (entry.name.endsWith(".test.ts") || entry.name.endsWith(".test.tsx")) {
      return [];
    }
    return [path];
  });
}

describe("score display guard", () => {
  it("does not reintroduce legacy /100 score labels in UI sources", () => {
    const violations = SOURCE_ROOTS.flatMap((root) =>
      collectSourceFiles(root).flatMap((file) =>
        readFileSync(file, "utf8")
          .split(/\r?\n/)
          .map((line, index) => ({ file, line, lineNumber: index + 1 }))
          .filter(({ line }) => isForbiddenLegacyScoreLine(file, line)),
      ),
    );

    expect(violations).toEqual([]);
  });

  it("keeps the theoretical-index allowance scoped to its named audit label", () => {
    expect(
      isAuthorizedTheoreticalIndex(
        THEORETICAL_RELEVANCE_CARD,
        "Indice conservé pour audit : 20 / 100",
      ),
    ).toBe(true);
    expect(
      isAuthorizedTheoreticalIndex(
        THEORETICAL_RELEVANCE_CARD,
        "Score historique : 20 / 100",
      ),
    ).toBe(false);
    expect(
      isAuthorizedTheoreticalIndex(
        join(__dirname, "unrelated-component.tsx"),
        "Indice conservé pour audit : 20 / 100",
      ),
    ).toBe(false);
    expect(
      isAuthorizedTheoreticalIndex(
        THEORETICAL_RELEVANCE_CARD,
        "Score historique : ${score.toFixed(2)} / 100",
      ),
    ).toBe(false);
    expect(
      isAuthorizedTheoreticalIndex(
        THEORETICAL_RELEVANCE_CARD,
        "Score historique : ${nearestRelevantSearch.bestAttempt.score} / 100",
      ),
    ).toBe(false);
    expect(
      isAuthorizedTheoreticalIndex(
        THEORETICAL_RELEVANCE_CARD,
        "Score historique : ${Math.round(score)} / 100",
      ),
    ).toBe(false);
    expect(
      isAuthorizedTheoreticalIndex(
        resolve(__dirname, "../../components/sections/rubriques/route/components/route-alternative-comparison.tsx"),
        "Score historique : ${score.toFixed(1)} / 100",
      ),
    ).toBe(false);
    expect(
      isAuthorizedTheoreticalIndex(
        resolve(__dirname, "../../components/sections/rubriques/route/components/route-map-risk-layer.tsx"),
        "Score historique : ${Math.round(value)} / 100",
      ),
    ).toBe(false);
  });

  it("keeps cent-to-euro conversion allowance scoped to private price hydration", () => {
    const conversion = 'return { status: "paid", euros: String(body.amountCents / 100), loadState: "loaded" };';
    expect(isForbiddenLegacyScoreLine(PRIVATE_PRICE_CENTS_CONVERSION_FILE, conversion)).toBe(false);
    expect(isForbiddenLegacyScoreLine(resolve(__dirname, "../../components/actions/action-declaration/other.tsx"), conversion)).toBe(true);
  });

  it("allows scoped geometric percent conversion in paris-network-3d-bubble without allowing /100 scores", () => {
    expect(
      isForbiddenLegacyScoreLine(
        BUBBLE_ANCHOR_CONVERSION_FILE,
        "  const desiredLeft = (params.anchorPosition.leftPercent / 100) * params.containerWidth;",
      ),
    ).toBe(false);
    expect(
      isForbiddenLegacyScoreLine(
        BUBBLE_ANCHOR_CONVERSION_FILE,
        "  const desiredTop = (params.anchorPosition.topPercent / 100) * params.containerHeight;",
      ),
    ).toBe(false);
    // Negative cases: real /100 score labels or other files are still forbidden
    expect(
      isForbiddenLegacyScoreLine(
        BUBBLE_ANCHOR_CONVERSION_FILE,
        "  const label = `${score} / 100`;",
      ),
    ).toBe(true);
    expect(
      isForbiddenLegacyScoreLine(
        join(__dirname, "unrelated-component.tsx"),
        "  const desiredLeft = (params.anchorPosition.leftPercent / 100) * params.containerWidth;",
      ),
    ).toBe(true);
    expect(
      isForbiddenLegacyScoreLine(
        join(__dirname, "unrelated-component.tsx"),
        "Note sur 100",
      ),
    ).toBe(true);
  });

  it("keeps AI collection percentage conversions allowed only in their scenario modules", () => {
    for (const file of AI_COLLECTION_SCENARIO_FILES) {
      expect(
        isForbiddenLegacyScoreLine(file, "const share = percent / 100;"),
      ).toBe(false);
    }
    expect(
      isForbiddenLegacyScoreLine(
        join(__dirname, "unrelated-component.tsx"),
        "const share = percent / 100;",
      ),
    ).toBe(true);
    expect(
      isForbiddenLegacyScoreLine(
        AI_COLLECTION_CALCULATIONS_FILE,
        "const recycleShare = (share * recyclePercent) / 100;",
      ),
    ).toBe(false);
    expect(
      isForbiddenLegacyScoreLine(AI_COLLECTION_CALCULATIONS_FILE, ") / 100;"),
    ).toBe(false);
  });
});
