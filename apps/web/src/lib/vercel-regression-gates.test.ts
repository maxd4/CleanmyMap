import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createFilesystemRepositoryView } from "../../../../scripts/checks/repository-view.mjs";
import {
  hasNearbyJustificationComment,
  scanVercelSurface,
} from "../../../../scripts/vercel-audit-core.mjs";

type DynamicPageEntry = {
  path: string;
  signals: string[];
};

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, "../../../..");
const baselinePath = path.join(repoRoot, "scripts", "vercel-api-routes-baseline.json");

type VercelJustification = {
  route?: string;
  introducedBy?: string;
  reason?: string;
  costContract?: string;
};

type VercelBaseline = {
  apiRouteCount?: number;
  apiRoutes?: string[];
  additionalChangeJustifications?: VercelJustification[];
};

function readBaseline(): VercelBaseline {
  const raw = fs.readFileSync(baselinePath, "utf8");
  return JSON.parse(raw) as VercelBaseline;
}

function scanFixture(files: Record<string, string>) {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-vercel-audit-"));

  try {
    for (const [relativePath, content] of Object.entries(files)) {
      const absolutePath = path.join(fixtureRoot, ...relativePath.split("/"));
      fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
      fs.writeFileSync(absolutePath, content, "utf8");
    }

    return scanVercelSurface({ view: createFilesystemRepositoryView(fixtureRoot) });
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
}

function assertJustifiedEntries(
  entries: string[],
  markerRegex: RegExp,
  label: string,
) {
  for (const relPath of entries) {
    const absPath = path.join(repoRoot, relPath);
    expect(
      hasNearbyJustificationComment(absPath, markerRegex),
      `${label} lacks a justification comment: ${relPath}`,
    ).toBe(true);
  }
}

describe("vercel regression gates", () => {
  const surface = scanVercelSurface();

  it("keeps the API route count stable until a change is justified", () => {
    const baseline = readBaseline();
    const baselineRoutes = baseline.apiRoutes ?? [];
    expect(baseline.apiRouteCount).toBe(baselineRoutes.length);
    expect(surface.apiRoutes).toEqual(baselineRoutes);
    expect(surface.apiRoutes.length).toBe(baselineRoutes.length);
  });

  it("documents the owners and contracts of newly ratified quest, media, report, and organization routes", () => {
    const expectedIntroductions = new Map([
      [
        "apps/web/src/app/api/gamification/quest/check-geo/route.ts",
        "WORKTREE-CANDIDATE",
      ],
      [
        "apps/web/src/app/api/gamification/quest/collab/route.ts",
        "WORKTREE-CANDIDATE",
      ],
      [
        "apps/web/src/app/api/gamification/quest/leaderboard/route.ts",
        "WORKTREE-CANDIDATE",
      ],
      [
        "apps/web/src/app/api/gamification/quest/final/submit/route.ts",
        "b3a2887e5b3bb18f03b2bbdc5ad0b690bd7cf38c",
      ],
      [
        "apps/web/src/app/api/gamification/quest/intro/route.ts",
        "b3a2887e5b3bb18f03b2bbdc5ad0b690bd7cf38c",
      ],
      [
        "apps/web/src/app/api/gamification/quest/keys/claim/route.ts",
        "b3a2887e5b3bb18f03b2bbdc5ad0b690bd7cf38c",
      ],
      [
        "apps/web/src/app/api/actions/[actionId]/attendance-registry/route.ts",
        "8c2c161f592ea57458af2251fad228abb1a78298",
      ],
      [
        "apps/web/src/app/api/actions/[actionId]/demographic-share-consent/route.ts",
        "5fab0af087780a4c0f360438650bea5ba76e2266",
      ],
      [
        "apps/web/src/app/api/users/profile/demographic-category/route.ts",
        "5fab0af087780a4c0f360438650bea5ba76e2266",
      ],
      [
        "apps/web/src/app/api/actions/[actionId]/accessibility-observations/route.ts",
        "188e08adab248645ee037b2d19076b01f8d7290a",
      ],
      [
        "apps/web/src/app/api/actions/[actionId]/media/[mediaId]/finalize/route.ts",
        "23abf71c8fb3bc7e459459c69596b8b28eaf74a2",
      ],
      [
        "apps/web/src/app/api/actions/[actionId]/media/intents/route.ts",
        "23abf71c8fb3bc7e459459c69596b8b28eaf74a2",
      ],
      [
        "apps/web/src/app/api/actions/[actionId]/media/route.ts",
        "23abf71c8fb3bc7e459459c69596b8b28eaf74a2",
      ],
      [
        "apps/web/src/app/api/actions/[actionId]/role-attestations/route.ts",
        "3fa9d62c47ee689f4b7042f4a308b293f43dfaa6",
      ],
      [
        "apps/web/src/app/api/personal-ai/imports/route.ts",
        "d035f6ee5337545634d38103109aff42cb6e07af",
      ],
      [
        "apps/web/src/app/api/personal-ai/budgets/route.ts",
        "b47d765a2e09ef9ee84a642515a4b611cd1f1645",
      ],
      [
        "apps/web/src/app/api/personal-ai/declarations/[id]/revisions/route.ts",
        "b47d765a2e09ef9ee84a642515a4b611cd1f1645",
      ],
      [
        "apps/web/src/app/api/admin/organizations/bootstrap/route.ts",
        "b4c5907cdd1e83de51a99098e9cb512d904e36e6",
      ],
      [
        "apps/web/src/app/api/organizations/route.ts",
        "b4c5907cdd1e83de51a99098e9cb512d904e36e6",
      ],
      [
        "apps/web/src/app/api/reports/ai-export/route.ts",
        "6ce460fbc79a99066a0f00de074a7fd977457808",
      ],
      [
        "apps/web/src/app/api/reports/export-quota/route.ts",
        "aabff0cce10b7a0d070133713603e156cf31b13c",
      ],
      [
        "apps/web/src/app/api/reports/organization/route.ts",
        "b4c5907cdd1e83de51a99098e9cb512d904e36e6",
      ],
      [
        "apps/web/src/app/api/reports/generations/[id]/csv/route.ts",
        "3a596b982c52915cda660317ace7c19b54afb4dd",
      ],
      [
        "apps/web/src/app/api/reports/generations/[id]/json/route.ts",
        "3a596b982c52915cda660317ace7c19b54afb4dd",
      ],
      [
        "apps/web/src/app/api/reports/generations/[id]/pdf/route.ts",
        "a0d844c3d803eb4eceabb093ca59352f317faa74",
      ],
      [
        "apps/web/src/app/api/reports/generations/[id]/publication/route.ts",
        "e0b1c95858b92061b6a4ba110a69fb3b26aff4a3",
      ],
      [
        "apps/web/src/app/api/reports/generations/[id]/share/[shareId]/route.ts",
        "30fde7b0110d09ba6c2b7e8e044f96b80114c3b0",
      ],
      [
        "apps/web/src/app/api/reports/generations/[id]/share/route.ts",
        "30fde7b0110d09ba6c2b7e8e044f96b80114c3b0",
      ],
      [
        "apps/web/src/app/api/reports/library/[id]/pdf/route.ts",
        "e0b1c95858b92061b6a4ba110a69fb3b26aff4a3",
      ],
      [
        "apps/web/src/app/api/reports/library/[id]/route.ts",
        "e0b1c95858b92061b6a4ba110a69fb3b26aff4a3",
      ],
      [
        "apps/web/src/app/api/reports/library/route.ts",
        "e0b1c95858b92061b6a4ba110a69fb3b26aff4a3",
      ],
      [
        "apps/web/src/app/api/reports/shared/[token]/route.ts",
        "30fde7b0110d09ba6c2b7e8e044f96b80114c3b0",
      ],
      [
        "apps/web/src/app/api/spogomi/events/[eventId]/volunteer-help-proposals/route.ts",
        "6ea855543fea156ae76114067dc8b446543f0874",
      ],
      [
        "apps/web/src/app/api/spogomi/events/[eventId]/volunteer-help-proposals/review/route.ts",
        "6ea855543fea156ae76114067dc8b446543f0874",
      ],
      [
        "apps/web/src/app/api/spogomi/events/[eventId]/team-referees/route.ts",
        "da2fe4ef73bf7a59ecc4c10825e11990399968aa",
      ],
    ]);
    const justifications = new Map(
      (readBaseline().additionalChangeJustifications ?? [])
        .filter((entry): entry is VercelJustification & { route: string } => Boolean(entry.route))
        .map((entry) => [entry.route, entry]),
    );

    for (const [route, introducedBy] of expectedIntroductions) {
      const entry = justifications.get(route);
      expect(entry, `${route} lacks baseline ownership metadata`).toBeDefined();
      expect(entry?.introducedBy, `${route} has an incorrect introduction owner`).toBe(introducedBy);
      expect(entry?.reason?.length, `${route} lacks a reason`).toBeGreaterThan(20);
      expect(entry?.costContract?.length, `${route} lacks a cost/security contract`).toBeGreaterThan(20);
      if (route.includes("personal-ai/")) {
        expect(entry?.costContract, `${route} must document private no-store responses`).toMatch(/private\/no-store/i);
      }
    }
  });

  it("requires a justification comment for force-dynamic pages", () => {
    assertJustifiedEntries(
      surface.forceDynamicPages,
      /export const dynamic\s*=\s*["']force-dynamic["']/,
      "force-dynamic page",
    );
  });

  it("requires a justification comment for API routes using no-store", () => {
    assertJustifiedEntries(surface.noStoreRoutes, /no-store/, "no-store route");
  });

  it("requires a justification comment for polling files", () => {
    assertJustifiedEntries(
      surface.pollingFiles,
      /(?:setInterval|refetchInterval)\s*\(/,
      "polling file",
    );
  });

  it("detects dynamic pages that inherit auth helpers through imports", () => {
    const onboardingPage = (surface.dynamicPages as DynamicPageEntry[]).find(
      (entry) => entry.path === "apps/web/src/app/onboarding/page.tsx",
    );

    expect(onboardingPage, "onboarding page should be classified as dynamic").toBeDefined();
    expect(onboardingPage?.signals).toEqual(
      expect.arrayContaining(["auth", "headers"]),
    );
  });

  it("does not propagate runtime signals through type-only imports and re-exports", () => {
    const fixture = scanFixture({
      "apps/web/src/app/type-import-space/page.tsx":
        'import type { AuthMarker } from "@/lib/auth-runtime";\n',
      "apps/web/src/app/type-import-tab/page.tsx":
        'import\ttype { AuthMarker } from "@/lib/auth-runtime";\n',
      "apps/web/src/app/type-export-space/page.tsx":
        'export type { AuthMarker } from "@/lib/auth-runtime";\n',
      "apps/web/src/app/type-export-tab/page.tsx":
        'export\ttype { AuthMarker } from "@/lib/auth-runtime";\n',
      "apps/web/src/lib/auth-runtime.ts":
        "export function auth() { return null; }\n",
    });

    expect(fixture.dynamicPages).toEqual([]);
  });

  it("keeps runtime static and dynamic imports in the dependency graph", () => {
    const fixture = scanFixture({
      "apps/web/src/app/runtime-static/page.tsx":
        'import\t{ auth }\tfrom "@/lib/auth-runtime";\n',
      "apps/web/src/app/runtime-export/page.tsx":
        'export\t{ auth }\tfrom "@/lib/auth-runtime";\n',
      "apps/web/src/app/runtime-dynamic/page.tsx":
        'const authModule = import\t("@/lib/auth-runtime");\nvoid authModule;\n',
      "apps/web/src/lib/auth-runtime.ts":
        "export function auth() { return null; }\n",
    });

    expect(fixture.dynamicPages).toEqual([
      { path: "apps/web/src/app/runtime-dynamic/page.tsx", signals: ["auth"] },
      { path: "apps/web/src/app/runtime-export/page.tsx", signals: ["auth"] },
      { path: "apps/web/src/app/runtime-static/page.tsx", signals: ["auth"] },
    ]);
  });
});
