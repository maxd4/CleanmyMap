import path from "node:path";
import process from "node:process";
import { existsSync } from "node:fs";

export function packageManagerInvocation({
  name,
  platform = process.platform,
  nodeExecutable = process.execPath,
  executable = name,
  packageManagerCliPath = process.env.npm_execpath,
  fileExists = existsSync,
} = {}) {
  if (!["npm", "npx"].includes(name)) throw new Error("PACKAGE_MANAGER_NAME_INVALID");
  if (platform !== "win32") return { executable, prefixArgs: [] };
  const expectedWrapper = `${name}.cmd`;
  if (executable.toLowerCase() !== expectedWrapper) return { executable, prefixArgs: [] };

  const cliName = name === "npm" ? "npm-cli.js" : "npx-cli.js";
  const pathApi = path.win32;
  if (typeof packageManagerCliPath === "string" && packageManagerCliPath) {
    return {
      executable: nodeExecutable,
      prefixArgs: [name === "npm" ? packageManagerCliPath : pathApi.join(pathApi.dirname(packageManagerCliPath), cliName)],
    };
  }
  const cliPath = pathApi.join(pathApi.dirname(nodeExecutable), "node_modules", "npm", "bin", cliName);
  if (!fileExists(cliPath)) throw new Error(`PACKAGE_MANAGER_CLI_UNAVAILABLE: ${name} requires ${cliName} on Windows.`);
  return { executable: nodeExecutable, prefixArgs: [cliPath] };
}
