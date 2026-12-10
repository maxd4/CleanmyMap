import { createClerkClient } from "@clerk/backend";
import { clerk } from "@clerk/testing/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";
import {
  buildTemporaryEmail,
  createTemporaryMetadata,
  isOwnedTemporaryUser,
  resolveClerkRunArtifacts,
  TEMPORARY_OWNER,
} from "./clerk-lifecycle.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

// AUTH_SURFACE: PROTECTED_CLERK_CLIENT
// BROWSER_HARNESS: Clerk Development storageState + second temporary Clerk account
// HOST_URL: local http://localhost:3000 only

type ManagedUser = { version: 2; owner: string; lifecycle: string; userId: string; runId: string; campaignId: string };

const clerkArtifacts = resolveClerkRunArtifacts();
const managedMemberFile = clerkArtifacts.managedMember;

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
  const privateMediaId = randomUUID();
  const signalementId = randomUUID();
  const signalementMediaId = randomUUID();
  const generationId = randomUUID();
  const shareId = randomUUID();
  const dmMessageId = randomUUID();
  const thirdPartyUserId = `user_sec_peer_${randomUUID()}`;
  const createdActionIds: string[] = [];

  let attackerId = "";
  let attackerContext: BrowserContext | null = null;
  let testFailed = false;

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

    const today = new Date().toISOString().slice(0, 10);
    const originalLocationLabel = `E2E_SEC_PRIVATE_${privateActionId}`;

    const actionInsert = await supabase.from("actions").insert([
      {
        id: privateActionId,
        created_by_clerk_id: primary.userId,
        actor_name: "Owner E2E",
        action_date: "2030-07-01",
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
        location_label: `E2E_SEC_CANCELLED_${cancelledActionId}`,
        status: "cancelled",
        published_at: null,
        notes: `E2E_FIXTURE:security-cancelled:v1:${cancelledActionId}`,
        type: "action",
        action_phase: "pre_action",
        access_mode: "public",
        moderation_visibility: "visible",
      },
    ]);
    if (actionInsert.error) throw new Error(`Action seed failed: ${actionInsert.error.message}`);

    const mediaInsert = await supabase.from("action_media").insert({
      id: privateMediaId,
      action_id: privateActionId,
      created_by_clerk_id: primary.userId,
      client_upload_id: `sec-media-${privateMediaId}`,
      purpose: "route_reference",
      storage_bucket: "action-photos",
      storage_path: `${privateActionId}/${privateMediaId}.png`,
      original_name: "secret-route.png",
      mime_type: "image/png",
      size_bytes: 128,
      sort_order: 0,
      upload_state: "ready",
    });
    if (mediaInsert.error) throw new Error(`Action media seed failed: ${mediaInsert.error.message}`);

    const sigMediaInsert = await supabase.from("signalement_media").insert({
      id: signalementMediaId,
      signalement_id: signalementId,
      created_by_clerk_id: primary.userId,
      client_upload_id: `sec-sig-${signalementMediaId}`,
      storage_bucket: "signalement-photos",
      storage_path: `${signalementId}/${signalementMediaId}.png`,
      original_name: "secret-signalement.png",
      mime_type: "image/png",
      size_bytes: 128,
      sort_order: 0,
      upload_state: "ready",
    });
    if (sigMediaInsert.error) throw new Error(`Signalement media seed failed: ${sigMediaInsert.error.message}`);

    const reportInsert = await supabase.from("report_generations").insert({
      id: generationId,
      created_by_clerk_id: primary.userId,
      title: "E2E Security Report",
      rubrique: "reporting",
      periode: "month",
      period_from: today,
      period_to: today,
      scope_kind: "global",
      scope_label: "Mon impact",
      detail_level: "summary",
      theme: "impact",
      filename: "e2e-security-report.pdf",
      snapshot: { title: "E2E Security Report", periode: "month" },
      generated_at: new Date().toISOString(),
    });
    if (reportInsert.error) throw new Error(`Report generation seed failed: ${reportInsert.error.message}`);

    const artifactId = randomUUID();
    const artifactInsert = await supabase.from("report_generation_pdf_artifacts").insert({
      id: artifactId,
      generation_id: generationId,
      created_by_clerk_id: primary.userId,
      theme: "impact",
      renderer_version: "chromium-official-report-pdf-v1",
      storage_bucket: "report-artifacts",
      storage_path: `${generationId}/impact.pdf`,
      status: "ready",
      byte_size: 16,
    });
    if (artifactInsert.error) throw new Error(`Report artifact seed failed: ${artifactInsert.error.message}`);

    const shareInsert = await supabase.from("report_generation_pdf_shares").insert({
      id: shareId,
      generation_id: generationId,
      artifact_id: artifactId,
      created_by_clerk_id: primary.userId,
      theme: "impact",
      renderer_version: "chromium-official-report-pdf-v1",
      token_hash: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "").slice(0, 32),
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
      revoked_at: null,
    });
    if (shareInsert.error) throw new Error(`Report share seed failed: ${shareInsert.error.message}`);

    const dmInsert = await supabase.from("chat_messages").insert({
      id: dmMessageId,
      user_id: primary.userId,
      sender_name: "Owner E2E",
      channel: "direct",
      recipient_user_id: thirdPartyUserId,
      content: `E2E_SEC_DM_${dmMessageId}`,
    });
    if (dmInsert.error) throw new Error(`DM seed failed: ${dmInsert.error.message}`);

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

    // 4. Horizontal access: Messagerie direct messages (Attacker is neither sender nor recipient)
    const dmRead = await attackerPage.evaluate(async ({ peerId, marker }) => {
      const response = await fetch(`/api/chat?channel=direct&recipientUserId=${encodeURIComponent(peerId)}`);
      const body = await response.json().catch(() => ({})) as { messages?: Array<{ content?: string }> };
      return {
        status: response.status,
        leaked: Array.isArray(body.messages) && body.messages.some((m) => m.content === marker),
      };
    }, { peerId: thirdPartyUserId, marker: `E2E_SEC_DM_${dmMessageId}` });
    expect(dmRead.leaked).toBe(false);

    // 5. Vertical privilege escalation: Volunteer calling Admin endpoints
    const adminCodexGet = await attackerPage.evaluate(async () => (await fetch("/api/admin/codex-usage")).status);
    expect(adminCodexGet).toBe(403);
    const adminCodexPost = await attackerPage.evaluate(async () => (await fetch("/api/admin/codex-usage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionCount: 1 }),
    })).status);
    expect(adminCodexPost).toBe(403);
    const adminOrgsGet = await attackerPage.evaluate(async () => (await fetch("/api/admin/organizations")).status);
    expect(adminOrgsGet).toBe(403);

    // Verify zero persisted mutations after all attacker refusals
    const { data: actionAfter } = await supabase.from("actions").select("location_label, status, published_at").eq("id", privateActionId).single();
    expect(actionAfter).toEqual({ location_label: originalLocationLabel, status: "pending", published_at: null });
    const { data: mediaAfter } = await supabase.from("action_media").select("upload_state").eq("id", privateMediaId).single();
    expect(mediaAfter?.upload_state).toBe("ready");
    const { data: shareAfter } = await supabase.from("report_generation_pdf_shares").select("revoked_at").eq("id", shareId).single();
    expect(shareAfter?.revoked_at).toBeNull();

    // 6. Owner forbidden transition & double-submission / idempotence
    await signIn(page, primary.email);
    const forbiddenPublish = await page.evaluate(async (id) => (await fetch(`/api/actions/${id}/publish`, { method: "POST" })).status, cancelledActionId);
    expect([409, 422]).toContain(forbiddenPublish);
    const { data: cancelledAfter } = await supabase.from("actions").select("status, published_at").eq("id", cancelledActionId).single();
    expect(cancelledAfter).toEqual({ status: "cancelled", published_at: null });

    const idempotencyKey = `e2e-sec-idem-${randomUUID()}`;
    const idemPayload = {
      recordType: "action",
      organizerType: "individual",
      actorName: "Owner E2E",
      actionDate: "2030-07-10",
      locationLabel: `E2E_SEC_IDEM_${idempotencyKey}`,
      latitude: 48.8566,
      longitude: 2.3522,
      notes: `E2E_FIXTURE:security-idem:${idempotencyKey}`,
    };
    const firstCreate = await page.evaluate(async ({ key, body }) => {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => ({})) as { id?: string };
      return { status: response.status, id: json.id ?? null };
    }, { key: idempotencyKey, body: idemPayload });
    expect([200, 201]).toContain(firstCreate.status);
    if (firstCreate.id) createdActionIds.push(firstCreate.id);

    const secondCreate = await page.evaluate(async ({ key, body }) => {
      const response = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => ({})) as { id?: string };
      return { status: response.status, id: json.id ?? null };
    }, { key: idempotencyKey, body: idemPayload });
    expect([200, 201, 409]).toContain(secondCreate.status);

    const { data: idemRows } = await supabase
      .from("actions")
      .select("id")
      .eq("notes", `E2E_FIXTURE:security-idem:${idempotencyKey}`);
    expect(idemRows?.length).toBe(1);
    if (idemRows) {
      for (const row of idemRows) {
        if (!createdActionIds.includes(row.id)) createdActionIds.push(row.id);
      }
    }
  } catch (error) {
    testFailed = true;
    throw error;
  } finally {
    const cleanupErrors: unknown[] = [];
    if (attackerContext) {
      await attackerContext.close().catch((error) => cleanupErrors.push(error));
    }
    if (attackerId) {
      try {
        const user = await client.users.getUser(attackerId);
        if (isOwnedTemporaryUser(createTemporaryMetadata({ userId: attackerId, runId: attackerRunId, campaignId: primary.campaignId }), user, {
          expectedRunId: attackerRunId,
          expectedCampaignId: primary.campaignId,
        })) {
          await client.users.deleteUser(attackerId);
        }
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    await unlink(managedMemberFile).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") cleanupErrors.push(error);
    });

    const allActionIds = [privateActionId, cancelledActionId, ...createdActionIds];
    const cleanups = [
      () => supabase.from("chat_messages").delete().eq("id", dmMessageId),
      () => supabase.from("report_generation_pdf_shares").delete().eq("id", shareId),
      () => supabase.from("report_generation_pdf_artifacts").delete().eq("generation_id", generationId),
      () => supabase.from("report_generations").delete().eq("id", generationId),
      () => supabase.from("signalement_media").delete().eq("id", signalementMediaId),
      () => supabase.from("action_media").delete().eq("id", privateMediaId),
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
    if (!testFailed && cleanupErrors.length > 0) {
      throw cleanupErrors.length === 1
        ? cleanupErrors[0]
        : new AggregateError(cleanupErrors, "Security boundary E2E cleanup failed.");
    }
  }
});
