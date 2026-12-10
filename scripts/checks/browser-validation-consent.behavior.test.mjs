import assert from "node:assert/strict";
import test from "node:test";
import { dismissRejectedCookieBanner } from "../../e2e/browser-validation-consent.mjs";

// Contract harness for the browser callback and handle lifecycle; no DOM/runtime proof.
function fakePage(t, initialConsent, { banner = false, writeDecision = true } = {}) {
  let consent = initialConsent;
  let visible = banner;
  const state = { clicks: 0, disposed: 0 };
  const oldDocument = globalThis.document;
  const oldStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    querySelector: () => visible ? {} : null,
  } });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: () => JSON.stringify(consent),
  } });
  t.after(() => {
    if (oldDocument === undefined) delete globalThis.document;
    else Object.defineProperty(globalThis, "document", { configurable: true, value: oldDocument });
    if (oldStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, "localStorage", { configurable: true, value: oldStorage });
  });
  const page = {
    async waitForFunction(fn, arg) {
      const value = fn(arg);
      if (!value) throw new Error("condition not satisfied");
      return { jsonValue: async () => value, dispose: async () => { state.disposed += 1; } };
    },
    locator() { return {
      getByRole() { return { async click() {
        state.clicks += 1;
        visible = false;
        if (writeDecision) consent = { choice: "rejected", analytics: false, timestamp: Date.now() };
      } }; },
      async waitFor({ state: expected }) { assert.equal(expected, "hidden"); assert.equal(visible, false); },
    }; },
  };
  return { page, state };
}

test("an already valid choice avoids clicking and releases the browser handle", async (t) => {
  const { page, state } = fakePage(t, { choice: "rejected", analytics: false, timestamp: Date.now() });
  await dismissRejectedCookieBanner(page);
  assert.deepEqual(state, { clicks: 0, disposed: 1 });
});

test("expired stored consent is not a successful dismissal", async (t) => {
  const { page } = fakePage(t, { choice: "rejected", analytics: false, timestamp: 0 });
  await assert.rejects(dismissRejectedCookieBanner(page), /condition not satisfied/);
});

test("a visible banner must persist the rejected decision", async (t) => {
  const { page, state } = fakePage(t, null, { banner: true });
  await dismissRejectedCookieBanner(page);
  assert.deepEqual(state, { clicks: 1, disposed: 2 });
});

test("a hidden banner without persisted consent is not success", async (t) => {
  const { page } = fakePage(t, null, { banner: true, writeDecision: false });
  await assert.rejects(dismissRejectedCookieBanner(page), /condition not satisfied/);
});
