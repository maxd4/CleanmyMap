import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createClerkClient } from "@clerk/backend";
import { clerk } from "@clerk/testing/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";
import {
  buildTemporaryEmail,
  createTemporaryMetadata,
  isOwnedTemporaryUser,
  resolveClerkRunArtifacts,
  TEMPORARY_OWNER,
} from "./clerk-lifecycle.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

type ManagedUser = { version: 2; owner: string; lifecycle: string; userId: string; runId: string; campaignId: string };
type ManagedPrimary = ManagedUser & { email: string };

const clerkArtifacts = resolveClerkRunArtifacts();
const managedMemberFile = clerkArtifacts.managedMember;

function assertEphemeralTarget(): { url: string; serviceRoleKey: string } {
  if (
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
    process.env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY"
  ) throw new Error("Organization E2E fixtures require the authorized ephemeral Supabase lane.");

  const configuredUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!configuredUrl || !serviceRoleKey) {
    throw new Error("Organization E2E fixtures require ephemeral Supabase URL and service_role credentials.");
  }
  const hostname = new URL(configuredUrl).hostname;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error("Organization E2E fixtures refused a non-local Supabase target.");
  }
  return { url: configuredUrl, serviceRoleKey };
}

function ephemeralAdmin(): SupabaseClient {
  const { url, serviceRoleKey } = assertEphemeralTarget();
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}

function assertSupabaseOk(result: { error: { message: string } | null }, label: string): void {
  if (result.error) {
    throw new Error(`Synthetic organization fixture operation failed in ephemeral PostgreSQL (${label}): ${result.error.message}`);
  }
}

async function readManagedPrimary(): Promise<ManagedPrimary> {
  const identity = readClerkWorkerIdentity();
  if (!identity || identity.lifecycle !== "TEMPORARY") {
    throw new Error("Organization E2E requires the worker-scoped temporary Clerk identity.");
  }
  const raw = await readFile(clerkArtifacts.managedUser, "utf8");
  const parsed = JSON.parse(raw) as ManagedUser;
  if (
    parsed.version !== 2 || parsed.owner !== TEMPORARY_OWNER || parsed.lifecycle !== "TEMPORARY" ||
    !parsed.userId || parsed.userId !== identity.userId || parsed.runId !== identity.runId ||
    parsed.campaignId !== identity.campaignId || parsed.campaignId !== process.env.CMM_E2E_CLERK_CAMPAIGN_ID
  ) throw new Error("Organization E2E requires the harness-owned temporary Clerk account.");
  return { ...parsed, email: identity.email };
}

async function signIn(page: Page, emailAddress: string): Promise<void> {
  await page.goto("/");
  await clerk.signIn({ page, emailAddress });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
}

test("two Clerk Development accounts share only their authorized organization workspace", async ({ page, browser }) => {
  assertEphemeralTarget();
  const primary = await readManagedPrimary();
  const backendToken = process.env.CMM_E2E_CLERK_DEV_BACKEND_TOKEN;
  if (!backendToken?.startsWith("sk_test_")) throw new Error("Organization E2E requires Clerk Development credentials.");

  const client = createClerkClient({ secretKey: backendToken });
  const secondRunId = `${primary.runId}-member-${randomUUID()}`;
  const memberEmail = buildTemporaryEmail(secondRunId);
  const primaryEmail = primary.email;
  const orgId = randomUUID();
  const independentOrgId = randomUUID();
  const requestId = randomUUID();
  const independentRequestId = randomUUID();
  const entryId = `e2e-org-${randomUUID()}`;
  const independentEntryId = `e2e-org-${randomUUID()}`;
  const organizerRef = `e2e-company-${randomUUID()}`;
  const independentOrganizerRef = `e2e-company-${randomUUID()}`;
  const actionId = randomUUID();
  const otherActionId = randomUUID();
  let internalActionId = "";
  let organizationGenerationId = "";
  let memberId = "";
  let foreignSiteId = "";
  let memberContext: BrowserContext | null = null;
  let testFailed = false;

  try {
    const primaryAccount = await client.users.getUser(primary.userId);
    await client.users.updateUserMetadata(primary.userId, {
      publicMetadata: {
        ...primaryAccount.publicMetadata,
        role: "benevole",
        activeRole: "benevole",
        profileSetupCompleted: true,
        profileSetupVersion: 2,
      },
    });
    const member = await client.users.createUser({
      emailAddress: [memberEmail],
      firstName: "E2E",
      lastName: "Collaborateur",
      skipPasswordRequirement: true,
      publicMetadata: {
        cleanmymapE2E: true,
        cleanmymapOwner: TEMPORARY_OWNER,
        cleanmymapLifecycle: "TEMPORARY",
        cleanmymapRunId: secondRunId,
        cleanmymapCampaignId: primary.campaignId,
        profileSetupCompleted: true,
        profileSetupVersion: 2,
      },
    });
    memberId = member.id;
    await writeFile(
      managedMemberFile,
      JSON.stringify(createTemporaryMetadata({ userId: memberId, runId: secondRunId, campaignId: primary.campaignId })),
      { encoding: "utf8", mode: 0o600, flag: "wx" },
    );

    const admin = ephemeralAdmin();
    const nowIso = new Date().toISOString();
    assertSupabaseOk(await admin.from("partner_onboarding_requests").insert([
      {
        id: requestId,
        submitted_by_user_id: primary.userId,
        organization_name: "E2E Synthetic Organization",
        organization_type: "entreprise",
        legal_identity: organizerRef,
        contact_name: "Synthetic contact",
        contact_channel: "email",
        contact_details: "e2e@example.invalid",
        motivation: "Ephemeral browser test",
        status: "accepted",
        creator_state: "accepted",
      },
      {
        id: independentRequestId,
        submitted_by_user_id: memberId,
        organization_name: "E2E Independent Organization",
        organization_type: "entreprise",
        legal_identity: independentOrganizerRef,
        contact_name: "Synthetic contact",
        contact_channel: "email",
        contact_details: "independent-e2e@example.invalid",
        motivation: "Ephemeral isolation test",
        status: "accepted",
        creator_state: "accepted",
      },
    ]), "insert partner_onboarding_requests");
    assertSupabaseOk(await admin.from("partner_annuaire_entries").insert([
      {
        id: entryId,
        source_request_id: requestId,
        publication_status: "accepted",
        reviewed_at: nowIso,
        reviewed_by_user_id: "e2e-reviewer",
        public_data: { name: "E2E Synthetic Organization" },
      },
      {
        id: independentEntryId,
        source_request_id: independentRequestId,
        publication_status: "accepted",
        reviewed_at: nowIso,
        reviewed_by_user_id: "e2e-reviewer",
        public_data: { name: "E2E Independent Organization" },
      },
    ]), "insert partner_annuaire_entries");
    assertSupabaseOk(await admin.from("organizations").insert([
      { id: orgId, partner_entry_id: entryId, organizer_ref: organizerRef, verified_by_clerk_id: primary.userId },
      { id: independentOrgId, partner_entry_id: independentEntryId, organizer_ref: independentOrganizerRef, verified_by_clerk_id: memberId },
    ]), "insert organizations");
    assertSupabaseOk(await admin.from("organization_memberships").insert([
      { organization_id: orgId, clerk_user_id: primary.userId, member_role: "owner", state: "active" },
      { organization_id: independentOrgId, clerk_user_id: memberId, member_role: "owner", state: "active" },
    ]), "insert organization_memberships");
    assertSupabaseOk(await admin.from("actions").insert([
      {
        id: actionId,
        created_by_clerk_id: primary.userId,
        actor_name: "E2E enterprise collection",
        action_date: "2030-06-10",
        event_start_time: "10:00",
        location_label: "E2E organization collection",
        status: "approved",
        published_at: nowIso,
        notes: '[cmm-meta]{"groupJoinEnabled":true}',
        type: "action",
        action_phase: "pre_action",
        access_mode: "public",
        moderation_visibility: "visible",
        organizer_type: "company",
        organizer_id: organizerRef,
      },
      {
        id: otherActionId,
        created_by_clerk_id: primary.userId,
        actor_name: "E2E other-site collection",
        action_date: "2030-06-11",
        event_start_time: "11:00",
        location_label: "E2E other-site collection",
        status: "approved",
        published_at: nowIso,
        notes: '[cmm-meta]{"groupJoinEnabled":true}',
        type: "action",
        action_phase: "pre_action",
        access_mode: "invite_link",
        moderation_visibility: "visible",
        organizer_type: "company",
        organizer_id: organizerRef,
      },
    ]), "insert actions");
    assertSupabaseOk(await admin.from("action_organizations").insert([
      { action_id: actionId, organization_id: orgId, linked_by_clerk_id: primary.userId },
      { action_id: otherActionId, organization_id: orgId, linked_by_clerk_id: primary.userId },
    ]), "insert action_organizations");

    await signIn(page, primaryEmail);
    await page.goto("/dashboard");
    expect(await page.evaluate(async organizationId => (await fetch(`/api/organizations?organizationId=${organizationId}`)).status, independentOrgId)).toBe(403);
    const workspaceLink = page.getByRole("link", { name: /Espace entreprise|Organization workspace/ });
    await expect(workspaceLink).toBeVisible();
    await workspaceLink.click();
    await expect(page.getByText(/Mon équipe|My team/)).toBeVisible();
    await expect(page.getByText(/Rôle actif : Bénévole|Active role: Volunteer/i)).toBeVisible();

    await page.getByRole("tab", { name: /Établissements|Locations/ }).click();
    await page.getByLabel(/Nouvel établissement|New location/).fill("E2E Local");
    await page.getByRole("button", { name: /^Ajouter$|^Add$/ }).click();
    await expect(page.getByText("E2E Local")).toBeVisible();
    await page.getByLabel(/Nouvel établissement|New location/).fill("E2E Autre site");
    await page.getByRole("button", { name: /^Ajouter$|^Add$/ }).click();
    await expect(page.getByText("E2E Autre site")).toBeVisible();
    await page.getByRole("tab", { name: /Collectes|Collections/ }).click();
    const localMove = page.getByLabel(/Déplacer l’établissement.*E2E organization collection|Move location.*E2E organization collection/);
    await localMove.selectOption({ label: "E2E Local" });
    const localSiteId = await localMove.inputValue();
    await page.getByRole("button", { name: /^Déplacer$|^Move$/ }).first().click();
    const otherMove = page.getByLabel(/Déplacer l’établissement.*E2E other-site collection|Move location.*E2E other-site collection/);
    await otherMove.selectOption({ label: "E2E Autre site" });
    foreignSiteId = await otherMove.inputValue();
    await page.getByRole("button", { name: /^Déplacer$|^Move$/ }).last().click();
    await expect.poll(async () => page.evaluate(async organizationId => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      const workspace = (await response.json()).workspace as { actions: Array<{ title: string; site_id: string | null }> };
      return Object.fromEntries(workspace.actions.map(action => [action.title, action.site_id]));
    }, orgId)).toMatchObject({ "E2E organization collection": localSiteId, "E2E other-site collection": foreignSiteId });

    await page.getByLabel(/^Établissement$|^Site$/).selectOption({ label: "E2E Local" });
    await page.getByRole("button", { name: /Créer une collecte|Create a collection/ }).click();
    const internalTitle = "E2E internal collection";
    await page.getByLabel("Titre de l’action").fill(internalTitle);
    await page.getByLabel("Date prévue").fill("2030-06-12");
    await page.getByLabel("Point de rendez-vous précis").fill("E2E Internal authorized site");
    await page.getByRole("option", { name: /Utiliser « E2E Internal authorized site »/ }).click();
    await page.getByRole("radio", { name: /Interne, réservée aux membres|Internal, organization members only/ }).check();
    const internalCreationResponse = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === "/api/actions");
    await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
    const createdInternalResponse = await internalCreationResponse;
    expect(createdInternalResponse.status()).toBe(201);
    const createdInternal = await createdInternalResponse.json() as { id?: string };
    expect(createdInternal.id).toMatch(/^[0-9a-f-]{36}$/i);
    internalActionId = createdInternal.id!;
    assertSupabaseOk(
      await admin.from("actions").update({ status: "approved", published_at: new Date().toISOString(), review_state: "approved" }).eq("id", internalActionId),
      "approve internal action",
    );
    await expect(page.getByText(internalTitle)).toBeVisible();
    await expect(page.getByLabel("Titre de l’action", { exact: true })).toHaveCount(0);
    const publicActionProjections = await page.evaluate(async actionId => {
      const [mapResponse, listResponse] = await Promise.all([
        fetch("/api/actions/map?types=action&status=approved&floorDate=all&limit=200"),
        fetch("/api/actions?types=action&status=approved&limit=200"),
      ]);
      const [mapPayload, listPayload] = await Promise.all([
        mapResponse.json() as Promise<{ items?: Array<{ id: string }> }>,
        listResponse.json() as Promise<{ items?: Array<{ id: string }> }>,
      ]);
      return {
        mapStatus: mapResponse.status,
        listStatus: listResponse.status,
        inMap: mapPayload.items?.some(item => item.id === actionId) ?? false,
        inList: listPayload.items?.some(item => item.id === actionId) ?? false,
      };
    }, internalActionId);
    expect(publicActionProjections).toEqual({ mapStatus: 200, listStatus: 200, inMap: false, inList: false });
    await expect.poll(async () => page.evaluate(async ({ organizationId, actionId }) => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      const workspace = (await response.json()).workspace as { actions: Array<{ id: string; site_id: string | null }> };
      return workspace.actions.find(action => action.id === actionId)?.site_id;
    }, { organizationId: orgId, actionId: internalActionId })).toBe(localSiteId);

    await page.getByRole("tab", { name: /Campagnes|Campaigns/ }).click();
    await page.getByLabel(/Nom|Name/).fill("E2E campagne multisite");
    await page.getByLabel(/Objectif facultatif|Optional target/).fill("1");
    await page.getByLabel(/Début|Starts/).fill("2026-01-01");
    await page.getByLabel(/Fin|Ends/).fill("2030-12-31");
    await page.getByRole("button", { name: /Créer un brouillon|Create draft/ }).click();
    const campaign = page.locator("article").filter({ has: page.getByRole("heading", { name: "E2E campagne multisite" }) });
    await campaign.getByRole("button", { name: /Activer|Activate/ }).click();
    await page.getByLabel(/Campagnes|Campaigns/).selectOption({ label: "E2E campagne multisite" });
    await page.getByLabel(/Collecte admissible|Eligible collection/).selectOption({ label: /E2E organization collection/ });
    await page.getByRole("button", { name: /Ajouter à la campagne|Add to campaign/ }).click();
    await page.getByRole("tab", { name: /Vue d’ensemble|Overview/ }).click();
    await expect(page.getByText("E2E campagne multisite")).toBeVisible();
    await expect(page.getByText("E2E organization collection")).toBeVisible();

    await page.getByRole("tab", { name: /Opportunités|Opportunities/ }).click();
    const opportunityProjection = await page.evaluate(async ({ eligibleId, privateId }) => {
      let cursor: string | null = null;
      const ids: string[] = [];
      let hasMore = true;
      let pages = 0;
      while (hasMore && pages < 20) {
        const query = new URLSearchParams({ view: "registration_opportunities", limit: "100" });
        if (cursor) query.set("cursor", cursor);
        const response = await fetch(`/api/actions/group-join?${query}`);
        if (!response.ok) return { status: response.status, eligible: false, private: false, partial: false };
        const page = await response.json() as { items: Array<{ id: string }>; nextCursor: string | null; hasMore: boolean; partialSource: boolean };
        ids.push(...page.items.map(item => item.id));
        cursor = page.nextCursor;
        hasMore = page.hasMore;
        pages += 1;
        if (page.partialSource) break;
      }
      return { status: 200, eligible: ids.includes(eligibleId), private: ids.includes(privateId), partial: hasMore };
    }, { eligibleId: actionId, privateId: otherActionId });
    expect(opportunityProjection).toEqual({ status: 200, eligible: true, private: false, partial: false });
    await page.getByRole("button", { name: "E2E Synthetic Organization" }).click();
    await expect(page.getByRole("dialog")).toContainText("E2E Synthetic Organization");
    await page.getByRole("button", { name: /Fermer la fiche|Close profile/ }).click();
    await page.getByRole("button", { name: /Actualiser|Refresh/ }).click();
    await expect(page.getByText("E2E organization collection")).toBeVisible();
    await page.getByRole("tab", { name: /^Communication$/ }).click();
    const communicationCollection = page.getByLabel(/^Collecte$|^Collection$/);
    await communicationCollection.selectOption({ label: /E2E organization collection/ });
    await expect(page.getByLabel(/Texte réutilisable|Reusable message/)).toBeVisible();
    await expect(page.getByLabel(/Texte réutilisable|Reusable message/)).toHaveValue(/E2E organization collection/);
    await page.getByRole("button", { name: /Afficher le QR code|Show QR code/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: /Fermer|Close/ }).last().click();
    await communicationCollection.selectOption({ label: /E2E other-site collection/ });
    let generatedInvitationWasCanonical = false;
    const invitationEndpoint = `**/api/actions/${otherActionId}/invite-link`;
    await page.route(invitationEndpoint, async route => {
      const response = await route.fetch();
      if (route.request().method() === "POST") {
        const body = await response.json() as { active?: boolean; url?: string };
        const actualUrl = typeof body.url === "string" ? new URL(body.url) : null;
        generatedInvitationWasCanonical = response.status() === 201 && body.active === true
          && Boolean(actualUrl && /^\/actions\/invite\/[A-Za-z0-9_-]{43}$/.test(actualUrl.pathname));
        await route.fulfill({ response, body: JSON.stringify({ ...body, url: "https://invite.invalid/redacted" }) });
      } else {
        await route.fulfill({ response });
      }
    });
    await page.getByRole("button", { name: /Générer le lien|Generate link/ }).click();
    const privateInvitation = page.locator("text=/^https?:\\/\\//").last();
    await expect(privateInvitation).toBeVisible();
    const privateInvitationUrl = await privateInvitation.textContent();
    expect(generatedInvitationWasCanonical).toBe(true);
    expect(privateInvitationUrl).toBe("https://invite.invalid/redacted");
    const revokedInvitationResponse = page.waitForResponse(response => response.request().method() === "DELETE" && new URL(response.url()).pathname === `/api/actions/${otherActionId}/invite-link`);
    await page.getByRole("button", { name: /Révoquer|Revoke/ }).click();
    expect((await revokedInvitationResponse).status()).toBe(200);
    await expect(page.getByText(privateInvitationUrl!, { exact: true })).toHaveCount(0);
    await expect(page.getByLabel(/Texte réutilisable|Reusable message/)).not.toHaveValue(/invite\.invalid\/redacted/);
    await page.unroute(invitationEndpoint);
    await page.getByRole("tab", { name: /Bilans RSE|Impact reports/ }).click();
    await page.getByLabel(/^Du$|^From$/).fill("2026-01-01");
    await page.getByLabel(/^Au$|^To$/).fill("2026-12-31");
    await page.getByRole("button", { name: /Calculer le bilan|Calculate report/ }).click();
    await expect(page.getByRole("region", { name: /Bilans RSE|RSE reports/ })).toContainText(/Collectes admissibles|Eligible collections/);
    const csvDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: /Exporter le CSV détaillé|Export detailed CSV/ }).click();
    expect((await csvDownload).suggestedFilename()).toBe("cleanmymap-bilan-entreprise.csv");
    await page.getByLabel(/^Établissement$|^Site$/).selectOption({ label: "E2E Local" });
    const generationResponse = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === "/api/reports/generations");
    await page.getByRole("button", { name: /Générer le PDF privé|Generate private PDF/ }).click();
    const generated = await generationResponse;
    expect(generated.status()).toBe(200);
    organizationGenerationId = (await generated.json()).item.id as string;
    expect(organizationGenerationId).toMatch(/^[0-9a-f-]{36}$/i);

    const workspaceTabs = [
      /Équipe|Team/, /Collectes|Collections/, /Établissements|Locations/, /Campagnes|Campaigns/,
      /Bilans RSE|Impact reports/, /Opportunités|Opportunities/, /^Communication$/, /Vue d’ensemble|Overview/,
    ];
    for (const width of [320, 390, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      for (const tabName of workspaceTabs) {
        const tab = page.getByRole("tab", { name: tabName });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
    }

    await page.getByRole("tab", { name: /Équipe|Team/ }).click();
    memberContext = await browser.newContext({
      storageState: createRejectedCookieConsentStorageState(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000"),
    });
    const memberPage = await memberContext.newPage();
    await signIn(memberPage, memberEmail);

    const foreignWorkspaceActions = await memberPage.evaluate(async ({ organizationId, actionId }) => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      const workspace = (await response.json()).workspace as { actions: Array<{ id: string }> };
      return { status: response.status, containsInternal: workspace.actions.some(action => action.id === actionId) };
    }, { organizationId: independentOrgId, actionId: internalActionId });
    expect(foreignWorkspaceActions).toEqual({ status: 200, containsInternal: false });
    const foreignJoinList = await memberPage.evaluate(async ({ organizationId, actionId }) => {
      const response = await fetch(`/api/actions/group-join?organizationId=${organizationId}`);
      const payload = await response.json() as { items: Array<{ id: string }> };
      return { status: response.status, containsInternal: payload.items.some(action => action.id === actionId) };
    }, { organizationId: independentOrgId, actionId: internalActionId });
    expect(foreignJoinList).toEqual({ status: 200, containsInternal: false });
    const internalPublicGet = await memberPage.evaluate(async actionId => (await fetch(`/api/actions/${actionId}/public`)).status, internalActionId);
    expect(internalPublicGet).toBe(404);
    const internalDirectRead = await memberPage.evaluate(async actionId => (await fetch(`/api/actions/${actionId}`)).status, internalActionId);
    expect([403, 404]).toContain(internalDirectRead);
    const internalDirectJoin = await memberPage.evaluate(async ({ actionId, organizationId }) => {
      const response = await fetch("/api/actions/group-join", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionId, organizationId }),
      });
      return response.status;
    }, { actionId: internalActionId, organizationId: independentOrgId });
    expect([403, 404]).toContain(internalDirectJoin);

    await page.locator('input[type="email"]').fill(memberEmail);
    await page.getByLabel(/^Rôle$|^Role$/).selectOption("site_manager");
    await page.getByLabel(/^Établissement$|^Site$/).selectOption({ label: "E2E Local" });
    await page.getByRole("button", { name: /Inviter|Invite/ }).click();
    await expect(page.getByText(/Compte sans nom.*(Gestionnaire de site|Site manager).*pending/)).toBeVisible();

    await memberPage.goto("/dashboard");
    const memberWorkspaceLink = memberPage.getByRole("link", { name: /Espace entreprise|Organization workspace/ });
    await expect(memberWorkspaceLink).toBeVisible();
    await memberWorkspaceLink.click();
    await expect(memberPage.getByText(/invitation \(|invitation \(/i)).toBeVisible();
    await memberPage.getByRole("button", { name: /Accepter|Accept/ }).click();
    await memberPage.getByLabel(/Organisation|Organization/).selectOption({ label: "E2E Synthetic Organization" });
    expect(await memberPage.evaluate(async organizationId => (await fetch(`/api/organizations?organizationId=${organizationId}`)).status, independentOrgId)).toBe(200);
    expect(await memberPage.evaluate(async organizationId => (await fetch(`/api/organizations?organizationId=${organizationId}`)).status, orgId)).toBe(200);
    await expect(memberPage.getByText(/Mon équipe|My team/)).toBeVisible();
    await memberPage.getByRole("tab", { name: /Bilans RSE|Impact reports/ }).click();
    const sharedHistory = await memberPage.evaluate(async ({ generationId, organizationId }) => {
      const history = await fetch(`/api/reports/generations?organizationId=${encodeURIComponent(organizationId)}`);
      const payload = await history.json() as { rows?: Array<{ id: string }> };
      return { status: history.status, containsGeneration: payload.rows?.some(item => item.id === generationId) ?? false };
    }, { generationId: organizationGenerationId, organizationId: orgId });
    expect(sharedHistory).toEqual({ status: 200, containsGeneration: true });
    await expect(memberPage.getByRole("link", { name: /Exporter le CSV|Export CSV/ })).toBeVisible();
    expect(await page.evaluate(async organizationId => (await fetch(`/api/reports/generations?organizationId=${organizationId}`)).status, independentOrgId)).toBe(403);
    // Both authorized managers request the same missing-object artifact at once;
    // the database row keeps its original creator through recovery.
    assertSupabaseOk(
      await admin.from("report_generation_pdf_artifacts").update({
        status: "ready",
        storage_path: `missing-e2e/${organizationGenerationId}.pdf`,
        byte_size: 8,
      }).eq("generation_id", organizationGenerationId).eq("theme", "impact"),
      "corrupt shared PDF artifact path",
    );
    const simultaneousPdf = await Promise.all([page, memberPage].map(managerPage => managerPage.evaluate(async generationId => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const response = await fetch(`/api/reports/generations/${generationId}/pdf?theme=impact`);
        if (response.status === 202) { await new Promise(resolve => setTimeout(resolve, 300)); continue; }
        const body = await response.arrayBuffer();
        return { status: response.status, type: response.headers.get("Content-Type"), size: body.byteLength, prefix: new TextDecoder().decode(body.slice(0, 5)) };
      }
      return { status: 202, type: null, size: 0, prefix: "" };
    }, organizationGenerationId)));
    expect(simultaneousPdf).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: 200, type: "application/pdf", prefix: "%PDF-" }),
      expect.objectContaining({ status: 200, type: "application/pdf", prefix: "%PDF-" }),
    ]));
    const artifactOwnerResult = await admin.from("report_generation_pdf_artifacts").select("created_by_clerk_id").eq("generation_id", organizationGenerationId).eq("theme", "impact").maybeSingle();
    assertSupabaseOk(artifactOwnerResult, "read shared PDF artifact owner");
    if (artifactOwnerResult.data?.created_by_clerk_id !== primary.userId) {
      throw new Error("shared PDF recovery changed the original artifact owner");
    }
    const historyCsv = await memberPage.evaluate(async generationId => {
      const response = await fetch(`/api/reports/generations/${generationId}/csv`);
      return { status: response.status, type: response.headers.get("Content-Type"), body: await response.text() };
    }, organizationGenerationId);
    expect(historyCsv.status).toBe(200);
    expect(historyCsv.type).toContain("text/csv");
    const originalPdfOwner = await page.evaluate(async generationId => {
      const response = await fetch(`/api/reports/generations/${generationId}/pdf?theme=impact`);
      return response.status;
    }, organizationGenerationId);
    expect(originalPdfOwner).toBe(200);
    await expect(memberPage.locator('input[type="email"]')).toHaveCount(0);
    await expect(memberPage.getByText(new RegExp(memberId, "i"))).toHaveCount(0);
    await memberPage.getByRole("tab", { name: /Collectes|Collections/ }).click();
    await expect(memberPage.getByText("E2E organization collection")).toBeVisible();
    await expect(memberPage.getByText("E2E internal collection")).toBeVisible();
    await expect(memberPage.getByText("E2E other-site collection")).toHaveCount(0);
    const internalJoinStatus = await memberPage.evaluate(async ({ actionId, organizationId }) => {
      const response = await fetch("/api/actions/group-join", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionId, operation: "join", organizationId }),
      });
      return response.status;
    }, { actionId: internalActionId, organizationId: orgId });
    expect([200, 201]).toContain(internalJoinStatus);
    const internalCancelStatus = await memberPage.evaluate(async ({ actionId, organizationId }) => {
      const response = await fetch(`/api/actions/${actionId}/group-join`, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId }),
      });
      return response.status;
    }, { actionId: internalActionId, organizationId: orgId });
    expect([200, 204]).toContain(internalCancelStatus);
    const foreignSiteReportStatus = await memberPage.evaluate(async ({ organizationId, foreignSiteId }) => {
      const response = await fetch("/api/reports/organization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: { organizationId, siteId: foreignSiteId, campaignId: null, from: "2026-01-01", to: "2026-12-31" },
          format: "summary",
        }),
      });
      return response.status;
    }, {
      organizationId: orgId,
      foreignSiteId,
    });
    expect(foreignSiteReportStatus).toBe(403);
    const upcomingTab = memberPage.getByRole("tab", { name: /À venir|Upcoming/ });
    await upcomingTab.focus();
    await upcomingTab.press("ArrowRight");
    await expect(memberPage.getByRole("tab", { name: /Mes inscriptions|My registrations/ })).toHaveAttribute("aria-selected", "true");
    await memberPage.keyboard.press("ArrowRight");
    await expect(memberPage.getByRole("tab", { name: /Historique|History/ })).toHaveAttribute("aria-selected", "true");
    await memberPage.keyboard.press("Home");
    await expect(upcomingTab).toHaveAttribute("aria-selected", "true");
    await memberPage.getByRole("button", { name: /Rejoindre|Join/ }).click();
    await memberPage.getByRole("button", { name: /Envoyer la demande|Send request/ }).click();
    await expect(memberPage.getByText(/En attente de validation|Pending approval/)).toBeVisible();
    await upcomingTab.press("ArrowRight");
    await expect(memberPage.getByRole("tab", { name: /Mes inscriptions|My registrations/ })).toHaveAttribute("aria-selected", "true");
    await memberPage.getByRole("button", { name: /Annuler l’inscription|Cancel registration/ }).click();
    await memberPage.getByRole("button", { name: /Annuler la demande|Cancel request/ }).click();
    await expect(memberPage.getByText(/Aucune inscription active|No active registration/)).toBeVisible();
    const forbiddenInviteStatus = await memberPage.evaluate(async ({ organizationId, email }) => {
      const response = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId,
          requestId: crypto.randomUUID(),
          operation: "invite",
          targetEmail: email,
          role: "member",
          siteId: null,
        }),
      });
      return response.status;
    }, { organizationId: orgId, email: `unauthorized-${secondRunId}@example.invalid` });
    expect(forbiddenInviteStatus).toBe(403);

    await page.reload();
    await page.getByRole("tab", { name: /Équipe|Team/ }).click();
    await page.getByRole("button", { name: /Révoquer|Revoke/ }).click();
    await expect.poll(() => memberPage.evaluate(async organizationId => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      return response.status;
    }, orgId)).toBe(403);
    expect(await memberPage.evaluate(async ({ generationId, organizationId }) => {
      const responses = await Promise.all([
        fetch(`/api/reports/generations?organizationId=${encodeURIComponent(organizationId)}`),
        fetch(`/api/reports/generations/${generationId}/csv`),
        fetch(`/api/reports/generations/${generationId}/pdf?theme=impact`),
      ]);
      return responses.map(response => response.status);
    }, { generationId: organizationGenerationId, organizationId: orgId })).toEqual([403, 403, 403]);
    expect(await page.evaluate(async organizationId => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      return response.status;
    }, orgId)).toBe(200);
    expect(await memberPage.evaluate(async organizationId => (await fetch(`/api/organizations?organizationId=${organizationId}`)).status, independentOrgId)).toBe(200);
  } catch (error) {
    testFailed = true;
    throw error;
  } finally {
    const cleanupErrors: unknown[] = [];
    await memberContext?.close().catch((error) => { cleanupErrors.push(error); });
    if (memberId) {
      try {
        const member = await client.users.getUser(memberId);
        if (isOwnedTemporaryUser(createTemporaryMetadata({ userId: memberId, runId: secondRunId, campaignId: primary.campaignId }), member, {
          expectedRunId: secondRunId,
          expectedCampaignId: primary.campaignId,
        })) {
          await client.users.deleteUser(memberId);
        }
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    await unlink(managedMemberFile).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") cleanupErrors.push(error);
    });
    const admin = ephemeralAdmin();
    const orgIds = [orgId, independentOrgId];
    const primaryAndInternalIds = [actionId, internalActionId].filter(Boolean);
    const allActionIds = [actionId, otherActionId, internalActionId].filter(Boolean);
    const generationRows = await admin.from("report_generations").select("id").in("organization_id", orgIds);
    if (generationRows.error) cleanupErrors.push(generationRows.error);
    const generationIds = (generationRows.data ?? []).map((row) => String(row.id));
    const cleanupSteps: Array<{ label: string; run: () => PromiseLike<{ error: { message: string } | null }> }> = [
      { label: "organization_audit", run: () => admin.from("organization_audit").delete().in("organization_id", orgIds) },
      { label: "organization_campaign_actions", run: () => admin.from("organization_campaign_actions").delete().in("organization_id", orgIds) },
      ...(generationIds.length ? [{ label: "report_generation_pdf_artifacts", run: () => admin.from("report_generation_pdf_artifacts").delete().in("generation_id", generationIds) }] : []),
      { label: "report_generations", run: () => admin.from("report_generations").delete().in("organization_id", orgIds) },
      { label: "organization_campaigns", run: () => admin.from("organization_campaigns").delete().in("organization_id", orgIds) },
      ...(primaryAndInternalIds.length ? [
        { label: "action_registrations", run: () => admin.from("action_registrations").delete().in("action_id", primaryAndInternalIds) },
        { label: "action_participants", run: () => admin.from("action_participants").delete().in("action_id", primaryAndInternalIds) },
      ] : []),
      ...(allActionIds.length ? [{ label: "actions", run: () => admin.from("actions").delete().in("id", allActionIds) }] : []),
      { label: "action_organizations", run: () => admin.from("action_organizations").delete().in("organization_id", orgIds) },
      { label: "organization_sites", run: () => admin.from("organization_sites").delete().in("organization_id", orgIds) },
      { label: "organization_memberships", run: () => admin.from("organization_memberships").delete().in("organization_id", orgIds) },
      { label: "organizations", run: () => admin.from("organizations").delete().in("id", orgIds) },
      { label: "partner_annuaire_entries", run: () => admin.from("partner_annuaire_entries").delete().in("id", [independentEntryId, entryId]) },
      { label: "partner_onboarding_requests", run: () => admin.from("partner_onboarding_requests").delete().in("id", [independentRequestId, requestId]) },
    ];
    for (const step of cleanupSteps) {
      try {
        assertSupabaseOk(await step.run(), `cleanup ${step.label}`);
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError);
      }
    }
    if (cleanupErrors.length > 0) {
      for (const cleanupError of cleanupErrors) {
        console.error("[enterprise-org E2E cleanup]", cleanupError);
      }
      if (!testFailed) {
        throw cleanupErrors.length === 1
          ? cleanupErrors[0]
          : new AggregateError(cleanupErrors, "Enterprise organization E2E cleanup failed.");
      }
    }
  }
});
