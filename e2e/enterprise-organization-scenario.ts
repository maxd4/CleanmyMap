import { createClerkClient } from "@clerk/backend";
import { clerk } from "@clerk/testing/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";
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
const publicDirectoryEntry = (name: string) => quote(JSON.stringify({
  name, legalIdentity: name, kind: "entreprise", types: [],
  description: "Synthetic public profile for the organization E2E fixture.",
  location: "Paris", lat: null, lng: null, coveredArrondissements: [], contributionTypes: [],
  verificationStatus: "en_cours", qualificationStatus: "contact_non_qualifie",
  availability: "Fixture", lastUpdatedAt: new Date().toISOString(),
}));
const clerkArtifacts = resolveClerkRunArtifacts();
const managedMemberFile = clerkArtifacts.managedMember;

function assertEphemeralTarget(): void {
  if (
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
    process.env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY"
  ) throw new Error("Organization E2E fixtures require the authorized ephemeral Supabase lane.");

  const configuredUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!configuredUrl) {
    throw new Error("Organization E2E fixtures require an ephemeral Supabase URL.");
  }
  const hostname = new URL(configuredUrl).hostname;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error("Organization E2E fixtures refused a non-local Supabase target.");
  }
}

async function queryEphemeralDatabase(sql: string, label: string): Promise<string> {
  assertEphemeralTarget();
  const result = await runLocalPsqlQuery(sql, {
    errorLabel: `Synthetic organization fixture operation failed in ephemeral PostgreSQL (${label})`,
    tuplesOnly: true,
  });
  return result.stdout.trim();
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

export async function exerciseEnterpriseOrganization({ page, browser }: { page: Page; browser: Browser }, collectionsOnly: boolean) {
  test.setTimeout(240_000);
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
  const organizerRef = randomUUID();
  const independentOrganizerRef = randomUUID();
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

    await queryEphemeralDatabase(`
      begin;
      select set_config('request.jwt.claims', '{"role":"service_role","sub":"e2e-enterprise-org"}', true);
      select set_config('request.jwt.claim.role', 'service_role', true);
      insert into public.partner_onboarding_requests (
        id, submitted_by_user_id, organization_name, organization_type, legal_identity,
        contact_name, contact_channel, contact_details, motivation, status, creator_state
      ) values
        (${quote(requestId)}, ${quote(primary.userId)}, 'E2E Synthetic Organization', 'entreprise', ${quote(organizerRef)},
         'Synthetic contact', 'email', 'e2e@example.invalid', 'Ephemeral browser test', 'accepted', 'accepted'),
        (${quote(independentRequestId)}, ${quote(memberId)}, 'E2E Independent Organization', 'entreprise', ${quote(independentOrganizerRef)},
         'Synthetic contact', 'email', 'independent-e2e@example.invalid', 'Ephemeral isolation test', 'accepted', 'accepted');
      insert into public.partner_annuaire_entries (
        id, source_request_id, publication_status, reviewed_at, reviewed_by_user_id, public_data
      ) values
        (${quote(entryId)}, ${quote(requestId)}, 'accepted', now(), 'e2e-reviewer', ${publicDirectoryEntry("E2E Synthetic Organization")}::jsonb),
        (${quote(independentEntryId)}, ${quote(independentRequestId)}, 'accepted', now(), 'e2e-reviewer', ${publicDirectoryEntry("E2E Independent Organization")}::jsonb);
      insert into public.organizer_directory_entries (
        id, name, normalized_name, organizer_type, created_by_clerk_id
      ) values
        (${quote(organizerRef)}, 'E2E Synthetic Organization', ${quote(`e2e synthetic organization ${organizerRef}`)}, 'company', ${quote(primary.userId)}),
        (${quote(independentOrganizerRef)}, 'E2E Independent Organization', ${quote(`e2e independent organization ${independentOrganizerRef}`)}, 'company', ${quote(memberId)});
      insert into public.organizations (id, partner_entry_id, organizer_ref, verified_by_clerk_id) values
        (${quote(orgId)}, ${quote(entryId)}, ${quote(organizerRef)}, ${quote(primary.userId)}),
        (${quote(independentOrgId)}, ${quote(independentEntryId)}, ${quote(independentOrganizerRef)}, ${quote(memberId)});
      insert into public.organization_memberships (organization_id, clerk_user_id, member_role, state) values
        (${quote(orgId)}, ${quote(primary.userId)}, 'owner', 'active'),
        (${quote(independentOrgId)}, ${quote(memberId)}, 'owner', 'active');
      insert into public.actions (
        id, created_by_clerk_id, actor_name, action_date, event_start_time, location_label, status, published_at,
        notes, type, action_phase, access_mode, moderation_visibility, organizer_type, organizer_id
      ) values
        (${quote(actionId)}, ${quote(primary.userId)}, 'E2E enterprise collection', '2030-06-10', '10:00',
         'E2E organization collection', 'approved', now(), '[cmm-meta]{"groupJoinEnabled":true}',
         'action', 'pre_action', 'public', 'visible', 'company', ${quote(organizerRef)}),
        (${quote(otherActionId)}, ${quote(primary.userId)}, 'E2E other-site collection', '2030-06-11', '11:00',
         'E2E other-site collection', 'approved', now(), '[cmm-meta]{"groupJoinEnabled":true}',
         'action', 'pre_action', 'invite_link', 'visible', 'company', ${quote(organizerRef)});
      insert into public.action_organizations (action_id, organization_id, linked_by_clerk_id) values
        (${quote(actionId)}, ${quote(orgId)}, ${quote(primary.userId)}),
        (${quote(otherActionId)}, ${quote(orgId)}, ${quote(primary.userId)});
      insert into public.action_organizers (action_id, organizer_clerk_id, organizer_label, is_primary) values
        (${quote(actionId)}, ${quote(primary.userId)}, 'E2E organization owner', true),
        (${quote(otherActionId)}, ${quote(primary.userId)}, 'E2E organization owner', true);
      commit;
    `, "seed organization fixtures");

    await signIn(page, primaryEmail);
    await page.goto("/dashboard");
    expect(await page.evaluate(async organizationId => (await fetch(`/api/organizations?organizationId=${organizationId}`)).status, independentOrgId)).toBe(403);
    await expect(page.getByText(/^(?:Rôle actif : Bénévole|Active role: Volunteer)$/i)).toBeVisible();
    const workspaceLink = page.getByRole("link", { name: /Espace entreprise|Organization workspace/ });
    await expect(workspaceLink).toBeVisible();
    await workspaceLink.click();
    await expect(page).toHaveURL(/\/sponsor-portal/, { timeout: 30_000 });
    await expect(page.getByText(/Mon équipe|My team/)).toBeVisible({ timeout: 15_000 });
    const managedActionProof = await page.evaluate(async ({ organizationId, actionId: managedId }) => {
      const [organizationResponse, actionResponse] = await Promise.all([
        fetch(`/api/organizations?organizationId=${organizationId}`),
        fetch(`/api/actions/${managedId}`),
      ]);
      const organizationPayload = await organizationResponse.json() as { workspace?: { actions?: Array<{ id: string; can_manage: boolean }> } };
      const actionPayload = await actionResponse.json() as { action?: { id: string } };
      return { organizationStatus: organizationResponse.status, canManage: organizationPayload.workspace?.actions?.find(item => item.id === managedId)?.can_manage, actionStatus: actionResponse.status, actionId: actionPayload.action?.id };
    }, { organizationId: orgId, actionId });
    expect(managedActionProof).toEqual({ organizationStatus: 200, canManage: true, actionStatus: 200, actionId });

    await page.getByRole("tab", { name: /Établissements|Locations/ }).click();
    await page.getByLabel(/Nouvel établissement|New location/).fill("E2E Local");
    await page.getByRole("button", { name: /^Ajouter$|^Add$/ }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "E2E Local" })).toBeVisible();
    await page.getByLabel(/Nouvel établissement|New location/).fill("E2E Autre site");
    await page.getByRole("button", { name: /^Ajouter$|^Add$/ }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "E2E Autre site" })).toBeVisible();
    await page.getByRole("tab", { name: /Collectes|Collections/ }).click();
    const localMove = page.getByLabel(/Déplacer l’établissement.*E2E organization collection|Move location.*E2E organization collection/);
    await localMove.selectOption({ label: "E2E Local" });
    const localSiteId = await localMove.inputValue();
    await localMove.locator("xpath=ancestor::form[1]").getByRole("button", { name: /^Déplacer$|^Move$/ }).click();
    const otherMove = page.getByLabel(/Déplacer l’établissement.*E2E other-site collection|Move location.*E2E other-site collection/);
    await otherMove.selectOption({ label: "E2E Autre site" });
    foreignSiteId = await otherMove.inputValue();
    await otherMove.locator("xpath=ancestor::form[1]").getByRole("button", { name: /^Déplacer$|^Move$/ }).click();
    await expect.poll(async () => page.evaluate(async organizationId => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      const workspace = (await response.json()).workspace as { actions: Array<{ title: string; site_id: string | null }> };
      return Object.fromEntries(workspace.actions.map(action => [action.title, action.site_id]));
    }, orgId)).toMatchObject({ "E2E organization collection": localSiteId, "E2E other-site collection": foreignSiteId });

    await page.getByRole("button", { name: /Créer une collecte|Create a collection/ }).click();
    const organizationSite = page.locator("#enterprise-panel-collections form").last().locator("select").last();
    await expect(organizationSite.locator("option", { hasText: "E2E Local" })).toHaveCount(1);
    await organizationSite.selectOption({ label: "E2E Local" });
    const internalTitle = "E2E internal collection";
    const internalVisibility = page.getByRole("radio", { name: /Interne, membres de l’organisation|Internal, organization members only/ });
    await expect(async () => {
      await internalVisibility.click();
      // The explanatory text is rendered from React state after hydration.
      await expect(page.getByText(/La collecte est réservée aux membres actifs|The collection is limited to active members/)).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(internalVisibility).toBeChecked();
    await expect(async () => {
      await page.locator("#before-departure-location").fill("E2E Internal authorized site");
      await expect(page.getByText("Adresse sans coordonnées", { exact: true })).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await page.locator("#before-departure-location").press("Escape");
    await expect(page.locator("#before-departure-location")).toHaveValue("E2E Internal authorized site");
    await expect(async () => {
      await page.getByLabel("Titre de l’action").fill(internalTitle);
      await page.getByLabel("Date prévue").fill("2030-06-12");
      await expect(page.getByLabel("Date prévue")).toHaveValue("2030-06-12", { timeout: 1_000 });
      await expect(page.getByLabel("Titre de l’action")).toHaveValue(internalTitle, { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: "Enregistrer le brouillon" })).toBeVisible();
    const saveDraft = page.getByRole("button", { name: "Enregistrer le brouillon" });
    const formValidity = await saveDraft.evaluate((button: HTMLButtonElement) => ({
      hasForm: Boolean(button.form),
      invalid: Array.from(button.form?.elements ?? [])
        .filter((element): element is HTMLInputElement => element instanceof HTMLInputElement && !element.validity.valid)
        .map(element => element.id || element.name || element.type),
    }));
    expect(formValidity).toEqual({ hasForm: true, invalid: [] });
    const internalCreationResponse = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === "/api/actions");
    await saveDraft.click();
    const createdInternalResponse = await internalCreationResponse.catch(async () => {
      const validationFields = await page.locator('[aria-invalid="true"]').evaluateAll(elements => elements.map(element => element.id || element.getAttribute("name") || element.tagName));
      const formError = await page.getByText(/Indiquez un titre pour enregistrer|Sélectionnez une structure ou un cadre|Indiquez le point de rendez-vous|La lecture du brouillon local/).count();
      throw new Error(`Action draft did not submit: invalid fields=${JSON.stringify(validationFields)}, known form error=${formError}`);
    });
    const createdInternalBody = await createdInternalResponse.text();
    expect(createdInternalResponse.status(), createdInternalBody).toBe(201);
    const createdInternal = JSON.parse(createdInternalBody) as { id?: string };
    expect(createdInternal.id).toMatch(/^[0-9a-f-]{36}$/i);
    internalActionId = createdInternal.id!;
    await queryEphemeralDatabase(`
      begin;
      select set_config('request.jwt.claims', '{"role":"service_role","sub":"e2e-enterprise-org"}', true);
      select set_config('request.jwt.claim.role', 'service_role', true);
      update public.actions set status = 'approved', published_at = now(), review_state = 'approved' where id = ${quote(internalActionId)};
      commit;
    `, "approve internal action");
    await expect(page.getByText(internalTitle).first()).toBeVisible();
    await expect(page.getByLabel("Titre de l’action", { exact: true })).toHaveCount(0);
    const publicActionProjections = await page.evaluate(async actionId => {
      const [mapResponse, listResponse] = await Promise.all([
        fetch("/api/actions/map?types=action&status=approved&floorDate=all&limit=200", { signal: AbortSignal.timeout(20_000) }),
        fetch("/api/actions?types=action&status=approved&limit=200", { signal: AbortSignal.timeout(20_000) }),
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

    // Detach and relink through the authenticated workspace without copying the Action.
    const collectionPanel = page.locator("#enterprise-panel-collections");
    const publicRow = collectionPanel.getByRole("listitem").filter({ hasText: "E2E organization collection" });
    page.once("dialog", dialog => { void dialog.accept(); });
    const detached = page.waitForResponse(response => response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/organizations"
      && response.request().postDataJSON()?.operation === "detach_action");
    await publicRow.getByRole("button", { name: /Retirer de l’organisation|Remove from organization/ }).click();
    expect((await detached).status()).toBe(200);
    await expect(publicRow).toHaveCount(0);
    const linkForm = collectionPanel.getByLabel(/Action admissible|Eligible action/).locator("xpath=ancestor::form[1]");
    await linkForm.getByLabel(/Action admissible|Eligible action/).selectOption(actionId);
    await linkForm.locator("select").nth(1).selectOption(localSiteId);
    const relinked = page.waitForResponse(response => response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/organizations"
      && response.request().postDataJSON()?.operation === "link_action");
    await linkForm.getByRole("button", { name: /^Rattacher$|^Link$/ }).click();
    expect((await relinked).status()).toBe(200);
    await expect(publicRow).toBeVisible();
    await expect.poll(async () => page.evaluate(async ({ organizationId, actionId }) => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      const workspace = (await response.json()).workspace as { actions: Array<{ id: string; site_id: string | null }> };
      return workspace.actions.filter(action => action.id === actionId).map(action => action.site_id);
    }, { organizationId: orgId, actionId: actionId })).toEqual([localSiteId]);

    if (!collectionsOnly) {
      await page.getByRole("tab", { name: /Campagnes|Campaigns/ }).click();
      await page.getByLabel(/Nom|Name/).fill("E2E campagne multisite");
      await page.getByLabel(/Objectif facultatif|Optional target/).fill("1");
      await page.getByLabel(/Début|Starts/).fill("2026-01-01");
      await page.getByLabel(/Fin|Ends/).fill("2030-12-31");
      await page.getByRole("button", { name: /Créer un brouillon|Create draft/ }).click();
      const campaign = page.locator("article").filter({ has: page.getByRole("heading", { name: "E2E campagne multisite" }) });
      await campaign.getByRole("button", { name: /Activer|Activate/ }).click();
      await page.locator("#enterprise-panel-campaigns").getByLabel(/Campagnes|Campaigns/).selectOption({ label: "E2E campagne multisite" });
      await page.getByLabel(/Collecte admissible|Eligible collection/).selectOption({ label: "E2E organization collection" });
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
          const response = await fetch(`/api/actions/group-join?${query}`, { signal: AbortSignal.timeout(20_000) });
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
      await page.getByLabel(/Rechercher une structure|Search for an organization/).fill("E2E Synthetic Organization");
      await page.getByRole("button", { name: "E2E Synthetic Organization" }).click();
      await expect(page.getByRole("dialog")).toContainText("E2E Synthetic Organization");
      await page.getByRole("button", { name: /Fermer la fiche|Close profile/ }).click();
      await page.getByRole("heading", { name: /Collectes publiques ouvertes|Open public collections/ })
        .locator("..")
        .getByRole("button", { name: /Actualiser|Refresh/ })
        .click();
      await expect(page.getByText("E2E organization collection")).toBeVisible();
      const communicationTab = page.getByRole("tab", { name: /^Communication$/ });
      await communicationTab.click();
      await expect(communicationTab).toHaveAttribute("aria-selected", "true");
      const communicationPanel = page.getByRole("tabpanel", { name: /^Communication$/ });
      await expect(communicationPanel).toBeVisible();
      await expect(communicationTab).toHaveAttribute("aria-controls", await communicationPanel.getAttribute("id"));
      await expect(communicationPanel.getByRole("heading", { name: /Préparer une invitation|Prepare an invitation/ })).toBeVisible();
      const communicationCollection = communicationPanel.getByRole("combobox", { name: /Collecte pour préparer une invitation|Collection for invitation preparation/ });
      await communicationCollection.selectOption(actionId);
      await expect(page.getByLabel(/Texte réutilisable|Reusable message/)).toBeVisible();
      await expect(page.getByLabel(/Texte réutilisable|Reusable message/)).toHaveValue(/E2E organization collection/);
      await page.getByRole("button", { name: /Afficher le QR code|Show QR code/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await communicationCollection.selectOption(otherActionId);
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
      const invitationCreationResponse = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === `/api/actions/${otherActionId}/invite-link`);
      await page.getByRole("button", { name: /Générer le lien|Generate link/ }).click();
      expect((await invitationCreationResponse).status()).toBe(201);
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

    }

    const workspaceTabs = collectionsOnly ? [ /Équipe|Team/, /Collectes|Collections/, /Établissements|Locations/ ] : [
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
    const invitationForm = page.locator('input[type="email"]').locator("xpath=ancestor::form[1]");
    await invitationForm.locator("select").nth(0).selectOption("site_manager");
    await invitationForm.locator("select").nth(1).selectOption({ label: "E2E Local" });
    const invitationResponse = page.waitForResponse(response => response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/organizations"
      && response.request().postDataJSON()?.operation === "invite");
    await page.getByRole("button", { name: /Inviter|Invite/ }).click();
    expect((await invitationResponse).status()).toBe(200);
    await expect(page.getByRole("listitem").filter({ hasText: /(?:Gestionnaire de site|Site manager).*pending/ })).toBeVisible();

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
    if (!collectionsOnly) {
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
      await queryEphemeralDatabase(
        `update public.report_generation_pdf_artifacts set status = 'ready', storage_path = ${quote(`missing-e2e/${organizationGenerationId}.pdf`)}, byte_size = 8 where generation_id = ${quote(organizationGenerationId)} and theme = 'impact';`,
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
      const artifactOwner = await queryEphemeralDatabase(
        `select created_by_clerk_id from public.report_generation_pdf_artifacts where generation_id = ${quote(organizationGenerationId)} and theme = 'impact' limit 1;`,
        "read shared PDF artifact owner",
      );
      if (artifactOwner !== primary.userId) {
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
    }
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
    if (!collectionsOnly) {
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
    }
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
    const publicCancellation = memberPage.waitForResponse(response => response.request().method() === "DELETE"
      && new URL(response.url()).pathname === `/api/actions/${actionId}/group-join`);
    await memberPage.getByRole("button", { name: /Annuler la demande|Cancel request/ }).click();
    const cancelledPublic = await publicCancellation;
    expect(cancelledPublic.status()).toBe(200);
    expect(await cancelledPublic.json()).toMatchObject({ actionId, participationStatus: "cancelled" });
    await expect(memberPage.getByRole("tabpanel", { name: /Mes inscriptions|My registrations/ })
      .getByText("E2E organization collection")).toHaveCount(0);
    await expect.poll(() => memberPage.evaluate(async organizationId => {
      const response = await fetch(`/api/actions/group-join?organizationId=${organizationId}&limit=100&historyLimit=200`);
      const body = await response.json() as { history: Array<{ id: string; participationStatus: string }> };
      return body.history;
    }, orgId)).toEqual(expect.arrayContaining([expect.objectContaining({ id: actionId, participationStatus: "cancelled" })]));
    const membershipId = await page.evaluate(async organizationId => {
      const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
      const workspace = (await response.json()).workspace as { members: Array<{ id: string; member_role: string; state: string }> };
      return workspace.members.find(member => member.member_role === "site_manager" && member.state === "active")?.id;
    }, orgId);
    expect(membershipId).toBeTruthy();
    for (const role of ["manager", "member"] as const) {
      const assignmentStatus = await page.evaluate(async ({ organizationId, membershipId, role }) => {
        const response = await fetch("/api/organizations", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ organizationId, requestId: crypto.randomUUID(), operation: "membership_assignment", membershipId, role, siteId: null }),
        });
        return response.status;
      }, { organizationId: orgId, membershipId, role });
      expect(assignmentStatus).toBe(200);
      await expect.poll(() => memberPage.evaluate(async ({ organizationId, otherActionId }) => {
        const response = await fetch(`/api/organizations?organizationId=${organizationId}`);
        const workspace = (await response.json()).workspace as { role: string; actions: Array<{ id: string }> };
        return { status: response.status, role: workspace.role, hasOtherSite: workspace.actions.some(action => action.id === otherActionId) };
      }, { organizationId: orgId, otherActionId })).toEqual({ status: 200, role, hasOtherSite: true });
    }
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
    if (!collectionsOnly) {
      expect(await memberPage.evaluate(async ({ generationId, organizationId }) => {
        const responses = await Promise.all([
          fetch(`/api/reports/generations?organizationId=${encodeURIComponent(organizationId)}`),
          fetch(`/api/reports/generations/${generationId}/csv`),
          fetch(`/api/reports/generations/${generationId}/pdf?theme=impact`),
        ]);
        return responses.map(response => response.status);
      }, { generationId: organizationGenerationId, organizationId: orgId })).toEqual([403, 403, 403]);
    }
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
    const orgIdList = [orgId, independentOrgId].map(quote).join(", ");
    const organizerRefList = [organizerRef, independentOrganizerRef].map(quote).join(", ");
    const entryIdList = [independentEntryId, entryId].map(quote).join(", ");
    const requestIdList = [independentRequestId, requestId].map(quote).join(", ");
    const primaryAndInternalList = [actionId, internalActionId].filter(Boolean).map(quote).join(", ");
    const allActionList = [actionId, otherActionId, internalActionId].filter(Boolean).map(quote).join(", ");
    const cleanupSteps: Array<{ label: string; sql: string }> = [
      { label: "organization_audit", sql: `delete from public.organization_audit where organization_id in (${orgIdList});` },
      { label: "organization_campaign_actions", sql: `delete from public.organization_campaign_actions where organization_id in (${orgIdList});` },
      { label: "report_generation_pdf_artifacts", sql: `delete from public.report_generation_pdf_artifacts where generation_id in (select id from public.report_generations where organization_id in (${orgIdList}));` },
      { label: "report_generations", sql: `delete from public.report_generations where organization_id in (${orgIdList});` },
      { label: "organization_campaigns", sql: `delete from public.organization_campaigns where organization_id in (${orgIdList});` },
      ...(primaryAndInternalList ? [
        { label: "action_registrations", sql: `delete from public.action_registrations where action_id in (${primaryAndInternalList});` },
        { label: "action_participants", sql: `delete from public.action_participants where action_id in (${primaryAndInternalList});` },
      ] : []),
      ...(allActionList ? [{ label: "actions", sql: `delete from public.actions where id in (${allActionList});` }] : []),
      { label: "action_organizations", sql: `delete from public.action_organizations where organization_id in (${orgIdList});` },
      { label: "organization_memberships", sql: `delete from public.organization_memberships where organization_id in (${orgIdList});` },
      { label: "organization_sites", sql: `delete from public.organization_sites where organization_id in (${orgIdList});` },
      { label: "organizations", sql: `delete from public.organizations where id in (${orgIdList});` },
      { label: "organizer_directory_entries", sql: `delete from public.organizer_directory_entries where id in (${organizerRefList});` },
      { label: "partner_annuaire_entries", sql: `delete from public.partner_annuaire_entries where id in (${entryIdList});` },
      { label: "partner_onboarding_requests", sql: `delete from public.partner_onboarding_requests where id in (${requestIdList});` },
    ];
    for (const step of cleanupSteps) {
      try {
        await queryEphemeralDatabase(`begin; select set_config('request.jwt.claims', '{"role":"service_role","sub":"e2e-enterprise-org-cleanup"}', true); select set_config('request.jwt.claim.role', 'service_role', true); ${step.sql} commit;`, `cleanup ${step.label}`);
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
}
