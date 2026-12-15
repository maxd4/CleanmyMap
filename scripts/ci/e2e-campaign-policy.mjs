const SUSPENSION_START = "2026-12-13";
const SUSPENSION_END = "2027-03-13";

export const E2E_CAMPAIGN_SUSPENSION = Object.freeze({
  startDate: SUSPENSION_START,
  endDate: SUSPENSION_END,
});

function utcDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("E2E campaign policy requires a valid date.");
  return date.toISOString().slice(0, 10);
}

export function resolveE2eCampaignPolicy({
  eventName = "push",
  now = new Date(),
  ownerAuthorization = "",
} = {}) {
  const today = utcDate(now);
  const event = String(eventName ?? "").trim();
  const inWindow = today >= SUSPENSION_START && today <= SUSPENSION_END;
  // Dispatch authorization is supplied by the workflow only after verifying the owner.
  const authorized = event === "workflow_dispatch" && typeof ownerAuthorization === "string" && Boolean(ownerAuthorization.trim());
  const suspended = inWindow && !authorized;

  return Object.freeze({
    suspended,
    campaignStatus: suspended ? "SUSPENDED" : "PLANNED",
    e2eStatus: suspended ? "NOT_RUN" : null,
    startDate: SUSPENSION_START,
    endDate: SUSPENSION_END,
  });
}

export function assertE2eCampaignAllowed(env = process.env, now = new Date()) {
  const policy = resolveE2eCampaignPolicy({
    eventName: "workflow_dispatch",
    now,
    ownerAuthorization: env.CMM_E2E_OWNER_AUTHORIZATION,
  });
  if (policy.suspended) {
    throw new Error("E2E SUSPENDED / NOT_RUN through 2027-03-13. Explicit owner authorization for E2E is required.");
  }
}
