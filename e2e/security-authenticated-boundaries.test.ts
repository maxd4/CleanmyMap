import { createClerkClient } from "@clerk/backend";
import { clerk } from "@clerk/testing/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";
import {
  buildTemporaryEmail,
  createTemporaryMetadata,
  resolveClerkRunArtifacts,
  TEMPORARY_OWNER,
} from "./clerk-lifecycle.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";
import { deleteManagedTemporaryUserIfOwned, removeConfirmedManagedUserMarkers } from "./clerk-managed-user-cleanup.mjs";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

// AUTH_SURFACE: PROTECTED_CLERK_CLIENT
// BROWSER_HARNESS: Clerk Development storageState + second temporary Clerk account
// HOST_URL: local http://localhost:3000 only

type ManagedUser = { version: 2; owner: string; lifecycle: string; userId: string; runId: string; campaignId: string };

const clerkArtifacts = resolveClerkRunArtifacts();
// Keep this test's recoverable ownership marker isolated from the organization
// lifecycle fixture, which uses clerkArtifacts.managedMember.
const managedMemberFile = path.join(clerkArtifacts.directory, "security-attacker.json");

function assertEphemeralTarget(): void {
  if (
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
    process.env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY"
  ) {
    throw new Error("Security boundary E2E requires the authorized ephemeral Supabase lane.");
  }
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!url) throw new Error("Ephemeral Supabase URL is required.");
  const hostname = new URL(url).hostname;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error("Security boundary E2E refused a non-local Supabase target.");
  }
}

function ephemeralAdmin(): SupabaseClient {
  assertEphemeralTarget();
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Ephemeral Supabase service role credentials are required.");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function readManagedPrimary() {
  const identity = readClerkWorkerIdentity();
  if (!identity || identity.lifecycle !== "TEMPORARY") {
    throw new Error("Security E2E requires the worker-scoped temporary Clerk identity.");
  }
  const raw = await readFile(clerkArtifacts.managedUser, "utf8");
  const parsed = JSON.parse(raw) as ManagedUser;
  if (
    parsed.version !== 2 || parsed.owner !== TEMPORARY_OWNER || parsed.lifecycle !== "TEMPORARY" ||
    !parsed.userId || parsed.userId !== identity.userId || parsed.runId !== identity.runId ||
    parsed.campaignId !== identity.campaignId || parsed.campaignId !== process.env.CMM_E2E_CLERK_CAMPAIGN_ID
  ) {
    throw new Error("Security E2E requires the harness-owned temporary Clerk account.");
  }
  return { ...parsed, email: identity.email };
}

async function signIn(page: Page, emailAddress: string): Promise<void> {
  await page.goto("/");
  await clerk.signIn({ page, emailAddress });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
}

async function readDmAsDatabaseUser(userId: string, messageId: string): Promise<number> {
  const escapedUserId = userId.replaceAll("'", "''");
  const escapedMessageId = messageId.replaceAll("'", "''");
  const result = await runLocalPsqlQuery(`begin; set local role authenticated; select set_config('request.jwt.claims', jsonb_build_object('sub', '${escapedUserId}', 'role', 'authenticated')::text, true); select count(*) from public.app_messages where id = '${escapedMessageId}'::uuid and channel_type = 'dm'; rollback;`, {
    errorLabel: "Unable to verify app_messages DM row-level security",
    tuplesOnly: true,
  });
  const countOutput = result.stdout.trim().split(/\s+/).filter((value) => /^\d+$/.test(value)).at(-1);
  const count = Number(countOutput);
  if (!Number.isInteger(count)) throw new Error("app_messages DM RLS proof returned no row count.");
  return count;
}

test("volunteer identity is denied administrative security routes", async ({ page }) => {
  const primary = await readManagedPrimary();
  await signIn(page, primary.email);
  expect(await page.evaluate(async () => (await fetch("/api/admin/codex-usage")).status)).toBe(403);
  expect(await page.evaluate(async () => (await fetch("/api/admin/operations")).status)).toBe(403);
});

test("authenticated security boundaries: horizontal isolation, vertical escalation, media, chat, reports, forbidden transitions and idempotence", async ({ page, browser }) => {
  test.setTimeout(180_000);
  assertEphemeralTarget();

  const primary = await readManagedPrimary();
  const backendToken = process.env.CMM_E2E_CLERK_DEV_BACKEND_TOKEN;
  if (!backendToken?.startsWith("sk_test_")) {
    throw new Error("Security E2E requires Clerk Development credentials.");
  }

  const client = createClerkClient({ secretKey: backendToken });
  const attackerRunId = `${primary.runId}-sec-${randomUUID()}`;
  const attackerEmail = buildTemporaryEmail(attackerRunId);
  const supabase = ephemeralAdmin();

  const privateActionId = randomUUID();
  const cancelledActionId = randomUUID();
  const reportActionId = randomUUID();
  const privateMediaId = randomUUID();
  const signalementId = randomUUID();
  const signalementMediaId = randomUUID();
  const nonParticipantUserId = randomUUID();
  let generationId = "";
  let shareId = "";
  const dmMessageId = randomUUID();
  const createdActionIds: string[] = [];

  let attackerId = "";
  const seededProfileIds = new Set<string>();
  let attackerContext: BrowserContext | null = null;
  let markerCreated = false;
  let primaryError: unknown;

  try {
    const attacker = await client.users.createUser({
      emailAddress: [attackerEmail],
      firstName: "Sec",
      lastName: "Attacker",
      skipPasswordRequirement: true,
      publicMetadata: {
        cleanmymapE2E: true,
        cleanmymapOwner: TEMPORARY_OWNER,
        cleanmymapLifecycle: "TEMPORARY",
        cleanmymapRunId: attackerRunId,
        cleanmymapCampaignId: primary.campaignId,
        role: "benevole",
        activeRole: "benevole",
        profileSetupCompleted: true,
        profileSetupVersion: 2,
      },
    });
    attackerId = attacker.id;
    await writeFile(
      managedMemberFile,
      JSON.stringify(createTemporaryMetadata({ userId: attackerId, runId: attackerRunId, campaignId: primary.campaignId })),
      { encoding: "utf8", mode: 0o600, flag: "wx" },
    );
    markerCreated = true;

    const today = new Date().toISOString().slice(0, 10);
    const originalLocationLabel = `E2E_SEC_PRIVATE_${privateActionId}`;

    const actionInsert = await supabase.from("actions").insert([
      {
        id: privateActionId,
        created_by_clerk_id: primary.userId,
        actor_name: "Owner E2E",
        action_date: "2030-07-01",
        duration_minutes: 30,
        location_label: originalLocationLabel,
        status: "pending",
        published_at: null,
        notes: `E2E_FIXTURE:security:v1:${privateActionId}`,
        type: "action",
        action_phase: "pre_action",
        access_mode: "invite_link",
        moderation_visibility: "visible",
      },
      {
        id: cancelledActionId,
        created_by_clerk_id: primary.userId,
        actor_name: "Owner E2E",
        action_date: "2030-07-02",
        duration_minutes: 30,
        location_label: `E2E_SEC_CANCELLED_${cancelledActionId}`,
        status: "cancelled",
        published_at: null,
        notes: `E2E_FIXTURE:security-cancelled:v1:${cancelledActionId}`,
        type: "action",
        action_phase: "pre_action",
        access_mode: "public",
        moderation_visibility: "visible",
        cancelled_at: new Date().toISOString(),
        cancelled_by_clerk_id: primary.userId,
        cancelled_from_status: "pending",
      },
      {
        id: reportActionId,
        created_by_clerk_id: primary.userId,
        actor_name: "Owner E2E",
        action_date: today,
        location_label: `E2E_SEC_REPORT_${reportActionId}`,
        latitude: 48.8566,
        longitude: 2.3522,
        waste_kg: 1,
        cigarette_butts: 1,
        duration_minutes: 15,
        volunteers_count: 1,
        status: "approved",
        published_at: new Date().toISOString(),
        notes: `E2E_FIXTURE:security-report:${reportActionId}`,
        type: "action",
        action_phase: "post_action_complete",
        access_mode: "public",
        moderation_visibility: "visible",
      },
    ]);
    if (actionInsert.error) throw new Error(`Action seed failed: ${actionInsert.error.message}`);

    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=", "base64");
    const actionStoragePath = `${privateActionId}/${privateMediaId}.png`;
    const actionObject = await supabase.storage.from("action-photos").upload(actionStoragePath, png, { contentType: "image/png", upsert: false });
    if (actionObject.error) throw new Error(`Action media Storage seed failed: ${actionObject.error.message}`);
    const mediaInsert = await supabase.from("action_media").insert({
      id: privateMediaId,
      action_id: privateActionId,
      created_by_clerk_id: primary.userId,
      client_upload_id: `sec-media-${privateMediaId}`,
      purpose: "route_reference",
      storage_bucket: "action-photos",
      storage_path: actionStoragePath,
      original_name: "secret-route.png",
      mime_type: "image/png",
      size_bytes: 128,
      sort_order: 0,
      upload_state: "ready",
    });
    if (mediaInsert.error) throw new Error(`Action media seed failed: ${mediaInsert.error.message}`);

    const spotInsert = await supabase.from("trash_spotter_spots").insert({
      id: signalementId,
      created_by_clerk_id: primary.userId,
      user_id: primary.userId,
      label: `E2E_SEC_SIGNAL_${signalementId}`,
      status: "new",
    });
    if (spotInsert.error) throw new Error(`Signalement fixture seed failed: ${spotInsert.error.message}`);
    const signalementStoragePath = `${signalementId}/${signalementMediaId}.png`;
    const signalementObject = await supabase.storage.from("signalement-evidence").upload(signalementStoragePath, png, { contentType: "image/png", upsert: false });
    if (signalementObject.error) throw new Error(`Signalement media Storage seed failed: ${signalementObject.error.message}`);
    const sigMediaInsert = await supabase.from("signalement_media").insert({
      id: signalementMediaId,
      signalement_id: signalementId,
      created_by_clerk_id: primary.userId,
      client_upload_id: `sec-sig-${signalementMediaId}`,
      storage_bucket: "signalement-evidence",
      storage_path: signalementStoragePath,
      original_name: "secret-signalement.png",
      mime_type: "image/png",
      size_bytes: 128,
      sort_order: 0,
      upload_state: "ready",
    });
    if (sigMediaInsert.error) throw new Error(`Signalement media seed failed: ${sigMediaInsert.error.message}`);

    const profileSeed = await supabase.from("profiles").upsert([
      { id: primary.userId, display_name: "E2E Security Owner" },
      { id: attackerId, display_name: "E2E Security Attacker" },
    ], { onConflict: "id", ignoreDuplicates: true }).select("id");
    if (profileSeed.error) throw new Error(`DM profile fixture seed failed: ${profileSeed.error.message}`);
    for (const profile of profileSeed.data ?? []) seededProfileIds.add(profile.id);

    const dmInsert = await supabase.from("app_messages").insert({
      id: dmMessageId,
      sender_id: primary.userId,
      recipient_id: attackerId,
      channel_type: "dm",
      content: `E2E_SEC_DM_${dmMessageId}`,
    });
    if (dmInsert.error) throw new Error(`DM seed failed: ${dmInsert.error.message}`);

    await signIn(page, primary.email);
    const ownerAction = await page.request.get(`/api/actions/${privateActionId}`);
    expect(ownerAction.status()).toBe(200);
    expect((await ownerAction.json() as { action?: { id?: string } }).action?.id).toBe(privateActionId);
    const ownerActionMedia = await page.request.get(`/api/actions/${privateActionId}/media?purpose=route_reference`);
    expect(ownerActionMedia.status()).toBe(200);
    const ownerActionMediaBody = await ownerActionMedia.json() as { items?: Array<{ id?: string }> };
    expect(ownerActionMediaBody.items?.some((item) => item.id === privateMediaId)).toBe(true);
    const ownerSignalementMedia = await page.request.get(`/api/signalements/${signalementId}/media`);
    expect(ownerSignalementMedia.status()).toBe(200);
    const ownerSignalementMediaBody = await ownerSignalementMedia.json() as { items?: Array<{ id?: string }> };
    expect(ownerSignalementMediaBody.items?.some((item) => item.id === signalementMediaId)).toBe(true);
    const reportGenerateResponse = await page.request.post("/api/reports/generations", {
      data: {
        input: { type: "single_action", actionId: reportActionId },
        detailLevel: "default",
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: true, detailedFiles: true },
        theme: "impact",
      },
    });
    expect(reportGenerateResponse.status()).toBe(200);
    const reportGenerated = await reportGenerateResponse.json() as { item?: { id?: string } };
    expect(reportGenerated.item?.id).toMatch(/^[0-9a-f-]{36}$/i);
    generationId = reportGenerated.item!.id!;
    expect((await page.request.get(`/api/reports/generations/${generationId}`)).status()).toBe(200);
    const ownerPdf = await page.request.get(`/api/reports/generations/${generationId}/pdf?theme=impact`);
    expect(ownerPdf.status()).toBe(200);
    expect(ownerPdf.headers()["content-type"]).toContain("application/pdf");
    const ownerShareResponse = await page.request.post(`/api/reports/generations/${generationId}/share`, {
      data: { theme: "impact", expiresInSeconds: 3600 },
    });
    expect(ownerShareResponse.status()).toBe(201);
    const ownerShare = await ownerShareResponse.json() as { share?: { id?: string } };
    expect(ownerShare.share?.id).toMatch(/^[0-9a-f-]{36}$/i);
    shareId = ownerShare.share!.id!;
    const { count: reportShareCountBeforeAttacker, error: reportShareCountError } = await supabase
      .from("report_generation_pdf_shares")
      .select("id", { count: "exact", head: true })
      .eq("generation_id", generationId);
    if (reportShareCountError) throw new Error(`Report share fixture verification failed: ${reportShareCountError.message}`);

    expect(await readDmAsDatabaseUser(primary.userId, dmMessageId)).toBe(1);
    expect(await readDmAsDatabaseUser(attackerId, dmMessageId)).toBe(1);
    expect(await readDmAsDatabaseUser(nonParticipantUserId, dmMessageId)).toBe(0);

    // Sign in Attacker in an isolated browser context
    attackerContext = await browser.newContext({
      storageState: createRejectedCookieConsentStorageState(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000"),
    });
    const attackerPage = await attackerContext.newPage();
    await signIn(attackerPage, attackerEmail);

    // 1. Horizontal access & ID substitution: Actions
    const actionGetStatus = await attackerPage.evaluate(async (id) => (await fetch(`/api/actions/${id}`)).status, privateActionId);
    expect([403, 404]).toContain(actionGetStatus);
    const actionPatchStatus = await attackerPage.evaluate(async (id) => (await fetch(`/api/actions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationLabel: "HIJACKED" }),
    })).status, privateActionId);
    expect([403, 404]).toContain(actionPatchStatus);
    const actionPublishStatus = await attackerPage.evaluate(async (id) => (await fetch(`/api/actions/${id}/publish`, { method: "POST" })).status, privateActionId);
    expect([403, 404]).toContain(actionPublishStatus);
    // VERTICAL ADMINISTRATIVE CONTROL: cancellation is an administrative route.
    const actionCancelStatus = await attackerPage.evaluate(async (id) => (await fetch(`/api/actions/${id}/cancel`, { method: "POST" })).status, privateActionId);
    expect([403, 404]).toContain(actionCancelStatus);

    // 2. Private Media: Actions & Signalements
    const actionMediaGet = await attackerPage.evaluate(async (id) => (await fetch(`/api/actions/${id}/media?purpose=route_reference`)).status, privateActionId);
    expect([403, 404]).toContain(actionMediaGet);
    const actionMediaDeleteIntent = await attackerPage.evaluate(async ({ id, mediaId }) => (await fetch(`/api/actions/${id}/media/intents`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operation: "remove_route_reference", mediaId }),
    })).status, { id: privateActionId, mediaId: privateMediaId });
    expect([403, 404]).toContain(actionMediaDeleteIntent);

    const sigMediaGet = await attackerPage.evaluate(async (id) => (await fetch(`/api/signalements/${id}/media`)).status, signalementId);
    expect([403, 404]).toContain(sigMediaGet);
    const sigMediaIntent = await attackerPage.evaluate(async (id) => (await fetch(`/api/signalements/${id}/media/intents`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ originalName: "evil.png", mimeType: "image/png", sizeBytes: 128, clientUploadId: crypto.randomUUID() }),
    })).status, signalementId);
    expect([403, 404]).toContain(sigMediaIntent);

    // 3. Horizontal access: Reports
    const reportGet = await attackerPage.evaluate(async (id) => (await fetch(`/api/reports/generations/${id}`)).status, generationId);
    expect([403, 404]).toContain(reportGet);
    const reportPdf = await attackerPage.evaluate(async (id) => (await fetch(`/api/reports/generations/${id}/pdf?theme=impact`)).status, generationId);
    expect([403, 404]).toContain(reportPdf);
    const reportShareCreate = await attackerPage.evaluate(async (id) => (await fetch(`/api/reports/generations/${id}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme: "impact", expiresInSeconds: 3600 }),
    })).status, generationId);
    expect([403, 404]).toContain(reportShareCreate);
    const reportShareRevoke = await attackerPage.evaluate(async ({ id, sid }) => (await fetch(`/api/reports/generations/${id}/share/${sid}`, {
      method: "DELETE",
    })).status, { id: generationId, sid: shareId });
    expect([403, 404]).toContain(reportShareRevoke);

    // The API intentionally rejects E2E recipients; evaluate the canonical table RLS directly
    // with an authenticated JWT subject so that this assertion proves conversation isolation.
    expect(await readDmAsDatabaseUser(nonParticipantUserId, dmMessageId)).toBe(0);

    // 5. Vertical privilege escalation: Volunteer calling Admin endpoints
    const adminCodexGet = await attackerPage.evaluate(async () => (await fetch("/api/admin/codex-usage")).status);
    expect(adminCodexGet).toBe(403);
    const adminCodexPost = await attackerPage.evaluate(async () => (await fetch("/api/admin/codex-usage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionCount: 1 }),
    })).status);
    expect(adminCodexPost).toBe(403);
    const adminOperationsGet = await attackerPage.evaluate(async () => (await fetch("/api/admin/operations")).status);
    expect(adminOperationsGet).toBe(403);

    // Verify zero persisted mutations after all attacker refusals
    const { data: actionAfter } = await supabase.from("actions").select("location_label, status, published_at").eq("id", privateActionId).single();
    expect(actionAfter).toEqual({ location_label: originalLocationLabel, status: "pending", published_at: null });
    const { data: mediaAfter } = await supabase.from("action_media").select("upload_state").eq("id", privateMediaId).single();
    expect(mediaAfter?.upload_state).toBe("ready");
    const { data: signalementMediaAfter } = await supabase.from("signalement_media").select("upload_state").eq("id", signalementMediaId).single();
    expect(signalementMediaAfter?.upload_state).toBe("ready");
    const { data: signalementAfter } = await supabase.from("trash_spotter_spots").select("status, label").eq("id", signalementId).single();
    expect(signalementAfter).toEqual({ status: "new", label: `E2E_SEC_SIGNAL_${signalementId}` });
    const { data: actionObjectsAfter } = await supabase.storage.from("action-photos").list(privateActionId, { search: `${privateMediaId}.png` });
    expect(actionObjectsAfter?.some((object) => object.name === `${privateMediaId}.png`)).toBe(true);
    const { data: signalementObjectsAfter } = await supabase.storage.from("signalement-evidence").list(signalementId, { search: `${signalementMediaId}.png` });
    expect(signalementObjectsAfter?.some((object) => object.name === `${signalementMediaId}.png`)).toBe(true);
    const { data: shareAfter } = await supabase.from("report_generation_pdf_shares").select("revoked_at").eq("id", shareId).single();
    expect(shareAfter?.revoked_at).toBeNull();
    const { count: reportShareCountAfterAttacker, error: reportShareCountAfterError } = await supabase
      .from("report_generation_pdf_shares")
      .select("id", { count: "exact", head: true })
      .eq("generation_id", generationId);
    if (reportShareCountAfterError) throw new Error(`Report share mutation verification failed: ${reportShareCountAfterError.message}`);
    expect(reportShareCountAfterAttacker).toBe(reportShareCountBeforeAttacker);
    const { data: reportAfter } = await supabase.from("report_generations").select("id, created_by_clerk_id").eq("id", generationId).single();
    expect(reportAfter).toEqual({ id: generationId, created_by_clerk_id: primary.userId });
    const { data: dmAfter } = await supabase.from("app_messages").select("id, content").eq("id", dmMessageId).single();
    expect(dmAfter).toEqual({ id: dmMessageId, content: `E2E_SEC_DM_${dmMessageId}` });

    // 6. Administrative publish refusal & double-submission / idempotence
    // This volunteer must be denied before a state transition can be evaluated.
    const ownerPublishDenied = await page.evaluate(async (id) => (await fetch(`/api/actions/${id}/publish`, { method: "POST" })).status, cancelledActionId);
    expect(ownerPublishDenied).toBe(403);
    const { data: cancelledAfter } = await supabase.from("actions").select("status, published_at").eq("id", cancelledActionId).single();
    expect(cancelledAfter).toEqual({ status: "cancelled", published_at: null });

    const idempotencyKey = `e2e-sec-idem-${randomUUID()}`;
    const idemPayload = {
      recordType: "action",
      associationName: "Action spontanée",
      organizerType: "spontaneous",
      actorName: "Owner E2E",
      actionDate: "2030-07-10",
      locationLabel: `E2E_SEC_IDEM_${idempotencyKey}`,
      latitude: 48.8566,
      longitude: 2.3522,
      volunteersCount: 1,
      volunteerParticipation: { childrenCount: 0, adultCount: 1, retiredCount: 0 },
      submissionMode: "quick",
      notes: `E2E_FIXTURE:security-idem:${idempotencyKey}`,
    };
    const firstCreate = await page.evaluate(async ({ key, body }) => {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => ({})) as { id?: string; error?: string; details?: unknown };
      return { status: response.status, id: json.id ?? null, error: json.error ?? null, details: json.details ?? null };
    }, { key: idempotencyKey, body: idemPayload });
    expect([200, 201], JSON.stringify(firstCreate)).toContain(firstCreate.status);
    expect(firstCreate.id).toMatch(/^[0-9a-f-]{36}$/i);
    createdActionIds.push(firstCreate.id!);

    const secondCreate = await page.evaluate(async ({ key, body }) => {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => ({})) as { id?: string; error?: string; details?: unknown };
      return { status: response.status, id: json.id ?? null, error: json.error ?? null, details: json.details ?? null };
    }, { key: idempotencyKey, body: idemPayload });
    expect([200, 201], JSON.stringify(secondCreate)).toContain(secondCreate.status);
    expect(secondCreate.id).toBe(firstCreate.id);

    const { data: idemRows } = await supabase
      .from("actions")
      .select("id, created_by_clerk_id")
      .eq("location_label", idemPayload.locationLabel)
      .eq("created_by_clerk_id", primary.userId);
    expect(idemRows?.length).toBe(1);
    expect(idemRows?.[0]).toEqual({ id: firstCreate.id, created_by_clerk_id: primary.userId });
    if (idemRows) {
      for (const row of idemRows) {
        if (!createdActionIds.includes(row.id)) createdActionIds.push(row.id);
      }
    }
  } catch (error) {
    primaryError = error;
  } finally {
    const cleanupErrors: unknown[] = [];
    if (attackerContext) {
      await attackerContext.close().catch((error) => cleanupErrors.push(error));
    }
    if (attackerId && markerCreated) {
      try {
        const result = await deleteManagedTemporaryUserIfOwned({
          client,
          markerPath: managedMemberFile,
          expectedRunId: attackerRunId,
          expectedCampaignId: primary.campaignId,
          expectedUserId: attackerId,
        });
        if (result.status !== "DELETE_CONFIRMED" && result.status !== "ALREADY_ABSENT") cleanupErrors.push(new Error(`Attacker Clerk cleanup was not confirmed: ${JSON.stringify(result)}.`));
        else await removeConfirmedManagedUserMarkers({ memberMarkerPath: managedMemberFile, results: { managedMember: result } });
      } catch (error) {
        cleanupErrors.push(error);
      }
    } else if (attackerId) cleanupErrors.push(new Error("Attacker managed-member marker was not created; the marker and temporary identity were preserved for recovery."));

    const allActionIds = [privateActionId, cancelledActionId, reportActionId, ...createdActionIds];
    let mediaStorageClean = true;
    for (const [bucket, path] of [["action-photos", `${privateActionId}/${privateMediaId}.png`], ["signalement-evidence", `${signalementId}/${signalementMediaId}.png`]] as const) {
      try {
        const result = await supabase.storage.from(bucket).remove([path]);
        if (result.error) {
          mediaStorageClean = false;
          cleanupErrors.push(new Error(`Unable to remove owned ${bucket} fixture object: ${result.error.message}`));
        } else {
          const separator = path.lastIndexOf("/");
          const remaining = await supabase.storage.from(bucket).list(path.slice(0, separator), { search: path.slice(separator + 1), limit: 100 });
          if (remaining.error || remaining.data?.some((object) => object.name === path.slice(separator + 1))) {
            mediaStorageClean = false;
            cleanupErrors.push(new Error(`Unable to verify removal of owned ${bucket} fixture object ${path}.`));
          }
        }
      } catch (error) { cleanupErrors.push(error); }
    }
    if (generationId) {
      try {
        const artifacts = await supabase.from("report_generation_pdf_artifacts").select("storage_path").eq("generation_id", generationId);
        if (artifacts.error) cleanupErrors.push(new Error(`Unable to inspect report PDF fixture paths: ${artifacts.error.message}`));
        else {
          for (const artifact of artifacts.data ?? []) {
            const result = await supabase.storage.from("reports").remove([artifact.storage_path]);
            if (result.error) cleanupErrors.push(new Error(`Unable to remove owned report PDF ${artifact.storage_path}: ${result.error.message}`));
            else {
              const separator = artifact.storage_path.lastIndexOf("/");
              const remaining = await supabase.storage.from("reports").list(artifact.storage_path.slice(0, separator), {
                search: artifact.storage_path.slice(separator + 1), limit: 100,
              });
              if (remaining.error || remaining.data?.some((object) => object.name === artifact.storage_path.slice(separator + 1))) {
                cleanupErrors.push(new Error(`Unable to verify removal of owned report PDF ${artifact.storage_path}.`));
              }
            }
          }
          if (!cleanupErrors.length) await runLocalPsqlQuery(`begin; set local role postgres; delete from public.report_generation_pdf_shares where generation_id = '${generationId}'::uuid; delete from public.report_generation_pdf_artifacts where generation_id = '${generationId}'::uuid; delete from public.report_generations where id = '${generationId}'::uuid; commit;`, { errorLabel: "Unable to clean up report metadata after its PDF Storage files" });
        }
      } catch (error) { cleanupErrors.push(error); }
    }
    const cleanups = [
      () => supabase.from("app_messages").delete().eq("id", dmMessageId),
      ...(seededProfileIds.size ? [() => {
        const profileIds = [...seededProfileIds].map((id) => `'${id.replaceAll("'", "''")}'`).join(", ");
        return runLocalPsqlQuery(`begin; set local role postgres; delete from public.profiles where id in (${profileIds}); commit;`, { errorLabel: "Unable to clean up security DM profile fixtures" });
      }] : []),
      ...(shareId ? [() => supabase.from("report_generation_pdf_shares").delete().eq("id", shareId)] : []),
      ...(mediaStorageClean ? [() => supabase.from("signalement_media").delete().eq("id", signalementMediaId), () => supabase.from("action_media").delete().eq("id", privateMediaId)] : []),
      () => supabase.from("trash_spotter_spots").delete().eq("id", signalementId),
      () => supabase.from("actions").delete().in("id", allActionIds),
    ];
    for (const run of cleanups) {
      try {
        const res = await run();
        if (res.error) cleanupErrors.push(new Error(res.error.message));
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (primaryError && cleanupErrors.length) throw new AggregateError([primaryError, ...cleanupErrors], "Security boundary scenario and cleanup failed.");
    if (primaryError) throw primaryError;
    if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "Security boundary E2E cleanup failed.");
  }
});
