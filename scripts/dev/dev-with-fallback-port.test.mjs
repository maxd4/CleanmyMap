import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import http from "node:http";
import { describe, it } from "node:test";

import {
  classifyChildExit,
  chooseAvailablePort,
  openUrlInBrowser,
  parseDevHost,
  parsePortArgs,
  runDevServer,
  waitForServerReady,
} from "./dev-with-fallback-port.mjs";

it("keeps the strict npm command shell-independent", () => {
  const packageJson = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(packageJson.scripts.dev, "node scripts/dev/dev-with-fallback-port.mjs");
  assert.equal(packageJson.scripts["dev:strict"], "node scripts/dev/dev-with-fallback-port.mjs --strict-port");
});

describe("dev-with-fallback-port", () => {
  it("accepts only explicit local development hosts", () => {
    assert.equal(parseDevHost(undefined), "localhost");
    assert.equal(parseDevHost("127.0.0.1"), "127.0.0.1");
    assert.equal(parseDevHost("0.0.0.0"), "0.0.0.0");
    assert.equal(parseDevHost("::1"), "::1");
    assert.throws(() => parseDevHost("localhost; whoami"), /DEV_HOST/);
    assert.throws(() => parseDevHost("//attacker.example"), /DEV_HOST/);
  });

  it("keeps browser opening opt-in and passes through unrelated arguments", () => {
    assert.deepEqual(parsePortArgs(["--port", "3010", "--open-browser", "--", "--verbose"]), {
      preferredPort: 3010,
      passthrough: ["--", "--verbose"],
      openBrowser: true,
      strictPort: false,
    });
    assert.equal(parsePortArgs([]).openBrowser, false);
    assert.equal(parsePortArgs([]).strictPort, false);
    assert.deepEqual(parsePortArgs(["--strict-port", "--port", "3010"]), {
      preferredPort: 3010,
      passthrough: [],
      openBrowser: false,
      strictPort: true,
    });
  });

  it("keeps port 3000 when free and falls back when it is occupied", async () => {
    assert.equal(
      await chooseAvailablePort(3000, {
        isPortFreeImpl: async (port) => port === 3000,
      }),
      3000,
    );
    assert.equal(
      await chooseAvailablePort(3000, {
        isPortFreeImpl: async (port) => port === 3001,
      }),
      3001,
    );
  });

  it("rejects an occupied strict port before spawning Next", async () => {
    for (const [argv, env] of [
      [["--strict-port", "--port", "3000"], {}],
      [["--port", "3000"], { DEV_STRICT_PORT: "1" }],
    ]) {
      let spawned = false;
      let observedStrictPort;
      await assert.rejects(
        runDevServer(argv, {
          env,
          choosePortImpl: (port, options) => {
            observedStrictPort = options.strictPort;
            return chooseAvailablePort(port, {
              ...options,
              isPortFreeImpl: async () => false,
            });
          },
          spawnImpl: () => {
            spawned = true;
            throw new Error("Next must not be spawned");
          },
        }),
        /Le port 3000 est déjà utilisé/,
      );
      assert.equal(observedStrictPort, true);
      assert.equal(spawned, false);
    }
  });

  it("opens the platform default browser on macOS and Linux", async () => {
    for (const [platform, expected] of [["darwin", "open"], ["linux", "xdg-open"]]) {
      const calls = [];
      await openUrlInBrowser("http://localhost:3010", {
        platform,
        spawnImpl: (command, args) => {
          calls.push({ command, args });
          const child = new EventEmitter();
          child.unref = () => {};
          queueMicrotask(() => child.emit("spawn"));
          return child;
        },
      });
      assert.deepEqual(calls, [{ command: expected, args: ["http://localhost:3010"] }]);
    }
  });

  it("passes the selected fallback port to Next and the browser", async () => {
    let child;
    let spawnCall;
    let openedUrl;
    const spawnImpl = (command, args, options) => {
      child = new EventEmitter();
      child.kill = () => {};
      spawnCall = { command, args, options };
      setTimeout(() => child.emit("exit", 0, null), 20);
      return child;
    };

    const result = await runDevServer(["--open-browser", "--port", "3000"], {
      env: { NODE_ENV: "development", PORT: "3000" },
      choosePortImpl: async () => 3001,
      spawnImpl,
      waitForServerReadyImpl: async (port) => {
        assert.equal(port, 3001);
        await new Promise((resolveResult) => setTimeout(resolveResult, 1));
        return { statusCode: 200 };
      },
      nextBinPath: "next",
      openUrlInBrowserImpl: async (url) => {
        openedUrl = url;
        return { browser: "chrome" };
      },
    });

    assert.equal(result.exitCode, 0);
    assert.equal(spawnCall.args[5], "3001");
    assert.equal(spawnCall.options.env.PORT, "3001");
    assert.equal(openedUrl, "http://localhost:3001");
  });

  it("waits for an HTTP connection before reporting readiness", async () => {
    const server = http.createServer((_request, response) => {
      response.writeHead(200);
      response.end("ready");
    });
    await new Promise((resolveResult) => server.listen(0, "127.0.0.1", resolveResult));
    const address = server.address();
    assert.ok(address && typeof address === "object");

    const ready = await waitForServerReady(address.port, {
      host: "127.0.0.1",
      timeoutMs: 1_000,
      retryDelayMs: 10,
    });
    assert.equal(ready.statusCode, 200);
    await new Promise((resolveResult, rejectResult) => server.close((error) => (error ? rejectResult(error) : resolveResult())));
  });

  it("cancels the readiness probe when requested", async () => {
    const controller = new AbortController();
    const pending = waitForServerReady(39_999, {
      host: "127.0.0.1",
      timeoutMs: 10_000,
      retryDelayMs: 10,
      signal: controller.signal,
    });
    controller.abort();
    await assert.rejects(pending, /Attente de readiness annulée/);
  });

  it("opens Chrome once when an executable is available", async () => {
    const calls = [];
    const spawnImpl = (command, args) => {
      calls.push({ command, args });
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit("spawn"));
      return child;
    };

    const result = await openUrlInBrowser("http://localhost:3010", {
      platform: "win32",
      env: { CMM_DEV_CHROME_PATH: "C:\\Chrome\\chrome.exe" },
      accessImpl: async () => {},
      spawnImpl,
    });

    assert.deepEqual(result, { browser: "chrome", path: "C:\\Chrome\\chrome.exe" });
    assert.deepEqual(calls, [{ command: "C:\\Chrome\\chrome.exe", args: ["http://localhost:3010"] }]);
  });

  it("falls back to the Windows default browser when Chrome is unavailable", async () => {
    const calls = [];
    const spawnImpl = (command, args) => {
      calls.push({ command, args });
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit("spawn"));
      return child;
    };

    const result = await openUrlInBrowser("http://localhost:3011", {
      platform: "win32",
      env: { CMM_DEV_CHROME_PATH: "C:\\Missing\\chrome.exe" },
      accessImpl: async () => {
        throw new Error("missing");
      },
      spawnImpl,
    });

    assert.deepEqual(result, { browser: "default" });
    assert.deepEqual(calls, [
      { command: "cmd.exe", args: ["/d", "/c", "start", "", "http://localhost:3011"] },
    ]);
  });

  it("does not open a browser when Next exits before readiness", async () => {
    let browserOpenCount = 0;
    const errors = [];
    const spawnImpl = () => {
      const child = new EventEmitter();
      child.kill = () => {};
      queueMicrotask(() => child.emit("exit", 1, null));
      return child;
    };

    const result = await runDevServer(["--open-browser"], {
      env: { NODE_ENV: "development", PORT: "3000" },
      choosePortImpl: async () => 3000,
      spawnImpl,
      waitForServerReadyImpl: () => new Promise(() => {}),
      nextBinPath: "next",
      openUrlInBrowserImpl: async () => {
        browserOpenCount += 1;
        return { browser: "chrome" };
      },
      consoleImpl: { log() {}, error: (message) => errors.push(message) },
    });

    assert.equal(result.exitCode, 1);
    assert.equal(browserOpenCount, 0);
    assert.deepEqual(errors, [
      "[dev] Échec de démarrage : Next.js a quitté avant readiness (code=1, signal=n/a).",
    ]);
  });

  it("reports a runtime failure when Next exits after readiness", async () => {
    const errors = [];
    const child = new EventEmitter();
    child.kill = () => {};
    const resultPromise = runDevServer(["--open-browser"], {
      env: { NODE_ENV: "development", PORT: "3000" },
      choosePortImpl: async () => 3000,
      spawnImpl: () => {
        setTimeout(() => child.emit("exit", 1, null), 5);
        return child;
      },
      waitForServerReadyImpl: async () => ({ statusCode: 200 }),
      nextBinPath: "next",
      openUrlInBrowserImpl: async () => ({ browser: "chrome" }),
      consoleImpl: { log() {}, error: (message) => errors.push(message) },
    });

    assert.deepEqual(await resultPromise, { exitCode: 1 });
    assert.deepEqual(errors, [
      "[dev] Échec runtime : Next.js a quitté après readiness (code=1, signal=n/a).",
    ]);
  });

  it("keeps intentional stops informational and preserves normal exit codes", async () => {
    for (const [signal, expectedCode] of [["SIGINT", 130], ["SIGTERM", 143]]) {
      const logs = [];
      const child = new EventEmitter();
      child.kill = () => {};
      const result = await runDevServer(["--open-browser"], {
        env: { NODE_ENV: "development", PORT: "3000" },
        choosePortImpl: async () => 3000,
        spawnImpl: () => {
          setTimeout(() => child.emit("exit", null, signal), 5);
          return child;
        },
        waitForServerReadyImpl: async () => ({ statusCode: 200 }),
        nextBinPath: "next",
        openUrlInBrowserImpl: async () => ({ browser: "chrome" }),
        consoleImpl: { log: (message) => logs.push(message), error() {} },
      });

      assert.equal(result.exitCode, expectedCode);
      assert.deepEqual(logs.slice(-1), ["[dev] Serveur local arrêté."]);
    }

    const normalLogs = [];
    const normalChild = new EventEmitter();
    normalChild.kill = () => {};
    const normalResult = await runDevServer(["--open-browser"], {
      env: { NODE_ENV: "development", PORT: "3000" },
      choosePortImpl: async () => 3000,
      spawnImpl: () => {
        setTimeout(() => normalChild.emit("exit", 0, null), 5);
        return normalChild;
      },
      waitForServerReadyImpl: async () => ({ statusCode: 200 }),
      nextBinPath: "next",
      openUrlInBrowserImpl: async () => ({ browser: "chrome" }),
      consoleImpl: { log: (message) => normalLogs.push(message), error() {} },
    });

    assert.equal(normalResult.exitCode, 0);
    assert.deepEqual(normalLogs.slice(-1), ["[dev] Serveur local terminé normalement."]);
  });

  it("propagates an unexpected child code without masking it", () => {
    assert.deepEqual(classifyChildExit({ code: 17, signal: null }, { wasReady: true }), {
      kind: "runtime",
      exitCode: 17,
      message: "[dev] Échec runtime : Next.js a quitté après readiness (code=17, signal=n/a).",
    });
    assert.deepEqual(classifyChildExit({ code: -1073741510, signal: null }), {
      kind: "intentional-stop",
      exitCode: 130,
      message: "[dev] Serveur local arrêté.",
    });
    assert.equal(classifyChildExit({ code: null, signal: "SIGTERM" }, { startupFailure: true }).exitCode, 1);
  });
});
