import { createClerkClient } from "@clerk/backend";
import { clerk } from "@clerk/testing/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createRejectedCookieConsentStorageState, dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import {
  buildTemporaryEmail,
  createTemporaryMetadata,
  resolveClerkRunArtifacts,
  TEMPORARY_OWNER,
} from "./clerk-lifecycle.mjs";
import { deleteManagedTemporaryUserIfOwned, removeConfirmedManagedUserMarkers } from "./clerk-managed-user-cleanup.mjs";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

// AUTH_SURFACE: PROTECTED_CLERK_CLIENT
// BROWSER_HARNESS: Clerk Development storageState + isolated temporary Clerk account for persistent mutation
// AUTH_MODE: authenticated synthetic Clerk Development user
// HOST_URL: local http://localhost:3000 only
// PERSISTENCE: isolated temporary identity; verifies initially active visibility and leaderboard consent, their revocation after PATCH /api/account/age-band, reload persistence, age-band restoration, and that restoration does not silently re-consent

type ManagedUser = { version: 2; owner: string; lifecycle: string; userId: string; runId: string; campaignId: string };

const clerkArtifacts = resolveClerkRunArtifacts();
const managedMemberFile = clerkArtifacts.managedMember;

test.setTimeout(120_000);

function ephemeralAdmin() {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Ephemeral Supabase credentials are required for settings E2E.");
  const parsed = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(parsed.hostname)) {
    throw new Error("Settings E2E fixture may only mutate the ephemeral local Supabase lane.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

async function readManagedPrimary(): Promise<ManagedUser> {
  const identity = readClerkWorkerIdentity();
  if (!identity || identity.lifecycle !== "TEMPORARY") {
    throw new Error("Settings E2E requires the worker-scoped temporary Clerk identity.");
  }
  const raw = await readFile(clerkArtifacts.managedUser, "utf8");
  const parsed = JSON.parse(raw) as ManagedUser;
  if (
    parsed.version !== 2 || parsed.owner !== TEMPORARY_OWNER || parsed.lifecycle !== "TEMPORARY" ||
    !parsed.userId || parsed.userId !== identity.userId || parsed.runId !== identity.runId ||
    parsed.campaignId !== identity.campaignId || parsed.campaignId !== process.env.CMM_E2E_CLERK_CAMPAIGN_ID
  ) {
    throw new Error("Settings E2E requires the harness-owned temporary Clerk account.");
  }
  return parsed;
}

async function openSettings(page: Page): Promise<void> {
  const response = await page.goto("/reglages", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await dismissRejectedCookieBanner(page);
  await expect(page.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible({ timeout: 30_000 });
}

test("la surface reglages expose cinq rubriques et des contrôles ciblés", async ({ page }) => {
  await openSettings(page);
  for (const heading of [
    "Informations personnelles",
    "Identité publique",
    "Localisation",
    "Préférences",
    "Sécurité et données",
  ]) {
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("textbox", { name: "Handle public" })).toBeVisible();
  await expect(page.getByText("Un pseudonyme masque le nom affiché", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Consulter mon profil", exact: true })).toHaveAttribute("href", "/profil");
  await expect(page.locator('a[href="/onboarding/localisation"]')).toHaveCount(0);
});

test("la tranche d’âge révoque les consentements actifs et restaure le paramètre serveur isolément", async ({ browser }) => {
  test.skip(
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral",
    "Persistent settings writes run only in the authorized ephemeral Supabase lane.",
  );

  const primary = await readManagedPrimary();
  const backendToken = process.env.CMM_E2E_CLERK_DEV_BACKEND_TOKEN;
  if (!backendToken?.startsWith("sk_test_")) {
    throw new Error("Settings E2E requires Clerk Development credentials.");
  }

  const client = createClerkClient({ secretKey: backendToken });
  const tempRunId = `${primary.runId}-settings-${randomUUID()}`;
  const tempEmail = buildTemporaryEmail(tempRunId);
  const supabase = ephemeralAdmin();

  let tempUserId = "";
  let isolatedContext: BrowserContext | null = null;
  let isolatedPage: Page | null = null;
  let mutated = false;
  const consentActionId = randomUUID();
  let primaryError: unknown;

  try {
    const tempUser = await client.users.createUser({
      emailAddress: [tempEmail],
      firstName: "Settings",
      lastName: "Isolated",
      skipPasswordRequirement: true,
      publicMetadata: {
        cleanmymapE2E: true,
        cleanmymapOwner: TEMPORARY_OWNER,
        cleanmymapLifecycle: "TEMPORARY",
        cleanmymapRunId: tempRunId,
        cleanmymapCampaignId: primary.campaignId,
        role: "benevole",
        activeRole: "benevole",
        profileSetupCompleted: true,
        profileSetupVersion: 2,
      },
      privateMetadata: {
        cleanmymap_age_band: "15_or_over",
      },
    });
    tempUserId = tempUser.id;
    await writeFile(
      managedMemberFile,
      JSON.stringify(createTemporaryMetadata({ userId: tempUserId, runId: tempRunId, campaignId: primary.campaignId })),
      { encoding: "utf8", mode: 0o600, flag: "wx" },
    );

    const profileSeed = await supabase.from("profiles").upsert({
      id: tempUserId,
      display_name: "E2E Settings Temporary",
      leaderboard_public_opt_in: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (profileSeed.error) throw new Error(`Unable to seed isolated profile: ${profileSeed.error.message}`);
    const consentAction = await supabase.from("actions").insert({
      id: consentActionId,
      created_by_clerk_id: tempUserId,
      actor_name: "E2E Settings Temporary",
      action_date: new Date().toISOString().slice(0, 10),
      location_label: `E2E_SETTINGS_CONSENT_${consentActionId}`,
      status: "approved",
      published_at: new Date().toISOString(),
      notes: `E2E_FIXTURE:settings-consent:${consentActionId}`,
      type: "action",
      action_phase: "post_action_complete",
      moderation_visibility: "visible",
    });
    if (consentAction.error) throw new Error(`Unable to seed isolated consent action: ${consentAction.error.message}`);
    const activeConsent = await supabase.from("action_participant_visibility_consents").insert({
      action_id: consentActionId, user_id: tempUserId, consented_at: new Date().toISOString(), revoked_at: null, age_eligible: true,
    });
    if (activeConsent.error) throw new Error(`Unable to seed active isolated consent: ${activeConsent.error.message}`);
    const consentBefore = await supabase.from("action_participant_visibility_consents").select("consented_at, revoked_at, age_eligible").eq("action_id", consentActionId).eq("user_id", tempUserId).single();
    if (consentBefore.error) throw new Error(`Unable to verify active consent before revocation: ${consentBefore.error.message}`);
    expect(consentBefore.data?.consented_at).toBeTruthy();
    expect(consentBefore.data?.revoked_at).toBeNull();
    expect(consentBefore.data?.age_eligible).toBe(true);
    const profileBefore = await supabase.from("profiles").select("leaderboard_public_opt_in").eq("id", tempUserId).single();
    if (profileBefore.error) throw new Error(`Unable to verify active leaderboard consent before revocation: ${profileBefore.error.message}`);
    expect(profileBefore.data?.leaderboard_public_opt_in).toBe(true);

    const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
    isolatedContext = await browser.newContext({
      storageState: createRejectedCookieConsentStorageState(baseURL),
    });
    isolatedPage = await isolatedContext.newPage();
    await isolatedPage.goto("/");
    await clerk.signIn({ page: isolatedPage, emailAddress: tempEmail });
    await isolatedPage.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));

    await openSettings(isolatedPage);

    const initialGetResponse = await isolatedPage.request.get("/api/account/age-band");
    expect(initialGetResponse.status()).toBe(200);
    const initialServerState = (await initialGetResponse.json()) as { ageBand?: string };
    expect(initialServerState.ageBand).toBe("15_or_over");

    const ageGroup = isolatedPage.getByRole("radiogroup", { name: "Tranche d’âge pour les traitements facultatifs" });
    const under15Radio = ageGroup.getByRole("radio", { name: "Moins de 15 ans" });
    const over15Radio = ageGroup.getByRole("radio", { name: "15 ans ou plus" });
    await expect(over15Radio).toBeChecked();

    const savePromise = isolatedPage.waitForResponse((response) =>
      response.request().method() === "PATCH"
      && new URL(response.url()).pathname === "/api/account/age-band",
    );
    await under15Radio.click();
    const saveResponse = await savePromise;
    expect(saveResponse.status()).toBe(200);
    const saveBody = (await saveResponse.json()) as { ageBand?: string };
    expect(saveBody.ageBand).toBe("under_15");
    mutated = true;
    await expect(under15Radio).toBeChecked();

    const { data: revokedProfile, error: revokedProfileError } = await supabase
      .from("profiles")
      .select("leaderboard_public_opt_in")
      .eq("id", tempUserId)
      .single();
    if (revokedProfileError) throw new Error(`Unable to verify profile revocation: ${revokedProfileError.message}`);
    expect(revokedProfile?.leaderboard_public_opt_in).toBe(false);
    const consentAfter = await supabase.from("action_participant_visibility_consents").select("consented_at, revoked_at, age_eligible").eq("action_id", consentActionId).eq("user_id", tempUserId).single();
    if (consentAfter.error) throw new Error(`Unable to verify consent revocation: ${consentAfter.error.message}`);
    expect(consentAfter.data?.consented_at).toBeTruthy();
    expect(consentAfter.data?.revoked_at).toBeTruthy();
    expect(consentAfter.data?.age_eligible).toBe(false);

    await isolatedPage.reload({ waitUntil: "domcontentloaded" });
    await dismissRejectedCookieBanner(isolatedPage);
    await expect(isolatedPage.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible({ timeout: 30_000 });
    const reloadedGroup = isolatedPage.getByRole("radiogroup", { name: "Tranche d’âge pour les traitements facultatifs" });
    await expect(reloadedGroup.getByRole("radio", { name: "Moins de 15 ans" })).toBeChecked();

    const persistedGetResponse = await isolatedPage.request.get("/api/account/age-band");
    expect(persistedGetResponse.status()).toBe(200);
    const persistedServerState = (await persistedGetResponse.json()) as { ageBand?: string };
    expect(persistedServerState.ageBand).toBe("under_15");
  } catch (error) {
    primaryError = error;
  } finally {
    const cleanupErrors: unknown[] = [];
    if (mutated && isolatedPage) {
      try {
        const restoreGroup = isolatedPage.getByRole("radiogroup", { name: "Tranche d’âge pour les traitements facultatifs" });
        const restoreRadio = restoreGroup.getByRole("radio", { name: "15 ans ou plus" });
        const restorePromise = isolatedPage.waitForResponse((response) =>
          response.request().method() === "PATCH"
          && new URL(response.url()).pathname === "/api/account/age-band",
        );
        await restoreRadio.click();
        const restoreResponse = await restorePromise;
        if (restoreResponse.status() !== 200) {
          cleanupErrors.push(new Error(`Age-band restoration returned HTTP ${restoreResponse.status()}.`));
        } else {
          const restoreBody = (await restoreResponse.json()) as { ageBand?: string };
          if (restoreBody.ageBand !== "15_or_over") {
            cleanupErrors.push(new Error(`Age-band restoration returned ${String(restoreBody.ageBand)} instead of 15_or_over.`));
          } else {
            const restoredState = await isolatedPage.request.get("/api/account/age-band");
            const restoredBody = await restoredState.json().catch(() => ({})) as { ageBand?: string };
            if (restoredState.status() !== 200 || restoredBody.ageBand !== "15_or_over") cleanupErrors.push(new Error("Server did not confirm the restored 15_or_over age band."));
            const restoredProfile = await supabase.from("profiles").select("leaderboard_public_opt_in").eq("id", tempUserId).single();
            if (restoredProfile.error) cleanupErrors.push(new Error(`Unable to verify leaderboard consent after age-band restoration: ${restoredProfile.error.message}`));
            else if (restoredProfile.data?.leaderboard_public_opt_in !== false) cleanupErrors.push(new Error("Age-band restoration unexpectedly restored leaderboard consent."));
            const restoredConsent = await supabase.from("action_participant_visibility_consents").select("revoked_at, age_eligible").eq("action_id", consentActionId).eq("user_id", tempUserId).single();
            if (restoredConsent.error) cleanupErrors.push(new Error(`Unable to verify visibility consent after age-band restoration: ${restoredConsent.error.message}`));
            else if (!restoredConsent.data?.revoked_at || restoredConsent.data?.age_eligible !== false) cleanupErrors.push(new Error("Age-band restoration unexpectedly restored visibility consent."));
          }
        }
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (isolatedContext) {
      await isolatedContext.close().catch((error) => cleanupErrors.push(error));
    }
    if (tempUserId) {
      try {
        await runLocalPsqlQuery(
          `delete from public.actions where id = '${consentActionId}'::uuid;`,
          { errorLabel: "Unable to clean up isolated settings consent action" },
        );
      } catch (error) { cleanupErrors.push(error); }
      try {
        await runLocalPsqlQuery(
          `delete from public.profiles where id = '${tempUserId.replaceAll("'", "''")}';`,
          { errorLabel: "Unable to clean up isolated settings profile" },
        );
      } catch (error) {
        cleanupErrors.push(error);
      }
      try {
        const result = await deleteManagedTemporaryUserIfOwned({
          client,
          markerPath: managedMemberFile,
          expectedRunId: tempRunId,
          expectedCampaignId: primary.campaignId,
          expectedUserId: tempUserId,
        });
        if (result.status !== "DELETE_CONFIRMED" && result.status !== "ALREADY_ABSENT") cleanupErrors.push(new Error(`Temporary Clerk user cleanup was not confirmed: ${JSON.stringify(result)}.`));
        else await removeConfirmedManagedUserMarkers({ memberMarkerPath: managedMemberFile, results: { managedMember: result } });
      } catch (error) { cleanupErrors.push(error); }
    }
    if (primaryError && cleanupErrors.length) throw new AggregateError([primaryError, ...cleanupErrors], "Settings E2E scenario and cleanup failed.");
    if (primaryError) throw primaryError;
    if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "Settings E2E cleanup/restoration failed.");
  }
});

test("la surface reglages reste lisible sur mobile sans mutation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page);
  await expect(page.getByRole("heading", { name: "Informations personnelles", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sécurité et données", exact: true })).toBeVisible();
});
