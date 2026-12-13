import fs from "node:fs";
import path from "node:path";
import { startArtifactBudgetMonitor } from "./candidate-lifecycle.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";

const repositoryRoot = process.cwd();

export default class PlaywrightArtifactBudgetReporter {
  constructor({ roots = [] } = {}) {
    this.roots = roots.map((root) => path.resolve(repositoryRoot, root));
    this.monitor = null;
    this.enabled = process.env.PLAYWRIGHT_SKIP_WEBSERVER === "1"
      && !process.argv.includes("--list");
  }

  onBegin() {
    if (!this.enabled) return;
    prepareHeavyArtifactBudget({ root: repositoryRoot });
    for (const root of this.roots) fs.mkdirSync(root, { recursive: true });
    this.monitor = startArtifactBudgetMonitor({
      root: repositoryRoot,
      runRoots: this.roots,
      stop: ({ reason }) => {
        console.error(`[playwright] ARTIFACT_BUDGET_STOP: ${reason}`);
        process.kill(process.pid, "SIGINT");
      },
    });
    this.monitor.check();
    process.once("exit", this.stop);
  }

  onEnd() {
    this.monitor?.check();
    this.stop();
  }

  stop = () => {
    this.monitor?.stop();
    this.monitor = null;
    process.removeListener("exit", this.stop);
  };
}
