import { randomUUID } from "node:crypto";
import { runPlaywrightNextValidation } from "../../../scripts/dev/playwright-next-validation.mjs";
const blockedDeploymentKeys = ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NETLIFY", "FLY_APP_NAME", "CF_PAGES", "AWS_LAMBDA_FUNCTION_NAME", "K_SERVICE", "RENDER", "RENDER_EXTERNAL_URL", "FLY_ALLOC_ID", "RAILWAY_ENVIRONMENT", "RAILWAY_SERVICE_ID", "HEROKU_APP_NAME", "DYNO"];
const deployed = blockedDeploymentKeys.find((key) => process.env[key]?.trim() && process.env[key] !== "0" && process.env[key] !== "false");
if (deployed) {
  console.error(`[qa-preview] Refus de démarrer dans un environnement déployé (${deployed}).`);
  process.exit(1);
}

const mode = process.argv.includes("--start") ? "start" : "dev";
const port = process.env.PORT ?? "3000";
const runId = randomUUID();
runPlaywrightNextValidation({ profile: "qa-preview", runId, nextMode: mode, port })
  .then((exitCode) => { process.exitCode = exitCode; })
  .catch((error) => {
    console.error(`[qa-preview] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
