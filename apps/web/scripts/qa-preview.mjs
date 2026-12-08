import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const blockedDeploymentKeys = ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NETLIFY", "FLY_APP_NAME", "CF_PAGES", "AWS_LAMBDA_FUNCTION_NAME", "K_SERVICE", "RENDER", "RENDER_EXTERNAL_URL", "FLY_ALLOC_ID", "RAILWAY_ENVIRONMENT", "RAILWAY_SERVICE_ID", "HEROKU_APP_NAME", "DYNO"];
const deployed = blockedDeploymentKeys.find((key) => process.env[key]?.trim() && process.env[key] !== "0" && process.env[key] !== "false");
if (deployed) {
  console.error(`[qa-preview] Refus de démarrer dans un environnement déployé (${deployed}).`);
  process.exit(1);
}

const mode = process.argv.includes("--start") ? "start" : "dev";
const port = process.env.PORT ?? "3000";
const nextBin = require.resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, mode, "--hostname", "127.0.0.1", "--port", port], {
  cwd: process.cwd(),
  stdio: "inherit",
  env: {
    ...process.env,
    CMM_QA_PREVIEWS: "1",
    CMM_QA_BIND_HOST: "127.0.0.1",
    HOSTNAME: "127.0.0.1",
    PORT: port,
  },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
