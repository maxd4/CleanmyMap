#!/usr/bin/env node

import { runValidationMode } from "./run-validation-mode-runner.mjs";
export {
  parseArgs,
  getCandidateFiles,
  runCheck,
  classifyValidationResult,
  runChecksWithScheduler,
} from "./run-validation-mode-support.mjs";
export { runValidationMode } from "./run-validation-mode-runner.mjs";

if (process.argv[1] && process.argv[1].endsWith("run-validation-mode.mjs")) {
  process.exitCode = await runValidationMode();
}
