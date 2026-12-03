import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import vm from "node:vm";
import { chromium } from "playwright";
import { executeAction, installRejectedCookieConsent } from "./capture-pages.mjs";
import { screenCaptureRoutes } from "./capture-routes.mjs";

test("local capture seeds rejected analytics consent before navigation without removing supplied sessions", async () => {
  const context = {
    cookies: [{ name: "__session", value: "auth-session", domain: "localhost", path: "/" }],
    initScripts: [],
    async addCookies(cookies) {
      const keys = new Set(cookies.map(({ name, domain, path }) => `${name}|${domain}|${path}`));
      this.cookies = [
        ...this.cookies.filter(({ name, domain, path }) => !keys.has(`${name}|${domain}|${path}`)),
        ...cookies,
      ];
    },
    async addInitScript(script, argument) {
      this.initScripts.push({ script, argument });
    },
  };

  assert.equal(await installRejectedCookieConsent(context, "http://localhost:3000"), true);
  assert.equal(context.cookies.find(({ name }) => name === "__session")?.value, "auth-session");
  assert.equal(context.cookies.find(({ name }) => name === "cleanmymap_analytics_consent")?.value, "0");
  assert.equal(context.cookies.find(({ name }) => name === "cleanmymap_age_band")?.value, "unknown");
  assert.equal(context.initScripts.length, 1);

  const { script, argument } = context.initScripts[0];
  const values = new Map();
  const window = {
    location: { origin: "http://localhost:3000" },
    localStorage: { setItem: (key, value) => values.set(key, value) },
  };
  vm.runInNewContext(`(${script.toString()})(argument)`, { argument, window });
  const consent = JSON.parse(values.get("cleanmymap_cookie_consent"));
  assert.equal(consent.choice, "rejected");
  assert.equal(Number.isFinite(consent.timestamp), true);
  assert.equal(consent.analytics, false);
  assert.equal(consent.ageBand, "unknown");
});

test("remote captures do not receive synthetic local cookie state", async () => {
  let calls = 0;
  const context = {
    async addCookies() { calls += 1; },
    async addInitScript() { calls += 1; },
  };

  assert.equal(await installRejectedCookieConsent(context, "https://cleanmymap.fr"), false);
  assert.equal(calls, 0);
});

test("local capture starts with rejected consent before page scripts and preserves auth storage", async () => {
  let authCookieObserved = false;
  const server = createServer((request, response) => {
    authCookieObserved = request.headers.cookie?.includes("__session=auth-session") ?? false;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html><head><script>
      const consent = JSON.parse(localStorage.getItem("cleanmymap_cookie_consent") ?? "null");
      document.documentElement.dataset.consentChoice = consent?.choice ?? "missing";
      document.documentElement.dataset.banner = consent?.choice === "rejected" ? "hidden" : "visible";
      document.documentElement.dataset.authSession = localStorage.getItem("clerk_session_marker") ?? "missing";
    </script></head><body></body></html>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      storageState: {
        cookies: [{
          name: "__session",
          value: "auth-session",
          domain: "127.0.0.1",
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: "Lax",
        }],
        origins: [{
          origin,
          localStorage: [
            { name: "clerk_session_marker", value: "preserved" },
            { name: "cleanmymap_cookie_consent", value: JSON.stringify({ choice: "accepted", analytics: true }) },
          ],
        }],
      },
    });
    await installRejectedCookieConsent(context, origin);
    const page = await context.newPage();
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("html").getAttribute("data-consent-choice"), "rejected");
    assert.equal(await page.locator("html").getAttribute("data-banner"), "hidden");
    assert.equal(await page.locator("html").getAttribute("data-auth-session"), "preserved");
    assert.equal(await page.evaluate(() => document.cookie.includes("cleanmymap_analytics_consent=0")), true);
    assert.equal(authCookieObserved, true);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("the close-cookie-banner action uses the shared rejection flow", async () => {
  const calls = [];
  const page = {
    getByRole(role, options) {
      assert.equal(role, "button");
      if (options.name instanceof RegExp) {
        return { async waitFor() { calls.push("shell"); } };
      }
      assert.deepEqual(options, { name: "Tout refuser", exact: true });
      return { async click() { calls.push("reject"); } };
    },
    async waitForFunction(_predicate, key) {
      assert.equal(key, "cleanmymap_cookie_consent");
      calls.push("consent");
    },
    locator(selector) {
      assert.equal(selector, "[data-cmm-cookie-consent-banner]");
      return {
        async isVisible() { return true; },
        async waitFor(options) { assert.equal(options.state, "hidden"); calls.push("hidden"); },
      };
    },
  };
  assert.equal(await executeAction(page, { type: "close-cookie-banner" }), true);
  assert.deepEqual(calls, ["shell", "consent", "reject", "hidden"]);
});

test("capture routes load from the canonical pages-site index", () => {
  assert.ok(screenCaptureRoutes.some(({ route }) => route === "/"));
  assert.ok(screenCaptureRoutes.some(({ route }) => route === "/spogomi/reglements-documents"));
  assert.ok(screenCaptureRoutes.length > 0);
  assert.equal(screenCaptureRoutes.every(({ family, slug, outputPath }) => family && slug && outputPath), true);
  assert.deepEqual(
    [...new Set(screenCaptureRoutes.map(({ family }) => family))].sort(),
    [
      "00-homepage",
      "01-accueil-pilotage",
      "02-agir",
      "03-cartographie-impact",
      "04-reseau-discussions",
      "05-apprendre",
      "06-auth-onboarding",
      "07-legal",
      "08-systeme-utilitaires",
      "09-admin-superadmin",
      "10-print-export",
    ],
  );
});

test("static QA excludes permanent redirects without excluding compatibility renders", () => {
  assert.equal(screenCaptureRoutes.some(({ route }) => route === "/learn/empreinte-ia"), false);
  assert.equal(screenCaptureRoutes.some(({ route }) => route === "/profil"), true);
  assert.equal(screenCaptureRoutes.some(({ route }) => /\[[^\]]+\]/.test(route)), false);
});
