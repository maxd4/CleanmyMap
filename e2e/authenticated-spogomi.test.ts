import { clerk } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

function createEphemeralSupabaseAdmin() {
  if (process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral") {
    throw new Error("authenticated-spogomi DB helper requires CMM_SUPABASE_TEST_ENVIRONMENT=ephemeral.");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) throw new Error("Missing ephemeral Supabase service credentials.");
  const hostname = new URL(url).hostname;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(`Refusing SPOGOMI E2E seeding against non-local host: ${hostname}`);
  }
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function signIn(page: Page): Promise<void> {
  const email = readClerkWorkerIdentity()?.email;
  if (!email) throw new Error("The official Clerk E2E user email was not provisioned.");
  await clerk.signIn({ page, emailAddress: email });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
}

async function rejectCookies(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

test.describe.configure({ mode: "serial" });
test.setTimeout(90000);

test.describe("SPOGOMI private authenticated journeys", () => {
  let eventSlug: string | null = null;
  let createdEventId: string | null = null;
  let createdActionId: string | null = null;

  test.afterAll(async () => {
    if (!createdEventId && !createdActionId) return;
    const supabase = createEphemeralSupabaseAdmin();
    if (createdEventId) await supabase.from("spogomi_events").delete().eq("id", createdEventId);
    if (createdActionId) await supabase.from("actions").delete().eq("id", createdActionId);
  });

  test("requires Clerk for private creation, verifies creation access control, and exposes organizer workspace", async ({ page }) => {
    const anonymousPage = await page.context().newPage();
    const anonymousResponse = await anonymousPage.goto("/spogomi/nouveau");
    expect(anonymousResponse?.status()).toBe(200);
    await expect(anonymousPage).toHaveURL(/\/sign-in\?redirect_url=%2Fspogomi%2Fnouveau/);
    await anonymousPage.close();

    await page.goto("/");
    await rejectCookies(page);
    await signIn(page);

    const identity = readClerkWorkerIdentity();
    if (!identity?.userId) throw new Error("Missing provisioned Clerk E2E userId.");
    const name = `SPOGOMI E2E synthétique ${Date.now()}`;

    if (identity.role === "admin" || identity.role === "max") {
      await page.goto("/spogomi/nouveau");
      await expect(page.getByRole("heading", { name: "Nouvelle compétition SPOGOMI" })).toBeVisible();
      await page.getByLabel("Nom").fill(name);
      await page.getByLabel("Lieu").fill("Lieu synthétique E2E");
      await page.getByLabel("Mode").selectOption("casual");
      await page.getByLabel("Début").fill("2030-06-01T10:00");
      const creationResponse = page.waitForResponse((response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname === "/api/spogomi/events",
      );
      await page.getByRole("button", { name: "Créer en privé" }).click();
      const created = await creationResponse;
      expect(created.status()).toBe(201);
      const createdPayload = await created.json() as { eventId?: string; actionId?: string; eventSlug?: string };
      createdEventId = createdPayload.eventId ?? null;
      createdActionId = createdPayload.actionId ?? null;
      await expect(page.getByRole("status")).toContainText("Compétition créée en privé");
    } else {
      const deniedResponse = await page.goto("/spogomi/nouveau");
      expect(deniedResponse?.status()).toBe(404);
      const deniedApiStatus = await page.evaluate(async () => {
        const res = await fetch("/api/spogomi/events", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Denied SPOGOMI E2E",
            locationLabel: "Lieu synthétique E2E",
            mode: "casual",
            startsAt: "2030-06-01T10:00",
            idempotencyKey: `e2e-denied-${Date.now()}`,
          }),
        });
        return res.status;
      });
      expect(deniedApiStatus).toBe(403);

      const supabase = createEphemeralSupabaseAdmin();
      const uniqueSuffix = Date.now();
      const slug = `spogomi-e2e-synthetique-${uniqueSuffix}`;
      const { data: actionRow, error: actionError } = await supabase
        .from("actions")
        .insert({
          created_by_clerk_id: identity.userId,
          actor_name: "Organisateur E2E SPOGOMI",
          action_date: "2030-06-01",
          event_start_time: "10:00",
          location_label: "Lieu synthétique E2E",
          status: "pending",
          type: "action",
          action_phase: "pre_action",
          access_mode: "public",
          moderation_visibility: "visible",
          action_timezone: "Europe/Paris",
          preparation_data: { spogomiCreationKey: `e2e-spogomi-${uniqueSuffix}` },
        })
        .select("id")
        .single();
      expect(actionError).toBeNull();
      createdActionId = String(actionRow!.id);

      const { error: organizerError } = await supabase.from("action_organizers").insert({
        action_id: createdActionId,
        organizer_clerk_id: identity.userId,
        organizer_label: "Organisateur E2E SPOGOMI",
        is_primary: true,
      });
      expect(organizerError).toBeNull();

      const { data: eventRow, error: eventError } = await supabase
        .from("spogomi_events")
        .insert({
          action_id: createdActionId,
          created_by_clerk_id: identity.userId,
          idempotency_key: `e2e-spogomi-${uniqueSuffix}`,
          name,
          location_label: "Lieu synthétique E2E",
          mode: "casual",
          state: "draft",
          starts_at: "2030-06-01T08:00:00.000Z",
          ends_at: null,
          regulation_version: "pending-official-regulation",
          regulation_status: "incomplete",
          event_slug: slug,
          public_visibility: "private",
          creation_state: "event_pending",
        })
        .select("id, event_slug")
        .single();
      expect(eventError).toBeNull();
      createdEventId = String(eventRow!.id);

      const { error: divError } = await supabase.rpc("spogomi_ensure_parent_divisions", {
        p_event_id: createdEventId,
        p_mode: "casual",
      });
      expect(divError).toBeNull();

      const { error: readyError } = await supabase
        .from("spogomi_events")
        .update({ creation_state: "ready" })
        .eq("id", createdEventId);
      expect(readyError).toBeNull();
    }

    await page.goto("/spogomi/mes-evenements");
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    const spaceLink = page.locator("article, li, div").filter({ has: page.getByText(name, { exact: true }) }).getByRole("link", { name: /Ouvrir l’espace/i }).first();
    await expect(spaceLink).toBeVisible();
    const href = await spaceLink.getAttribute("href");
    expect(href).toMatch(/^\/spogomi\/[^/]+\/espace/);
    eventSlug = href?.split("/")[2] ?? null;
    expect(eventSlug).toBeTruthy();
  });

  test("keeps the private cockpit scoped and supports roster preview, mapping and composition preview", async ({ page }) => {
    expect(eventSlug).toBeTruthy();
    await page.goto("/");
    await rejectCookies(page);
    await signIn(page);
    await page.goto(`/spogomi/${eventSlug}/espace`);
    await expect(page.getByRole("navigation", { name: "Navigation SPOGOMI" })).toBeVisible();
    const cockpitNav = page.getByRole("navigation", { name: "Sections de l’espace événementiel" });
    await expect(cockpitNav).toBeVisible();
    await expect(cockpitNav.getByRole("link", { name: "Équipes" })).toBeVisible();
    await expect(cockpitNav.getByRole("link", { name: "Accueil et présences" })).toBeVisible();
    await expect(cockpitNav.getByRole("link", { name: "Résultats" })).toBeVisible();

    await cockpitNav.getByRole("link", { name: "Équipes" }).click();
    const rosterInput = page.locator('input[type="file"][accept*=".csv"]').first();
    await expect(rosterInput).toBeVisible();
    await rosterInput.setInputFiles({
      name: "synthetic-roster.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("ticketReference,ticketStatus,name\nSPOGOMI-E2E-1,Payé,Participant synthétique\nSPOGOMI-E2E-2,Payé,\n", "utf8"),
    });
    await expect(page.getByText(/lignes lues/)).toBeVisible();
    await expect(page.getByText(/anomalies/)).toBeVisible();
    await expect(page.getByText(/colonnes inconnues/)).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Référence billet/ })).toHaveValue("ticketReference");
    await expect(page.getByRole("button", { name: "Confirmer la sélection" })).toBeEnabled();
    await page.getByRole("button", { name: "Confirmer la sélection" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Opération enregistrée" })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Prévisualiser ou régénérer" }).click();
    await expect(page.getByText(/Aperçu explicable/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirmer cette proposition" })).toBeVisible();
    await expect(page.getByText(/place\(s\) en attente/i)).toBeVisible();
  });

  test("shows the failure boundary for an unauthorized or unknown private event", async ({ page }) => {
    await page.goto("/");
    await rejectCookies(page);
    await signIn(page);
    const response = await page.goto("/spogomi/event-that-does-not-exist/espace");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Cette page n'est pas accessible", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("navigation", { name: /Espace privé SPOGOMI/i })).toHaveCount(0);
  });
});
