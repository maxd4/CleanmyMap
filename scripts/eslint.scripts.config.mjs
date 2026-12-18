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
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.es2024, ...globals.node } },
    rules: { "no-undef": "error", "no-unused-vars": ["error", unusedOptions] },
  },
  {
    files: ["scripts/**/*playwright*.mjs", "documentation/pages_site/screen/**/*.mjs"],
    languageOptions: { globals: globals.browser },
  },
];
