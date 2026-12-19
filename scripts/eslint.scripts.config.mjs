import globals from "globals";

const unusedOptions = {
  args: "all",
  argsIgnorePattern: "^_",
  varsIgnorePattern: "^_",
  caughtErrors: "all",
  caughtErrorsIgnorePattern: "^_",
};

export default [
  {
    files: ["scripts/**/*.mjs", "documentation/pages_site/screen/**/*.mjs"],
    languageOptions: { ecmaVersion: 2025, sourceType: "module", globals: { ...globals.es2024, ...globals.node } },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["error", unusedOptions],
      "no-constant-condition": "error",
      "no-empty": "error",
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "no-fallthrough": "error",
      // Cleanup paths have existing findings pending a focused error-propagation review.
      "no-unsafe-finally": "warn",
      "no-unsafe-negation": "error",
      "no-unsafe-optional-chaining": "error",
      "use-isnan": "error",
      "valid-typeof": "error",
      // Null comparisons intentionally cover both null and undefined.
      "eqeqeq": ["error", "always", { null: "ignore" }],
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-throw-literal": "error",
      "no-loss-of-precision": "error",
      "no-self-assign": "error",
      "no-self-compare": "error",
      "no-redeclare": "error",
      "no-shadow-restricted-names": "error",
    },
  },
  {
    files: ["scripts/**/*playwright*.mjs", "documentation/pages_site/screen/**/*.mjs"],
    languageOptions: { globals: globals.browser },
  },
];
