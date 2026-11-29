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

test("the historical close-cookie-banner action selects a rejection button", async () => {
  const requestedNames = [];
  let clickedName;
  const makeLocator = (name) => ({
    first() { return this; },
    async count() { return 1; },
    async waitFor() {},
    async click() { clickedName = name; },
  });
  const banner = {
    getByRole(_role, { name }) {
      requestedNames.push(name);
      return makeLocator(name);
    },
  };
  const page = {
    locator(selector) {
      assert.equal(selector, "[data-cmm-cookie-consent-banner]");
      return banner;
    },
  };

  assert.equal(await executeAction(page, { type: "close-cookie-banner" }), true);
  assert.equal(clickedName, requestedNames[0]);
  assert.equal(requestedNames[0].test("Tout refuser"), true);
  assert.equal(requestedNames[0].test("Tout accepter"), false);
});

test("capture routes load from the canonical pages-site index", () => {
  assert.ok(screenCaptureRoutes.some(({ route }) => route === "/"));
  assert.ok(screenCaptureRoutes.length > 0);
  assert.equal(screenCaptureRoutes.every(({ family, slug, outputPath }) => family && slug && outputPath), true);
});
