import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import {
  createRejectedCookieConsentStorageState,
  dismissRejectedCookieBanner,
} from "./browser-validation-consent.mjs";
import { resolveClerkRunArtifacts } from "./clerk-lifecycle.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";
import { assertWcag22Aa } from "./accessibility-axe";

const authFile = resolveClerkRunArtifacts().authState;
const displayModes = ["exhaustif", "minimaliste", "sobre"] as const;
const viewports = [390, 320, 768, 1440] as const;
const protectedRoutes = [
  "/dashboard",
  "/profil",
  "/compte/evolution",
  "/parcours",
  "/pilotage",
  "/sponsor-portal",
] as const;

type GamificationSummaryItem = {
  id: string;
  label: string;
  state: "completed" | "in_progress" | "not_started";
  previousTiers?: Array<{ achieved: boolean }>;
  currentTier?: { achieved: boolean } | null;
  currentBadge?: unknown;
};

type GamificationMePayload = {
  status: "ok";
  progression: {
    userId: string;
    summary: {
      progressions: GamificationSummaryItem[];
      milestones: GamificationSummaryItem[];
      engagementCollections?: Array<{
        id: string;
        label: string;
        count: number;
        currentBadge: { id: string; label: string } | null;
        nextBadge: { id: string; label: string };
        remaining: number;
        xpRecorded: number;
      }>;
      terrainSpecializations?: Array<{ id: string; label: string }>;
      rulesMigration: {
        currentAppliedRulesRevision: number;
        lastAcknowledgedRulesRevision: number;
        hasUnacknowledgedChanges: boolean;
      };
    };
  };
  reconciliation: unknown | null;
  reconciliationHistory: Array<{ notificationId: string; receipt: { userId: string }; acknowledgedAt?: string | null }>;
  reconciliationTarget: { notificationId: string; receipt: { userId: string } } | null;
};

type OverflowObservation = {
  viewportWidth: number;
  documentScrollWidth: number;
  bodyScrollWidth: number;
  offenders: Array<{
    tag: string;
    className: string;
    left: number;
    right: number;
    width: number;
    position: string;
    overflowX: string;
  }>;
};

function createEphemeralSupabaseAdmin() {
  if (
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
    process.env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY"
  ) {
    throw new Error("Gamification persistence fixtures require the explicitly authorized ephemeral Supabase lane.");
  }
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("Gamification persistence fixtures may only target the ephemeral local Supabase instance.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

async function waitForClerkSession(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const clerk = (window as Window & {
      Clerk?: { loaded?: boolean; user?: { id?: string } | null; session?: { id?: string; status?: string } | null };
    }).Clerk;
    return Boolean(clerk?.loaded && clerk.user?.id && clerk.session?.id && clerk.session.status === "active");
  });
}

async function dismissCookieConsentIfPresent(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

async function openProtectedRoute(page: Page, route: string): Promise<void> {
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await waitForClerkSession(page);
  await expect(page).not.toHaveURL(/\/sign-in(?:[/?#]|$)/);
  await expect(page.locator("[data-auth-gate-card]")).toHaveCount(0);
  await dismissCookieConsentIfPresent(page);
}

async function readClerkPublicRole(page: Page): Promise<string | null> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForClerkSession(page);
  return page.evaluate(() => {
    const clerk = (window as Window & {
      Clerk?: { user?: { publicMetadata?: Record<string, unknown> } | null };
    }).Clerk;
    const role = clerk?.user?.publicMetadata?.role;
    return typeof role === "string" ? role : null;
  });
}

async function measureDashboardOverflow(page: Page, viewportWidth: number): Promise<OverflowObservation> {
  return page.evaluate((expectedViewportWidth) => {
    const viewport = window.innerWidth;
    const candidates = Array.from(document.querySelectorAll<HTMLElement>("main, main *"))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          tag: element.tagName.toLowerCase(),
          className: typeof element.className === "string" ? element.className.slice(0, 180) : "",
          left: Number(rect.left.toFixed(2)),
          right: Number(rect.right.toFixed(2)),
          width: Number(rect.width.toFixed(2)),
          position: style.position,
          overflowX: style.overflowX,
        };
      })
      .filter(({ left, right, width }) => width > 0 && (left < -0.5 || right > viewport + 0.5))
      .sort((left, right) => Math.max(right.right - viewport, 0) - Math.max(left.right - viewport, 0))
      .slice(0, 12);

    return {
      viewportWidth: expectedViewportWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      offenders: candidates,
    } satisfies OverflowObservation;
  }, viewportWidth);
}

test.describe("Dashboard Clerk persistence and responsive recipe", () => {
  test.use({ storageState: undefined });

  test("restores the Clerk session in a new context across protected routes", async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      for (const route of protectedRoutes) {
        await openProtectedRoute(page, route);
        const observation = await page.evaluate(() => ({
          pathname: window.location.pathname,
          hasClientSession: Boolean((window as Window & { Clerk?: { session?: { id?: string } | null } }).Clerk?.session?.id),
          hasClientUser: Boolean((window as Window & { Clerk?: { user?: { id?: string } | null } }).Clerk?.user?.id),
          serverProtectedSurface: Boolean(document.querySelector("main[data-display-mode], [data-authenticated-surface]")),
        }));

        expect(observation.hasClientSession, `${route}: Clerk session disappeared`).toBe(true);
        expect(observation.hasClientUser, `${route}: Clerk user disappeared`).toBe(true);
        expect(observation.pathname, `${route}: unexpected anonymous redirect`).not.toMatch(/^\/sign-in/);

        if (route === "/dashboard" || route === "/profil") {
          expect(observation.serverProtectedSurface, `${route}: server auth surface was not resolved`).toBe(true);
        }
      }
    } finally {
      await context.close();
    }
  });

  test("keeps Dashboard free of horizontal overflow across modes and viewports", async ({ browser }, testInfo) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      for (const viewportWidth of viewports) {
        await page.setViewportSize({ width: viewportWidth, height: 900 });

        for (const displayMode of displayModes) {
          await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
          await waitForClerkSession(page);
          await page.evaluate((mode) => {
            window.localStorage.setItem("cleanmymap.display_mode", mode);
            document.documentElement.setAttribute("data-display-mode", mode);
          }, displayMode);
          await page.reload({ waitUntil: "domcontentloaded" });
          await expect(page.locator("main[data-display-mode]")).toHaveCount(1);

          const observation = await measureDashboardOverflow(page, viewportWidth);
          expect(
            observation.documentScrollWidth,
            `Dashboard horizontal overflow at ${viewportWidth}px in ${displayMode}: ${JSON.stringify(observation)}`,
          ).toBeLessThanOrEqual(viewportWidth);
          expect(
            observation.bodyScrollWidth,
            `Body horizontal overflow at ${viewportWidth}px in ${displayMode}: ${JSON.stringify(observation)}`,
          ).toBeLessThanOrEqual(viewportWidth);

          if (viewportWidth === 390 || viewportWidth === 1440) {
            await testInfo.attach(`dashboard-${viewportWidth}-${displayMode}`, {
              body: await page.screenshot({ fullPage: true }),
              contentType: "image/png",
            });
          }
        }
      }
    } finally {
      await context.close();
    }
  });

  test("keeps Dashboard controls reachable with visible keyboard focus", async ({ browser }) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      await page.setViewportSize({ width: 390, height: 900 });
      await openProtectedRoute(page, "/dashboard");

      for (let index = 0; index < 8; index += 1) {
        await page.keyboard.press("Tab");
        const focus = await page.evaluate(() => {
          const element = document.activeElement;
          if (!(element instanceof HTMLElement)) return null;
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            tag: element.tagName.toLowerCase(),
            visible: rect.width > 0 && rect.height > 0,
            focusVisible: element.matches(":focus-visible"),
            hasIndicator: style.outlineStyle !== "none" || style.boxShadow !== "none",
          };
        });

        expect(focus, `Tab ${index + 1}: no focused control`).not.toBeNull();
        expect(focus?.visible, `Tab ${index + 1}: focused control is not visible`).toBe(true);
        expect(focus?.focusVisible, `Tab ${index + 1}: focus-visible state missing on ${focus?.tag}`).toBe(true);
        expect(focus?.hasIndicator, `Tab ${index + 1}: focus indicator missing on ${focus?.tag}`).toBe(true);
      }
    } finally {
      await context.close();
    }
  });

  test("contains the compact identity bubble and preserves the utility-interval dock", async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();
    const widths = [390, 768, 1024, 1279, 1280, 1439, 1440, 1600, 1920] as const;

    try {
      for (const viewportWidth of widths) {
        await page.setViewportSize({ width: viewportWidth, height: 900 });
        await openProtectedRoute(page, "/dashboard");
        const accountMenu = page.getByRole("button", { name: "Menu du profil actif" });
        const compactIdentity = page.locator("[data-navigation-account-identity]");
        if (viewportWidth < 1280) {
          await expect(compactIdentity).toBeVisible();
        } else {
          await expect(accountMenu).toBeVisible();
          await accountMenu.click();
          await expect(compactIdentity).toBeVisible();
        }

        const metrics = await page.evaluate(() => {
          const rectFor = (selector: string) => {
            const element = document.querySelector<HTMLElement>(selector);
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
          };
          const identity = Array.from(document.querySelectorAll<HTMLElement>("[data-navigation-account-identity]"))
            .find((element) => element.getClientRects().length > 0);
          const fullName = Array.from(document.querySelectorAll<HTMLElement>("[data-navigation-account-full-name]"))
            .find((element) => element.getClientRects().length > 0);
          const activityStatus = Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-label^="Statut :"]'))
            .find((element) => element.getClientRects().length > 0);
          const identityGroup = rectFor('[data-navigation-group="account"]');
          const preferences = rectFor('button[data-navigation-tutorial-target="preferences"]');
          const feedback = rectFor('button[data-navigation-tutorial-target="feedback"]');
          const searchLabel = document.querySelector<HTMLElement>('button[data-navigation-tutorial-target="search"] .cmm-ribbon-text');
          const rightControls = [
            rectFor('[data-navigation-tutorial-target="feedback"]'),
            rectFor('button[aria-label^="Notifications"]'),
            rectFor('button[aria-label="Menu du profil actif"]'),
            rectFor("[data-navigation-account-identity]"),
          ].filter((rect): rect is NonNullable<typeof rect> => rect !== null);
          const sortedControls = [...rightControls].sort((left, right) => left.left - right.left);
          const dock = rectFor('nav[aria-label="Navigation par blocs"]');
          const dockCenter = dock ? dock.left + dock.width / 2 : null;
          const availableCenter = preferences && feedback ? (preferences.right + feedback.left) / 2 : null;
          return {
            viewportWidth: window.innerWidth,
            documentScrollWidth: document.documentElement.scrollWidth,
            bodyScrollWidth: document.body.scrollWidth,
            identity: identity ? rectFor("[data-navigation-account-identity]") : null,
            identityGroup,
            identityRole: identity?.getAttribute("role"),
            identityLabel: identity?.getAttribute("aria-label"),
            activityStatus: activityStatus
              ? {
                  width: activityStatus.getBoundingClientRect().width,
                  height: activityStatus.getBoundingClientRect().height,
                  label: activityStatus.getAttribute("aria-label"),
                  pressed: activityStatus.getAttribute("aria-pressed"),
                }
              : null,
            fullNameVisible: Boolean(fullName && fullName.getClientRects().length > 0 && getComputedStyle(fullName).visibility !== "hidden"),
            rightControls: sortedControls,
            dock,
            dockCenter,
            availableCenter,
            searchLabelVisible: Boolean(searchLabel && getComputedStyle(searchLabel).display !== "none"),
            searchShortcutCount: document.querySelectorAll('button[data-navigation-tutorial-target="search"] kbd').length,
          };
        });

        expect(metrics.identity, `${viewportWidth}px: compact identity bubble missing`).not.toBeNull();
        expect(metrics.identity?.width, `${viewportWidth}px: compact bubble width`).toBeGreaterThanOrEqual(viewportWidth < 1280 ? 58 : 50);
        expect(metrics.identity?.right, `${viewportWidth}px: compact bubble overflows viewport`).toBeLessThanOrEqual(viewportWidth + 1);
        expect(metrics.identityGroup?.right, `${viewportWidth}px: account group overflows viewport`).toBeLessThanOrEqual(viewportWidth + 1);
        expect(metrics.identityRole).toBe("group");
        expect(metrics.identityLabel).toMatch(/Niv\./u);
        expect(metrics.activityStatus, `${viewportWidth}px: visible activity status missing`).toEqual(
          expect.objectContaining({ label: expect.stringMatching(/^Statut : (actif|inactif)$/u) }),
        );
        expect(metrics.activityStatus?.width, `${viewportWidth}px: activity status hit-target width`).toBeGreaterThanOrEqual(16);
        expect(metrics.activityStatus?.height, `${viewportWidth}px: activity status hit-target height`).toBeGreaterThanOrEqual(16);
        expect(metrics.documentScrollWidth, `${viewportWidth}px: document overflow`).toBeLessThanOrEqual(viewportWidth + 1);
        expect(metrics.bodyScrollWidth, `${viewportWidth}px: body overflow`).toBeLessThanOrEqual(viewportWidth + 1);

        for (const [index, current] of metrics.rightControls.entries()) {
          const next = metrics.rightControls[index + 1];
          if (next) {
            expect(current.right, `${viewportWidth}px: right controls overlap`).toBeLessThanOrEqual(next.left + 1);
          }
        }

        if (viewportWidth < 1440) {
          expect(metrics.fullNameVisible, `${viewportWidth}px: full name should remain assistive-only`).toBe(false);
        } else {
          expect(metrics.fullNameVisible, `${viewportWidth}px: full name should be visible`).toBe(true);
        }

        if (viewportWidth >= 1280) {
          expect(metrics.dock, `${viewportWidth}px: desktop dock missing`).not.toBeNull();
          expect(metrics.dockCenter, `${viewportWidth}px: dock center missing`).not.toBeNull();
          expect(metrics.availableCenter, `${viewportWidth}px: utility interval center missing`).not.toBeNull();
          expect(Math.abs(metrics.dockCenter! - metrics.availableCenter!), `${viewportWidth}px: dock not centered between preferences and feedback`).toBeLessThanOrEqual(8);
          expect(metrics.searchLabelVisible, `${viewportWidth}px: search label should remain visible`).toBe(true);
          expect(metrics.searchShortcutCount, `${viewportWidth}px: visual search shortcut should be removed`).toBe(0);
          expect(metrics.identityGroup?.left, `${viewportWidth}px: account group overlaps dock`).toBeGreaterThanOrEqual((metrics.dock?.right ?? 0) - 1);
        }
      }

      for (const zoom of [1.25, 1.5] as const) {
        const zoomProxyWidth = Math.floor(1440 / zoom);
        await page.setViewportSize({ width: zoomProxyWidth, height: 900 });
        await openProtectedRoute(page, "/dashboard");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 1) {
          expect(overflow, `zoom ${zoom}: horizontal overflow`).toBeLessThanOrEqual(1);
        }
      }
    } finally {
      await context.close();
    }
  });

  test("navigates across the 5 dashboard tabs, legacy anchors, /profil alias, history and notification bell", async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      await openProtectedRoute(page, "/dashboard");
      const tabNav = page.locator('nav[aria-label="Navigation de Mon espace"]');
      await expect(tabNav.locator("a")).toHaveCount(5);
      await expect(tabNav.locator('a[aria-current="page"]')).toHaveAttribute("href", "/dashboard");

      await tabNav.locator('a[href*="tab=notifications"]').click();
      await expect(page).toHaveURL(/\/dashboard\?tab=notifications/);
      await expect(tabNav.locator('a[aria-current="page"]')).toHaveAttribute("href", /tab=notifications/);

      await tabNav.locator('a[href*="tab=collective"]').click();
      await expect(page).toHaveURL(/\/dashboard\?tab=collective/);
      await expect(tabNav.locator('a[aria-current="page"]')).toHaveAttribute("href", /tab=collective/);

      await tabNav.locator('a[href*="tab=engagement"]').click();
      await expect(page).toHaveURL(/\/dashboard\?tab=engagement/);
      await expect(tabNav.locator('a[aria-current="page"]')).toHaveAttribute("href", /tab=engagement/);

      await tabNav.locator('a[href*="tab=account"]').click();
      await expect(page).toHaveURL(/\/dashboard\?tab=account/);
      await expect(tabNav.locator('a[aria-current="page"]')).toHaveAttribute("href", /tab=account/);

      await tabNav.locator('a[href="/dashboard"]').click();
      await expect(page).toHaveURL(/\/dashboard(?:[?#]|$)/);
      await expect(tabNav.locator('a[aria-current="page"]')).toHaveAttribute("href", "/dashboard");

      await page.goBack();
      await expect(page).toHaveURL(/\/dashboard\?tab=account/);
      await page.goForward();
      await expect(page).toHaveURL(/\/dashboard(?:[?#]|$)/);

      // Legacy anchors bridge
      await openProtectedRoute(page, "/dashboard#notifications");
      await expect(page).toHaveURL(/\/dashboard\?tab=notifications/);
      await openProtectedRoute(page, "/dashboard#parrainage");
      await expect(page).toHaveURL(/\/dashboard\?tab=engagement/);

      // /profil alias
      await openProtectedRoute(page, "/profil");
      await expect(page.locator("h1")).toBeVisible();

      // Header notification bell from /reports targets /dashboard?tab=notifications#notifications
      await openProtectedRoute(page, "/reports");
      const bell = page.locator('button[aria-label^="Notifications"]').first();
      await expect(bell).toBeVisible();
      await bell.click();
      const openAllLink = page.locator('a[href="/dashboard?tab=notifications#notifications"]').first();
      await expect(openAllLink).toBeVisible();
      await openAllLink.click();
      await expect(page).toHaveURL(/\/dashboard\?tab=notifications#notifications/);
    } finally {
      await context.close();
    }
  });

  test("meets AA contrast (>= 4.5:1) on Dashboard text controls across display modes", async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      for (const mode of displayModes) {
        await openProtectedRoute(page, "/dashboard");
        await page.evaluate((m) => {
          window.localStorage.setItem("cleanmymap.display_mode", m);
          document.documentElement.setAttribute("data-display-mode", m);
        }, mode);
        await page.reload({ waitUntil: "domcontentloaded" });
        await waitForClerkSession(page);

        const contrastFailures = await page.evaluate(() => {
          const parseRgb = (value: string) => {
            const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            if (!match) return null;
            return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a: match[4] ? Number(match[4]) : 1 };
          };
          const parseAllRgb = (value: string) => {
            const matches = value.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/g);
            return Array.from(matches, (match) => ({
              r: Number(match[1]),
              g: Number(match[2]),
              b: Number(match[3]),
              a: match[4] ? Number(match[4]) : 1,
            }));
          };
          const blend = (
            fg: { r: number; g: number; b: number; a: number },
            bg: { r: number; g: number; b: number },
          ) => ({
            r: fg.r * fg.a + bg.r * (1 - fg.a),
            g: fg.g * fg.a + bg.g * (1 - fg.a),
            b: fg.b * fg.a + bg.b * (1 - fg.a),
          });
          const lum = (c: { r: number; g: number; b: number }) => {
            const ch = [c.r, c.g, c.b].map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
          };
          const ratio = (fg: { r: number; g: number; b: number }, bg: { r: number; g: number; b: number }) => {
            const l1 = lum(fg);
            const l2 = lum(bg);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          };
          const effectiveBackgroundCandidates = (el: HTMLElement) => {
            const chain: HTMLElement[] = [];
            let cur: HTMLElement | null = el;
            while (cur) {
              chain.unshift(cur);
              cur = cur.parentElement;
            }
            let acc: { r: number; g: number; b: number } = { r: 255, g: 255, b: 255 };
            let gradientCandidates: Array<{ r: number; g: number; b: number }> | null = null;
            for (const node of chain) {
              const nodeStyle = getComputedStyle(node);
              const bgColor = parseRgb(nodeStyle.backgroundColor);
              if (bgColor && bgColor.a > 0) {
                acc = blend(bgColor, acc);
              }
              if (nodeStyle.backgroundImage && nodeStyle.backgroundImage !== "none") {
                const stops = parseAllRgb(nodeStyle.backgroundImage);
                if (stops.length > 0) {
                  gradientCandidates = stops.map((stop) => blend(stop, acc));
                }
              } else if (bgColor && bgColor.a > 0.99) {
                gradientCandidates = null;
              }
            }
            return gradientCandidates ?? [acc];
          };
          const targets = Array.from(document.querySelectorAll<HTMLElement>("main h1, main h2, main nav a"));
          return targets
            .filter((el) => el.getBoundingClientRect().height > 0)
            .map((el) => {
              const style = getComputedStyle(el);
              const fg = parseRgb(style.color);
              const bgs = effectiveBackgroundCandidates(el);
              if (!fg) return null;
              const fgComposited = fg.a < 1 ? blend(fg, bgs[0]!) : fg;
              const cr = Math.min(...bgs.map((bg) => ratio(fgComposited, bg)));
              const fontSize = parseFloat(style.fontSize);
              const isLarge = fontSize >= 24 || (fontSize >= 18.66 && Number(style.fontWeight) >= 700);
              const min = isLarge ? 3.0 : 4.5;
              return cr < min ? { text: el.textContent?.trim().slice(0, 40), cr: Number(cr.toFixed(2)), min, fg: style.color, bgImage: style.backgroundImage } : null;
            })
            .filter(Boolean);
        });

        expect(contrastFailures, `Contrast failures in mode ${mode}: ${JSON.stringify(contrastFailures)}`).toEqual([]);
      }
    } finally {
      await context.close();
    }
  });

  test("enforces AUTHZ_ROLE (not AUTH_SESSION) on privileged PIL and account-evolution surfaces for standard benevole session", async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      await openProtectedRoute(page, "/compte/evolution");
      await expect(page.locator("h1")).toBeVisible();

      await openProtectedRoute(page, "/parcours");
      await expect(page.locator("h1")).toBeVisible();

      await openProtectedRoute(page, "/pilotage");
      await expect(page.locator("h1")).toBeVisible();

      await openProtectedRoute(page, "/admin");
      await expect(page.locator("main")).not.toContainText(/Cockpit d'administration/i);
      await expect(page.locator("h1, h2").first()).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("validates gamification privacy when anonymous and 5 tabs, keyboard, deep links, and responsive modes when authenticated", async ({ browser }) => {
    test.setTimeout(180_000);
    const anonContext = await browser.newContext({
      storageState: createRejectedCookieConsentStorageState(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000"),
    });
    const anonPage = await anonContext.newPage();
    const privateRequests: string[] = [];
    anonPage.on("request", (req) => {
      const url = req.url();
      if (url.includes("/api/gamification/") || url.includes("/api/parcours/brigade-verte")) {
        privateRequests.push(url);
      }
    });
    try {
      await anonPage.goto("/sections/gamification", { waitUntil: "domcontentloaded" });
      await dismissCookieConsentIfPresent(anonPage);
      await expect(anonPage.getByRole("heading", { name: "Connexion requise", exact: true })).toBeVisible();
      await anonPage.waitForTimeout(1_000);
      expect(privateRequests, `Anonymous soft-gate triggered private requests: ${privateRequests.join(", ")}`).toEqual([]);
    } finally {
      await anonContext.close();
    }

    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();
    const authenticatedRequests: string[] = [];
    const authenticatedResponses: Array<{ method: string; path: string; status: number }> = [];
    const authenticatedResponseBodies: import("@playwright/test").Response[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/gamification/") || url.pathname.startsWith("/api/parcours/brigade-verte")) {
        authenticatedRequests.push(`${request.method()} ${url.pathname}`);
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname.startsWith("/api/gamification/") || url.pathname.startsWith("/api/parcours/brigade-verte")) {
        authenticatedResponses.push({ method: response.request().method(), path: url.pathname, status: response.status() });
        authenticatedResponseBodies.push(response);
      }
    });
    try {
      const meResponsePromise = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === "/api/gamification/me" && response.request().method() === "GET";
      });
      await openProtectedRoute(page, "/sections/gamification");
      await expect(page.getByRole("heading", { name: "Progression & badges", exact: true })).toBeVisible();
      const meResponse = await meResponsePromise;
      expect(meResponse.status(), "authenticated /api/gamification/me response").toBe(200);
      expect(meResponse.headers()["cache-control"]).toContain("private");
      const me = await meResponse.json() as GamificationMePayload;
      expect(me.status).toBe("ok");
      const identity = readClerkWorkerIdentity();
      expect(["TEMPORARY", "PERSISTENT_DEVELOPMENT"]).toContain(identity?.lifecycle);
      expect(me.progression.userId).toBe(identity?.userId);
      const clientIdentity = await page.evaluate(() => {
        const clerk = (window as Window & {
          Clerk?: { user?: { id?: string } | null };
        }).Clerk;
        return { userId: clerk?.user?.id ?? null };
      });
      expect(clientIdentity.userId).toBe(identity?.userId);
      expect(Array.isArray(me.progression.summary.progressions)).toBe(true);
      expect(Array.isArray(me.progression.summary.milestones)).toBe(true);
      expect(Number.isInteger(me.progression.summary.rulesMigration.currentAppliedRulesRevision)).toBe(true);
      expect(Number.isInteger(me.progression.summary.rulesMigration.lastAcknowledgedRulesRevision)).toBe(true);
      expect(Array.isArray(me.reconciliationHistory)).toBe(true);
      expect(me.reconciliationHistory.every((entry) => entry.receipt.userId === me.progression.userId)).toBe(true);

      const tablist = page.getByRole("tablist", { name: "Progression et récompenses" });
      const tabs = tablist.getByRole("tab");
      await expect(tabs).toHaveCount(5);
      expect(authenticatedRequests.some((request) => request.includes("territorial-leaderboard/overview"))).toBe(false);
      expect(authenticatedRequests.some((request) => request.endsWith("/api/parcours/brigade-verte"))).toBe(false);
      expect(authenticatedRequests.some((request) => request.endsWith("/api/gamification/spogomi/collection"))).toBe(false);

      const engagementCollections = me.progression.summary.engagementCollections ?? [];
      expect(engagementCollections).toHaveLength(9);
      const views = [
        { id: "acquired", label: "Mes acquis", progressions: me.progression.summary.progressions.filter((item) => item.currentBadge || item.currentTier?.achieved || item.previousTiers?.some((tier) => tier.achieved)), milestones: me.progression.summary.milestones.filter((item) => item.state === "completed"), engagementCollections: engagementCollections.filter((item) => item.currentBadge !== null) },
        { id: "active", label: "En cours", progressions: me.progression.summary.progressions.filter((item) => item.state === "in_progress"), milestones: me.progression.summary.milestones.filter((item) => item.state === "in_progress"), engagementCollections: engagementCollections.filter((item) => item.count > 0) },
        { id: "discover", label: "À débloquer", progressions: me.progression.summary.progressions.filter((item) => item.state === "not_started"), milestones: me.progression.summary.milestones.filter((item) => item.state === "not_started"), engagementCollections: engagementCollections.filter((item) => item.count === 0) },
        { id: "community", label: "Communauté", progressions: [], milestones: [], engagementCollections: [] },
        { id: "badges", label: "Badges", progressions: me.progression.summary.progressions, milestones: me.progression.summary.milestones, engagementCollections },
      ] as const;
      for (const [index, view] of views.entries()) {
        await tabs.nth(index).click();
        await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
        const panel = page.locator(`#gamification-panel-${view.id}`);
        await expect(panel).toBeVisible();
        await expect(tabs.nth(index)).toContainText(view.label);
        for (const item of [...(view.progressions ?? []), ...(view.milestones ?? [])]) {
          await expect(panel.getByText(item.label, { exact: true }).first(), `${view.id}: API item ${item.id}`).toBeVisible();
        }
        for (const collection of engagementCollections) {
          const slug = collection.id.split(":").at(-1);
          const card = panel.locator(`[id="engagement-collection-${slug}"]`);
          if (view.engagementCollections.some((item) => item.id === collection.id)) {
            await expect(card, `${view.id}: collection ${collection.id}`).toBeVisible();
            await expect(card).toContainText(`${collection.count} preuves qualifiées`);
            if (view.id !== "acquired") await expect(card).toContainText(collection.nextBadge.label);
            if (collection.currentBadge) await expect(card).toContainText(collection.currentBadge.label);
          } else {
            await expect(card, `${view.id}: collection ${collection.id} excluded`).toHaveCount(0);
          }
        }
        if (view.id === "community") {
          await expect(panel.getByText("Légendes territoriales", { exact: true })).toBeVisible();
          await expect.poll(() => authenticatedRequests.some((request) => request.endsWith("/api/gamification/territorial-leaderboard/overview"))).toBe(true);
          await expect.poll(() => authenticatedRequests.some((request) => request.endsWith("/api/parcours/brigade-verte"))).toBe(true);
          await expect.poll(() => authenticatedResponses.some((response) => response.path.endsWith("/api/gamification/territorial-leaderboard/overview") && response.status === 200)).toBe(true);
          await expect.poll(() => authenticatedResponses.some((response) => response.path.endsWith("/api/parcours/brigade-verte") && response.status === 200)).toBe(true);
          const territorialResponse = authenticatedResponseBodies.find((response) => new URL(response.url()).pathname.endsWith("/api/gamification/territorial-leaderboard/overview"));
          const brigadeResponse = authenticatedResponseBodies.find((response) => new URL(response.url()).pathname.endsWith("/api/parcours/brigade-verte"));
          expect(await territorialResponse?.json()).toMatchObject({ status: "ok" });
          expect(await brigadeResponse?.json()).toMatchObject({ status: "available" });
          expect(authenticatedRequests.some((request) => request.includes("/api/gamification/leaderboard"))).toBe(false);
        }
        if (view.id === "badges") {
          await expect(panel.getByText("Événements & distinctions", { exact: true })).toBeVisible();
          const specializations = panel.locator("#gamification-terrain-specializations");
          await expect(specializations).toBeVisible();
          for (const item of me.progression.summary.terrainSpecializations ?? []) {
            await expect(specializations.getByRole("heading", { name: item.label, exact: true }), `terrain specialization ${item.id}`).toBeVisible();
          }
          await expect.poll(() => authenticatedRequests.some((request) => request.endsWith("/api/gamification/spogomi/collection"))).toBe(true);
          await expect.poll(() => authenticatedResponses.some((response) => response.path.endsWith("/api/gamification/spogomi/collection") && response.status === 200)).toBe(true);
          const collectionResponse = authenticatedResponseBodies.find((response) => new URL(response.url()).pathname.endsWith("/api/gamification/spogomi/collection"));
          const collectionPayload = await collectionResponse?.json() as { status: string; collection: { spogomiAwardCount: number; spogomiEventsParticipated: number; spogomiDistinctBadgeTypes: number } } | undefined;
          expect(collectionPayload?.status).toBe("ok");
          const collection = panel.locator("#spogomi-collection");
          for (const [label, value] of [
            ["Badges actifs", collectionPayload?.collection.spogomiAwardCount],
            ["Événements terrain", collectionPayload?.collection.spogomiEventsParticipated],
            ["Types distincts", collectionPayload?.collection.spogomiDistinctBadgeTypes],
          ] as const) {
            await expect(collection.getByText(label, { exact: true }).locator("..")).toContainText(String(value));
          }
        }
      }
      expect(authenticatedRequests.some((request) => request.includes("/api/gamification/leaderboard"))).toBe(false);
      expect(typeof me.progression.summary.rulesMigration.hasUnacknowledgedChanges).toBe("boolean");
      expect(me.reconciliation === null || typeof me.reconciliation === "object").toBe(true);
      expect(me.reconciliationTarget === null || typeof me.reconciliationTarget === "object").toBe(true);

      // Exercise deep links only for states already returned by the real account API.
      const liveDeepLinks = [
        ...me.progression.summary.progressions.map((item) => ({
          target: `progression-${item.id}`,
          focusedTarget: item.state === "completed" ? `acquired-progression-${item.id}` : `progression-${item.id}`,
          tabIndex: item.state === "completed" ? 0 : item.state === "in_progress" ? 1 : 2,
        })),
        ...me.progression.summary.milestones.map((item) => ({
          target: `milestone-${item.id}`,
          focusedTarget: `milestone-${item.id}`,
          tabIndex: item.state === "completed" ? 0 : item.state === "in_progress" ? 1 : 2,
        })),
      ];
      for (const deepLink of liveDeepLinks) {
        await page.evaluate((target) => {
          window.history.replaceState(window.history.state, "", `${window.location.pathname}#${target}`);
          window.dispatchEvent(new HashChangeEvent("hashchange"));
        }, deepLink.target);
        await expect(tabs.nth(deepLink.tabIndex)).toHaveAttribute("aria-selected", "true");
        await expect(page.locator(`[id="${deepLink.focusedTarget}"]`)).toBeFocused();
      }

      const historicalReceipt = me.reconciliationHistory[0];
      if (historicalReceipt) {
        const receiptResponsePromise = page.waitForResponse((response) => {
          const url = new URL(response.url());
          return url.pathname === "/api/gamification/me" && url.searchParams.get("receipt") === historicalReceipt.notificationId;
        });
        await openProtectedRoute(page, `/sections/gamification?receipt=${encodeURIComponent(historicalReceipt.notificationId)}`);
        const receiptResponse = await receiptResponsePromise;
        expect(receiptResponse.status()).toBe(200);
        const receiptPayload = await receiptResponse.json() as GamificationMePayload;
        expect(receiptPayload.reconciliationTarget?.notificationId).toBe(historicalReceipt.notificationId);
        expect(receiptPayload.reconciliationTarget?.receipt.userId).toBe(identity?.userId);
        await expect(page.locator("#gamification-reconciliation-history")).toBeVisible();
      }

      // Keyboard navigation
      await tabs.nth(0).click();
      await tabs.nth(0).focus();
      await page.keyboard.press("ArrowRight");
      await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("End");
      await expect(tabs.nth(4)).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("Home");
      await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");

      // Deferred deep link to #spogomi-collection + programmatic focus verification
      await openProtectedRoute(page, "/sections/gamification#spogomi-collection");
      await expect(tabs.nth(4)).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#spogomi-collection")).toBeVisible();
      await expect(page.locator("#spogomi-collection")).toBeFocused();
      await tabs.nth(2).click();
      await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
      await expect(page).not.toHaveURL(/#spogomi-collection$/);
      await page.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
      await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");

      // The client preference provider owns the rendered locale/theme attributes.
      await page.evaluate(() => window.localStorage.setItem("cleanmymap.locale", "en"));
      await page.reload();
      await waitForClerkSession(page);
      await expect(page.getByRole("tablist", { name: "Progress and rewards" })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Achievements" })).toBeVisible();
      await page.evaluate(() => window.localStorage.setItem("cleanmymap.locale", "fr"));
      await page.reload();
      await waitForClerkSession(page);
      await expect(page.getByRole("tablist", { name: "Progression et récompenses" })).toBeVisible();
      for (const theme of ["mixed", "dark"] as const) {
        await page.evaluate((value) => window.localStorage.setItem("cleanmymap.theme", value), theme);
        await page.reload();
        await waitForClerkSession(page);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      }

      // Display modes and responsive widths (390, 768, 1280, 1920)
      for (const mode of displayModes) {
        await page.evaluate((m) => {
          window.localStorage.setItem("cleanmymap.display_mode", m);
          document.documentElement.setAttribute("data-display-mode", m);
        }, mode);
        for (const width of [390, 768, 1280, 1920] as const) {
          await page.setViewportSize({ width, height: 900 });
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          expect(overflow, `Gamification horizontal overflow at ${width}px in ${mode}`).toBeLessThanOrEqual(1);
        }
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openProtectedRoute(page, "/sections/gamification#spogomi-collection");
      await expect(page.locator("#spogomi-collection")).toBeFocused();
    } finally {
      await context.close();
    }
  });

  test("serves Administration and Partenaires to the authorized Clerk admin", async ({ browser }, testInfo) => {
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      const role = await readClerkPublicRole(page);
      test.skip(role !== "admin", "requires an existing Clerk identity with explicit admin role metadata");
      await openProtectedRoute(page, "/admin");
      await expect(page.locator("#main-content")).toContainText("Cockpit opérationnel");
      await expect(page.locator("#main-content")).toContainText("Administrateur");
      await expect(page.locator("[data-auth-gate-card]")).toHaveCount(0);
      await assertWcag22Aa(page, testInfo, "authenticated admin cockpit");

      await openProtectedRoute(page, "/partners/dashboard");
      await expect(page.getByRole("heading", { name: "Gouvernance des partenariats" })).toBeVisible();
      await expect(page.locator("[data-partners-dashboard-access=denied]")).toHaveCount(0);
      await assertWcag22Aa(page, testInfo, "authenticated partner administration dashboard");
    } finally {
      await context.close();
    }
  });

  test("denies Administration and Partenaires to an authenticated non-privileged Clerk user", async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();

    try {
      const role = await readClerkPublicRole(page);
      test.skip(role === "admin" || role === "max", "requires an authenticated identity without admin or max role");

      await page.goto("/admin", { waitUntil: "domcontentloaded" });
      await waitForClerkSession(page);
      await expect(page.getByRole("heading", { name: "Accès administrateur requis", exact: true })).toBeVisible();
      await expect(page.locator("#main-content")).not.toContainText("Cockpit opérationnel");

      await page.goto("/partners/dashboard", { waitUntil: "domcontentloaded" });
      await waitForClerkSession(page);
      await expect(page.locator("[data-partners-dashboard-access=denied]")).toContainText("Accès de gouvernance refusé");
      await expect(page.getByRole("heading", { name: "Gouvernance des partenariats" })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("persists reconciliation and rules acknowledgements on ephemeral Supabase", async ({ browser }) => {
    test.skip(
      process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral",
      "Persistent acknowledgement writes run only in the authorized ephemeral Supabase lane.",
    );
    const identity = readClerkWorkerIdentity();
    if (!identity?.userId) throw new Error("The Clerk worker identity is required for the persisted gamification proof.");
    const supabase = createEphemeralSupabaseAdmin();
    const notificationId = randomUUID();
    const reconciliationId = randomUUID();
    const fixturePayload = {
      kind: "gamification_reconciliation_receipt",
      receipt: {
        reconciliationId,
        userId: identity.userId,
        occurredAt: new Date().toISOString(),
        previousRulesVersion: "e2e-fixture",
        currentRulesVersion: "e2e-fixture",
        previousRulesRevision: 0,
        currentRulesRevision: 0,
        xp: { before: 0, after: 0, delta: 0, gained: 0, removed: 0 },
        level: { before: null, after: null, changed: false, direction: "same" },
        progressions: { added: [], removed: [], changed: [] },
        badges: { unlocked: [], removed: [], upgraded: [], downgraded: [] },
        milestones: { unlocked: [], removed: [] },
        eventChanges: { addedCount: 0, updatedCount: 0, removedCount: 0 },
        catalogChanges: { newProgressionIds: [], newMilestoneIds: [], retiredMechanicIds: [] },
        reasonCategory: "data_correction",
        hasUserVisibleChanges: true,
      },
    };
    const inserted = await supabase.from("app_notifications").insert({
      id: notificationId,
      user_id: identity.userId,
      type: "gamification_reconciliation",
      title: "Reçu E2E de réconciliation",
      content: "Fixture isolée à la base éphémère pour valider l'acquittement persistant.",
      payload: fixturePayload,
    });
    if (inserted.error) throw new Error("Unable to insert the isolated gamification receipt fixture.");

    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();
    try {
      await openProtectedRoute(page, `/sections/gamification?receipt=${notificationId}`);
      const notice = page.getByTestId("gamification-reconciliation-notice");
      await expect(notice).toBeVisible();
      await expect(notice.getByRole("heading", { name: "Votre progression a été recalculée" })).toBeVisible();
      await expect(notice.getByRole("button", { name: /^(Compris|Got it)$/ })).toBeVisible();
      const acknowledgeResponse = await page.request.post("/api/gamification/me/acknowledge-reconciliation", {
        data: { notificationId },
      });
      expect(acknowledgeResponse.status()).toBe(200);

      const persistedReceipt = await supabase
        .from("app_notifications")
        .select("acknowledged_at")
        .eq("id", notificationId)
        .eq("user_id", identity.userId)
        .single();
      expect(persistedReceipt.error).toBeNull();
      expect(persistedReceipt.data?.acknowledged_at).toBeTruthy();

      const refreshedMe = await page.request.get(`/api/gamification/me?receipt=${notificationId}`);
      expect(refreshedMe.status()).toBe(200);
      const refreshedPayload = await refreshedMe.json() as GamificationMePayload;
      expect(refreshedPayload.reconciliationTarget?.notificationId).toBe(notificationId);
      expect(refreshedPayload.reconciliationHistory.find((entry) => entry.notificationId === notificationId)?.acknowledgedAt).toBeTruthy();

      const rulesAcknowledgement = await page.request.post("/api/gamification/me/acknowledge-rules-migration");
      expect(rulesAcknowledgement.status()).toBe(200);
      const rulesPayload = await rulesAcknowledgement.json() as { status: string; rulesRevision: number };
      expect(rulesPayload.status).toBe("ok");
      const persistedRules = await supabase
        .from("progression_profiles")
        .select("last_acknowledged_rules_revision")
        .eq("user_id", identity.userId)
        .single();
      expect(persistedRules.error).toBeNull();
      expect(persistedRules.data?.last_acknowledged_rules_revision).toBe(rulesPayload.rulesRevision);
    } finally {
      await context.close().catch(() => undefined);
      const removed = await supabase.from("app_notifications").delete().eq("id", notificationId).eq("user_id", identity.userId);
      if (removed.error) throw new Error("Unable to remove the isolated gamification receipt fixture.");
    }
  });
});
