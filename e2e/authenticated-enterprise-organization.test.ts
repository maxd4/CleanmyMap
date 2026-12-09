import { createClerkClient } from "@clerk/backend";
import { clerk } from "@clerk/testing/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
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

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const clerkArtifacts = resolveClerkRunArtifacts();
const managedMemberFile = clerkArtifacts.managedMember;

function assertEphemeralTarget(): void {
  if (
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
    process.env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY"
  ) throw new Error("Organization E2E fixtures require the authorized ephemeral Supabase lane.");

  const configuredUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const hostname = new URL(configuredUrl).hostname;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error("Organization E2E fixtures refused a non-local Supabase target.");
  }
}

function queryEphemeralDatabase(sql: string): void {
  assertEphemeralTarget();
  const localBinary = path.join(
    process.cwd(),
    "node_modules",
    ".bin",
    process.platform === "win32" ? "supabase.cmd" : "supabase",
  );
  const executable = existsSync(localBinary)
    ? localBinary
    : process.platform === "win32"
      ? "npx.cmd"
      : "npx";
  const args = existsSync(localBinary)
    ? ["db", "query", "--workdir", "apps/web", "--local", sql]
    : ["supabase", "db", "query", "--workdir", "apps/web", "--local", sql];
  const result = spawnSync(executable, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: false,
    windowsHide: true,
  });
  if (result.status !== 0) {
    const details = [result.error?.message, result.stderr, result.stdout]
      .filter((part): part is string => Boolean(part && part.trim()))
      .join(" | ")
      .slice(0, 600);
    throw new Error(
      `Synthetic organization fixture operation failed in ephemeral PostgreSQL (exit=${String(result.status)}): ${details || "no output"}`,
    );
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

    const seedStatements = [
      `insert into public.partner_onboarding_requests (
        id,submitted_by_user_id,organization_name,organization_type,legal_identity,
        contact_name,contact_channel,contact_details,motivation,status,creator_state
      ) values (
        ${quote(requestId)},${quote(primary.userId)},'E2E Synthetic Organization','entreprise',${quote(organizerRef)},
        'Synthetic contact','email','e2e@example.invalid','Ephemeral browser test','accepted','accepted'
      );`,
      `insert into public.partner_annuaire_entries (
        id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data
      ) values (${quote(entryId)},${quote(requestId)},'accepted',now(),'e2e-reviewer','{"name":"E2E Synthetic Organization"}');`,
      `insert into public.organizations (id,partner_entry_id,organizer_ref,verified_by_clerk_id)
      values (${quote(orgId)}::uuid,${quote(entryId)},${quote(organizerRef)},${quote(primary.userId)});`,
      `insert into public.partner_onboarding_requests (
        id,submitted_by_user_id,organization_name,organization_type,legal_identity,
        contact_name,contact_channel,contact_details,motivation,status,creator_state
      ) values (
        ${quote(independentRequestId)},${quote(memberId)},'E2E Independent Organization','entreprise',${quote(independentOrganizerRef)},
        'Synthetic contact','email','independent-e2e@example.invalid','Ephemeral isolation test','accepted','accepted'
      );`,
      `insert into public.partner_annuaire_entries (
        id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data
      ) values (${quote(independentEntryId)},${quote(independentRequestId)},'accepted',now(),'e2e-reviewer','{"name":"E2E Independent Organization"}');`,
      `insert into public.organizations (id,partner_entry_id,organizer_ref,verified_by_clerk_id)
      values (${quote(independentOrgId)}::uuid,${quote(independentEntryId)},${quote(independentOrganizerRef)},${quote(memberId)});`,
      `insert into public.organization_memberships (organization_id,clerk_user_id,member_role,state)
      values (${quote(orgId)}::uuid,${quote(primary.userId)},'owner','active');`,
      `insert into public.organization_memberships (organization_id,clerk_user_id,member_role,state)
      values (${quote(independentOrgId)}::uuid,${quote(memberId)},'owner','active');`,
      `insert into public.actions (
        id,created_by_clerk_id,actor_name,action_date,event_start_time,location_label,
        status,published_at,notes,type,action_phase,access_mode,moderation_visibility,organizer_type,organizer_id
      ) values (
        ${quote(actionId)}::uuid,${quote(primary.userId)},'E2E enterprise collection',date '2030-06-10',time '10:00',
        'E2E organization collection','approved',now(),'[cmm-meta]{"groupJoinEnabled":true}','action','pre_action','public','visible','company',${quote(organizerRef)}
      );`,
      `insert into public.actions (
        id,created_by_clerk_id,actor_name,action_date,event_start_time,location_label,
        status,published_at,notes,type,action_phase,access_mode,moderation_visibility,organizer_type,organizer_id
      ) values (
        ${quote(otherActionId)}::uuid,${quote(primary.userId)},'E2E other-site collection',date '2030-06-11',time '11:00',
        'E2E other-site collection','approved',now(),'[cmm-meta]{"groupJoinEnabled":true}','action','pre_action','invite_link','visible','company',${quote(organizerRef)}
      );`,
      `insert into public.action_organizations (action_id,organization_id,linked_by_clerk_id)
      values (${quote(actionId)}::uuid,${quote(orgId)}::uuid,${quote(primary.userId)});`,
      `insert into public.action_organizations (action_id,organization_id,linked_by_clerk_id)
      values (${quote(otherActionId)}::uuid,${quote(orgId)}::uuid,${quote(primary.userId)});`,
    ];
    for (const statement of seedStatements) {
      queryEphemeralDatabase(statement);
    }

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
    queryEphemeralDatabase(`update public.actions set status='approved',published_at=now(),review_state='approved' where id=${quote(internalActionId)}::uuid;`);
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
    queryEphemeralDatabase(`update public.report_generation_pdf_artifacts set status='ready',storage_path=${quote(`missing-e2e/${organizationGenerationId}.pdf`)},byte_size=8 where generation_id=${quote(organizationGenerationId)}::uuid and theme='impact';`);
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
    queryEphemeralDatabase(`do $$ begin if (select created_by_clerk_id from public.report_generation_pdf_artifacts where generation_id=${quote(organizationGenerationId)}::uuid and theme='impact') is distinct from ${quote(primary.userId)} then raise exception 'shared PDF recovery changed the original artifact owner'; end if; end $$;`);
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
    const primaryAndInternalIdsSql = [actionId, internalActionId].filter(Boolean).map((id) => `${quote(id)}::uuid`).join(",");
    const allActionIdsSql = [actionId, otherActionId, internalActionId].filter(Boolean).map((id) => `${quote(id)}::uuid`).join(",");
    const cleanupStatements = [
      `delete from public.organization_audit where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      `delete from public.organization_campaign_actions where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      `delete from public.report_generation_pdf_artifacts where generation_id in (select id from public.report_generations where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid));`,
      `delete from public.report_generations where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      `delete from public.organization_campaigns where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      ...(primaryAndInternalIdsSql ? [
        `delete from public.action_registrations where action_id in (${primaryAndInternalIdsSql});`,
        `delete from public.action_participants where action_id in (${primaryAndInternalIdsSql});`,
      ] : []),
      ...(allActionIdsSql ? [`delete from public.actions where id in (${allActionIdsSql});`] : []),
      `delete from public.action_organizations where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      `delete from public.organization_sites where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      `delete from public.organization_memberships where organization_id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      `delete from public.organizations where id in (${quote(orgId)}::uuid, ${quote(independentOrgId)}::uuid);`,
      `delete from public.partner_annuaire_entries where id=${quote(independentEntryId)};`,
      `delete from public.partner_onboarding_requests where id=${quote(independentRequestId)};`,
      `delete from public.partner_annuaire_entries where id=${quote(entryId)};`,
      `delete from public.partner_onboarding_requests where id=${quote(requestId)};`,
    ];
    for (const statement of cleanupStatements) {
      try {
        queryEphemeralDatabase(statement);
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
