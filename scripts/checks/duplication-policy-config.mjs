export const DUPLICATION_POLICY_VERSION = 4;
export const DUPLICATION_TOOL = "jscpd";
export const DUPLICATION_TOOL_VERSION = "5.4.3";
export const DUPLICATION_MIN_LINES = 5;
export const DUPLICATION_MIN_TOKENS = 50;
export const DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING = true;
export const DUPLICATION_TARGET_PERCENTAGE = 0.03;
export const DUPLICATION_JUSTIFICATIONS_SCHEMA_VERSION = 1;
export const DUPLICATION_DURABLE_CLASSIFICATIONS = Object.freeze([
  "KEEP_INTENTIONAL",
  "NO_ACTION_NOISE",
]);

export const DUPLICATION_GRACE = Object.freeze({
  runtime: Object.freeze({
    maxLinePercentagePointIncrease: 0.05,
    maxTokenPercentagePointIncrease: 0.05,
    maxDuplicatedLinesIncrease: 80,
    maxDuplicatedTokensIncrease: 800,
  }),
  tests: Object.freeze({
    maxLinePercentagePointIncrease: 0.15,
    maxTokenPercentagePointIncrease: 0.15,
    maxDuplicatedLinesIncrease: 150,
    maxDuplicatedTokensIncrease: 1500,
  }),
  "fixtures/data": Object.freeze({
    maxLinePercentagePointIncrease: 0,
    maxTokenPercentagePointIncrease: 0,
    maxDuplicatedLinesIncrease: 0,
    maxDuplicatedTokensIncrease: 0,
  }),
  "sql-tests": Object.freeze({
    maxLinePercentagePointIncrease: 0.15,
    maxTokenPercentagePointIncrease: 0.15,
    maxDuplicatedLinesIncrease: 150,
    maxDuplicatedTokensIncrease: 1500,
  }),
});

const COMMON_IGNORES = [
  "**/node_modules/**",
  "**/.next/**",
  "**/.expo/**",
  "**/.turbo/**",
  "**/dist/**",
  "**/build/**",
  "**/generated/**",
  "**/vendor/**",
  "**/coverage/**",
  "**/*.snap",
  "**/__snapshots__/**",
  "**/.venv/**",
  "**/venv/**",
  "**/__pycache__/**",
  "**/.pytest_cache/**",
  "**/artifacts/**",
  "**/documentation/**",
  "**/CANDIDATS_LOT_*/**",
  "**/candidates/**",
];

const TEST_FILE_IGNORES = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/test_*.py",
  "**/*_test.py",
  "**/conftest.py",
];

const TEST_DIR_IGNORES = [
  "**/__tests__/**",
  "**/tests/**",
];

const FIXTURE_DATA_IGNORES = [
  "**/fixtures/**",
  "**/*.fixtures.*",
  "**/*.test-fixtures.*",
  "**/test-fixtures.*",
  "**/mocks/**",
  "**/*.mocks.*",
  "**/snapshots/**",
  "**/data/**",
];

export const DUPLICATION_SCOPES = Object.freeze({
  runtime: Object.freeze({
    paths: ["apps/web/src", "apps/web/data", "apps/web/instrumentation.ts", "apps/web/instrumentation-client.ts", "apps/mobile", "scripts", "apps/web/scripts", "maintenance/python", "e2e"],
    pattern: "**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,py}",
    ignores: [
      ...COMMON_IGNORES,
      ...TEST_FILE_IGNORES,
      ...TEST_DIR_IGNORES,
      ...FIXTURE_DATA_IGNORES.filter((pattern) => pattern !== "**/data/**"),
    ],
  }),
  tests: Object.freeze({
    paths: ["apps/web/src", "apps/web/supabase/migration-contracts", "apps/mobile", "scripts", "apps/web/scripts", "maintenance/python", "e2e"],
    pattern: "**/{*.{test,spec}.{ts,tsx,js,jsx,mjs,cjs,mts,cts},test_*.py,*_test.py,conftest.py}",
    ignores: COMMON_IGNORES,
  }),
  "fixtures/data": Object.freeze({
    paths: [
      "apps/web/src/data",
      "apps/web/src/fixtures",
      "maintenance/python/src/fixtures",
      "apps/web/src/__tests__/support",
      "apps/mobile/tests/support",
    ],
    pattern: "**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,py}",
    ignores: [
      ...COMMON_IGNORES,
      ...TEST_FILE_IGNORES,
      "**/apps/web/src/data/content/**",
    ],
  }),
  "sql-tests": Object.freeze({
    paths: ["apps/web/supabase/tests", "e2e"],
    pattern: "**/*.sql",
    ignores: COMMON_IGNORES,
  }),
});

export const DUPLICATION_PATH_PREFIXES = Object.freeze([
  "apps/web/src/",
  "apps/web/scripts/",
  "apps/web/data/",
  "apps/web/supabase/tests/",
  "apps/mobile/",
  "scripts/",
  "maintenance/python/",
  "e2e/",
  "apps/web/src/data/",
  "apps/web/src/fixtures/",
  "maintenance/python/src/fixtures/",
  "apps/web/src/__tests__/support/",
  "apps/mobile/tests/support/",
]);

export const KNOWN_ROOT_PREFIXES = [
  "apps/web/scripts/",
  "apps/web/supabase/",
  "apps/web/src/",
  "apps/web/data/",
  "apps/web/",
  "apps/mobile/",
  "scripts/",
  "maintenance/python/",
  "e2e/",
];
