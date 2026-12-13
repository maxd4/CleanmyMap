import { clerk } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

const ACTION_ID = "de71d335-77b6-4fc4-99db-0dec7197d090";

function editorAction(actionPhase: "pre_action" | "post_action_draft", finalizationEligible: boolean) {
  return {
    id: ACTION_ID,
    createdAt: "2026-11-01T08:00:00.000Z",
    status: "approved",
    reviewState: "not_required",
    publishedAt: "2026-11-01T09:00:00.000Z",
    actionPhase,
    finalizationEligible,
    preparationData: {},
    createdByClerkId: "user_test_owner",
    actorName: "Compte E2E",
    actionDate: "2026-11-22",
    actionTimezone: "Europe/Paris",
    eventStartAt: "2026-11-22T09:00:00.000Z",
    eventEndAt: "2026-11-22T10:00:00.000Z",
    locationLabel: "Lieu de test E2E",
    latitude: null,
    longitude: null,
    wasteKg: null,
    cigaretteButtsMeasurements: null,
    cigaretteButtsMassKg: null,
    cigaretteButtsVolumeLiters: null,
    cigaretteButtsCondition: null,
    cigaretteButtsKg: null,
    cigaretteButts: null,
    volunteersCount: null,
    collectorsCount: null,
    volunteerParticipation: null,
    durationMinutes: 60,
    eventStartTime: "10:00",
    eventEndTime: "11:00",
    notes: null,
    submissionMode: "complete",
    associationName: "Action spontanée",
    organizerType: "spontaneous",
    organizerId: null,
    organizerName: "Compte E2E",
    actionContext: null,
    actionContextSource: null,
    schoolContextConfirmed: null,
    organizerAccounts: [],
    groupJoinEnabled: true,
    accessMode: "public",
    participantAccounts: [],
    registrationStatuses: [],
    manualInvitationStatuses: [],
    confirmedParticipantAccounts: [],
    placeType: null,
    departureLocationLabel: "Lieu de test E2E",
    arrivalLocationLabel: null,
    routeStyle: null,
    routeAdjustmentMessage: null,
    wasteBreakdown: null,
    wasteMeasurementMethod: null,
    photos: null,
    visionEstimate: null,
    manualDrawing: null,
    geometrySource: null,
    recordType: "action",
  };
}

async function signIn(page: import("@playwright/test").Page) {
  const email = readClerkWorkerIdentity()?.email;
  if (!email) throw new Error("The official Clerk E2E user email was not provisioned.");
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
  await dismissRejectedCookieBanner(page);
}

async function installActionApi(page: import("@playwright/test").Page, phase: "pre_action" | "post_action_draft", eligible: boolean) {
  await page.route(`**/api/actions/${ACTION_ID}`, async (route) => {
    const request = route.request();
    if (request.method() === "PATCH") {
      const body = request.postDataJSON() as { actionPhase?: string };
      expect(body).toEqual({ actionPhase: "post_action_draft" });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", actionId: ACTION_ID, actionPhase: "post_action_draft" }) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "ok", action: editorAction(phase, eligible) }),
    });
  });
  await page.route(`**/api/actions/${ACTION_ID}/attendance-registry`, (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ actionId: ACTION_ID, entries: [], declared: { total: 3, adults: 3, retired: 0, children: 0 }, canMarkPresent: false }),
  }));
  await page.route(`**/api/actions/${ACTION_ID}/role-attestations`, (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ actionId: ACTION_ID, attestations: [], canManage: true }),
  }));
}

test.describe("protected pre-action to bilan lifecycle", () => {
  test("blocks both deep links before the event end and opens the same action after explicit confirmation", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installActionApi(page, "pre_action", false);
    await signIn(page);

    await page.goto(`/actions/new?space=bilan&actionId=${ACTION_ID}`);
    await expect(page.getByText("La pré-action reste ouverte")).toBeVisible();
    await expect(page.getByRole("button", { name: "Compléter le bilan" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Vérifier et transmettre" })).toHaveCount(0);

    await page.goto(`/actions/new?tab=after&actionId=${ACTION_ID}`);
    await expect(page.getByText("La pré-action reste ouverte")).toBeVisible();
    await expect(page.getByRole("button", { name: "Compléter le bilan" })).toHaveCount(0);

    await installActionApi(page, "pre_action", true);
    await page.goto(`/actions/new?space=bilan&actionId=${ACTION_ID}`);
    const completeButton = page.getByRole("button", { name: "Compléter le bilan" });
    await expect(completeButton).toBeVisible();
    await completeButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Vérifier et transmettre" })).toBeVisible();
  });

  test("shows the active rendezvous for each group on desktop, mobile, and the copied briefing", async ({ page }) => {
    await installActionApi(page, "pre_action", true);
    await page.route(`**/api/actions/${ACTION_ID}/day`, (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "ok",
        actionId: ACTION_ID,
        access: "organizer",
        action: {
          status: "approved",
          publishedAt: "2026-11-01T09:00:00.000Z",
          actionPhase: "pre_action",
          title: "Cleanwalk E2E",
          actionDate: "2026-11-22",
          locationLabel: "Berges",
          meetingPoint: "Place centrale",
          meetingTime: "10:00",
          eventStartTime: "10:00",
          eventEndTime: "11:00",
          organizerLabel: "Compte E2E",
          participantMessage: null,
          safetyInstructions: null,
          recommendedMaterials: null,
          materialsProvided: null,
          equipmentProvided: [],
          equipmentNotProvided: [],
          refreshmentsProvided: [],
          accessibility: null,
          accessibilityStatus: "not_evaluated",
          accessibilityConditionsSource: null,
          accessibilityConditionsVerifiedAt: null,
          accessibilityPausePlan: null,
          accessibilityEarlyDeparturePlan: null,
          accessibilityAlternativeMissions: [],
          accessibilityAlternativeRoute: null,
          acceptedBuddyLabel: null,
          route: {
            topology: "point_to_point",
            departureLabel: "Place centrale",
            arrivalLabel: "Quai sud",
            hasSelectedOperationalRoute: true,
            groups: [1, 2].map((groupIndex) => ({
              routeId: `active-group-${groupIndex}`,
              groupIndex,
              coordinates: [[48.85, 2.35 + groupIndex / 100], [48.86, 2.36 + groupIndex / 100]],
              meetingPoint: {
                coordinates: [48.855, 2.355 + groupIndex / 100],
                cumulativeDistanceKm: 0.67,
                progress: 0.5,
                estimatedDurationMinutes: 18,
                provenance: "final_geometry_midpoint",
              },
            })),
            targetDistanceKm: 1.2,
            networkDistanceKm: 1.4,
          },
          map: { latitude: null, longitude: null, geometrySource: null, hasGeometry: false },
        },
      }),
    }));
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://localhost:3000" });
    await signIn(page);

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/actions/new?space=day&actionId=${ACTION_ID}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("action-day-shell")).toBeVisible();
      await expect(page.getByText("Rendez-vous intermédiaire 48.85500, 2.36500", { exact: true })).toBeVisible();
      await expect(page.getByText("Rendez-vous intermédiaire 48.85500, 2.37500", { exact: true })).toBeVisible();
      await expect(page.getByText("Rendez-vous · groupe 1", { exact: true })).toBeVisible();
      await expect(page.getByText("Rendez-vous · groupe 2", { exact: true })).toBeVisible();
      await page.emulateMedia({ media: "print" });
      await expect(page.getByText("Rendez-vous intermédiaire 48.85500, 2.36500", { exact: true })).toBeVisible();
      await page.emulateMedia({ media: "screen" });
      await page.getByRole("button", { name: "Copier le briefing" }).click();
      await expect(page.getByRole("button", { name: "Briefing copié" })).toBeVisible();
      const copiedBriefing = await page.evaluate(() => navigator.clipboard.readText());
      expect(copiedBriefing).toContain("rendez-vous intermédiaire 48.85500, 2.36500");
      expect(copiedBriefing).toContain("rendez-vous intermédiaire 48.85500, 2.37500");
    }
  });
});
