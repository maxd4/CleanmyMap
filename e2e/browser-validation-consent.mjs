const COOKIE_CONSENT_KEY = "cleanmymap_cookie_consent";
const CONSENT_MAX_AGE_SECONDS = 6 * 30 * 24 * 60 * 60;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

function resolveLocalOrigin(baseURL) {
  const url = new URL(baseURL);
  if (!LOCAL_HOSTS.has(url.hostname) || url.username || url.password || !["http:", "https:"].includes(url.protocol)) {
    return null;
  }
  return url;
}

/**
 * Builds Playwright's pre-navigation state for a local UI validation origin.
 * Remote origins intentionally receive no synthetic consent state.
 */
export function createRejectedCookieConsentStorageState(baseURL, timestamp = Date.now()) {
  const url = resolveLocalOrigin(baseURL);
  if (!url) return undefined;
  if (!Number.isFinite(timestamp)) throw new TypeError("Consent timestamp must be a finite number.");

  const secure = url.protocol === "https:";
  const cookie = (name, value) => ({
    name,
    value,
    domain: url.hostname,
    path: "/",
    expires: Math.floor(timestamp / 1000) + CONSENT_MAX_AGE_SECONDS,
    httpOnly: false,
    secure,
    sameSite: "Lax",
  });

  return {
    cookies: [
      cookie("cleanmymap_analytics_consent", "0"),
      cookie("cleanmymap_age_band", "unknown"),
    ],
    origins: [{
      origin: url.origin,
      localStorage: [{
        name: COOKIE_CONSENT_KEY,
        value: JSON.stringify({
          choice: "rejected",
          timestamp,
          analytics: false,
          ageBand: "unknown",
        }),
      }],
    }],
  };
}

/** Clears the seeded choice before the page's first navigation for consent tests. */
export async function startWithoutCookieConsent(page) {
  if (page.url() !== "about:blank") {
    throw new Error("A first-visit consent test must clear state before its first navigation.");
  }
  await page.context().clearCookies();
  await page.addInitScript((storageKey) => {
    const initializationMarker = "__cmm_test_consent_cleared";
    if (window.sessionStorage.getItem(initializationMarker) !== "1") {
      window.localStorage.removeItem(storageKey);
      window.sessionStorage.setItem(initializationMarker, "1");
    }
  }, COOKIE_CONSENT_KEY);
}

/** Shared UI fallback for isolated browser contexts that cannot use storageState. */
export async function dismissRejectedCookieBanner(page) {
  // Wait for the client navigation shell before concluding that no banner exists.
  // On slower engines the consent UI can mount after DOMContentLoaded.
  await page.getByRole("button", { name: /Menu des préférences d['’]affichage et langue/i })
    .waitFor({ state: "visible", timeout: 15_000 })
    .catch(() => undefined);
  await page.waitForFunction((storageKey) => {
    const banner = document.querySelector("[data-cmm-cookie-consent-banner]");
    if (banner) return true;
    try {
      const consent = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      return (consent?.choice === "rejected" || consent?.choice === "accepted")
        && !(consent.choice === "accepted" && consent.ageBand === "unknown");
    } catch {
      return false;
    }
  }, COOKIE_CONSENT_KEY, { timeout: 15_000 });
  const banner = page.locator("[data-cmm-cookie-consent-banner]");
  if (!(await banner.isVisible().catch(() => false))) return;
  const reject = page.getByRole("button", { name: "Tout refuser", exact: true });
  await reject.click();
  await banner.waitFor({ state: "hidden" });
}
