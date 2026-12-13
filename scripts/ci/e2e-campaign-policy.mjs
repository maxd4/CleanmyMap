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
} = {}) {
  const today = utcDate(now);
  const event = String(eventName ?? "").trim();
  const automaticCampaign = event === "push" || event === "schedule";
  const suspended = automaticCampaign && today >= SUSPENSION_START && today <= SUSPENSION_END;

  return Object.freeze({
    suspended,
    campaignStatus: suspended ? "SUSPENDED" : "PLANNED",
    e2eStatus: suspended ? "NOT_RUN" : null,
    startDate: SUSPENSION_START,
    endDate: SUSPENSION_END,
  });
}
