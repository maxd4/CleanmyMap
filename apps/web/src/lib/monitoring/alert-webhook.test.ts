import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parseSentryAlertEvent,
  parseUptimeRobotAlertEvent,
  sanitizeMonitoringText,
  verifySentryWebhookSignature,
  verifyUptimeRobotWebhookSecret,
} from "./alert-webhook";

describe("monitoring alert webhook contracts", () => {
  it("checks Sentry signatures against the exact raw body and rejects invalid signatures", () => {
    const body = Buffer.from('{"action":"created"}');
    const signature = createHmac("sha256", "sentry-secret").update(body).digest("hex");
    expect(verifySentryWebhookSignature(body, signature, "sentry-secret")).toBe(true);
    expect(verifySentryWebhookSignature(Buffer.from(`${body.toString()} `), signature, "sentry-secret")).toBe(false);
    expect(verifySentryWebhookSignature(body, "bad", "sentry-secret")).toBe(false);
    expect(verifySentryWebhookSignature(body, signature, undefined)).toBe(false);
  });

  it("compares UptimeRobot secrets and rejects missing or different values", () => {
    expect(verifyUptimeRobotWebhookSecret("shared-secret", "shared-secret")).toBe(true);
    expect(verifyUptimeRobotWebhookSecret("wrong", "shared-secret")).toBe(false);
    expect(verifyUptimeRobotWebhookSecret(null, "shared-secret")).toBe(false);
    expect(verifyUptimeRobotWebhookSecret("shared-secret", undefined)).toBe(false);
  });

  it("projects only bounded Sentry fields and rejects non-HTTPS links", () => {
    expect(parseSentryAlertEvent({
      action: "created",
      data: { issue: { id: "42", title: "Oops", permalink: "https://sentry.io/issues/42", user: { email: "private@example.org" } } },
      request: { cookies: "private" },
    })).toEqual({ action: "created", issueId: "42", title: "Oops", permalink: "https://sentry.io/issues/42" });
    expect(parseSentryAlertEvent({ data: { issue: { id: "42", permalink: "http://sentry.invalid/42" } } })).toBeNull();
  });

  it("projects UptimeRobot fields and redacts common personal and credential data", () => {
    expect(parseUptimeRobotAlertEvent({
      monitorID: 12,
      monitorFriendlyName: "API",
      monitorURL: "https://status.example.org/health",
      alertTypeFriendlyName: "Down",
      alertDetails: "Owner owner@example.org at 192.0.2.4; Bearer abc123; token=secret-value",
      cookies: "private",
    })).toMatchObject({ monitorId: "12", monitorName: "API", alertType: "Down" });
    expect(parseUptimeRobotAlertEvent({ monitorID: 13, monitorFriendlyName: "Legacy HTTP", alertType: 1,
      monitorURL: "http://legacy.example.org/health" })).not.toBeNull();
    expect(sanitizeMonitoringText("owner@example.org 192.0.2.4 Bearer abc123 token=secret-value", 200))
      .toBe("[redacted email] [redacted IP] Bearer [redacted] token=[redacted]");
  });
});
