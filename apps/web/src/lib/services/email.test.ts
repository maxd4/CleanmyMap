import { beforeEach, describe, expect, it, vi } from "vitest";

const appendServiceEmailEventMock = vi.hoisted(() => vi.fn());
const countServiceEmailRecipientsForActorSinceMock = vi.hoisted(() => vi.fn());
const reserveServiceEmailRecipientsMock = vi.hoisted(() => vi.fn());
const finishServiceEmailReservationMock = vi.hoisted(() => vi.fn());
const getResendClientMock = vi.hoisted(() => vi.fn());
const resendSendMock = vi.hoisted(() => vi.fn());
const resolveEmailFromMock = vi.hoisted(() => vi.fn());
const resolveEmailReplyToMock = vi.hoisted(() => vi.fn());
const logFailureMock = vi.hoisted(() => vi.fn());
const logWarningMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/environmental-impact-estimator/service-email-events-store", () => ({
  appendServiceEmailEvent: appendServiceEmailEventMock,
  countServiceEmailRecipientsForActorSince: countServiceEmailRecipientsForActorSinceMock,
  reserveServiceEmailRecipients: reserveServiceEmailRecipientsMock,
  finishServiceEmailReservation: finishServiceEmailReservationMock,
}));

vi.mock("@/lib/email-config", () => ({
  resolveEmailFrom: resolveEmailFromMock,
  resolveEmailReplyTo: resolveEmailReplyToMock,
}));

vi.mock("./resend", () => ({
  getResendClient: getResendClientMock,
}));

vi.mock("@/lib/logging/failure-log", () => ({
  logFailure: logFailureMock,
  logWarning: logWarningMock,
}));

describe("email service", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    countServiceEmailRecipientsForActorSinceMock.mockResolvedValue(0);
    reserveServiceEmailRecipientsMock.mockResolvedValue({ status: "reserved" });
    finishServiceEmailReservationMock.mockResolvedValue(undefined);
    resolveEmailFromMock.mockReturnValue("CleanMyMap <noreply@cleanmymap.fr>");
    resolveEmailReplyToMock.mockReturnValue("contact@cleanmymap.fr");
    resendSendMock.mockResolvedValue({ data: { id: "email_123" }, error: null });
    getResendClientMock.mockReturnValue({
      emails: {
        send: resendSendMock,
      },
    });
  });

  it("builds safe RFC 8058 one-click unsubscribe headers", async () => {
    const { buildUnsubscribeHeaders } = await import("./email");
    const headers = buildUnsubscribeHeaders({
      unsubscribeUrl: "https://example.org/newsletter/unsubscribe",
      contactEmail: "unsubscribe@example.org",
    });

    expect(headers).toEqual({
      "List-Unsubscribe": "<https://example.org/newsletter/unsubscribe>, <mailto:unsubscribe@example.org>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(() => buildUnsubscribeHeaders({
      unsubscribeUrl: "http://example.org/newsletter/unsubscribe",
      contactEmail: "unsubscribe@example.org",
    })).toThrow(TypeError);
    expect(() => buildUnsubscribeHeaders({
      unsubscribeUrl: "https://example.org/newsletter/unsubscribe\r\nBcc: other@example.org",
      contactEmail: "unsubscribe@example.org",
    })).toThrow(TypeError);
  });

  it("blocks an actor after two sent emails in the daily window", async () => {
    reserveServiceEmailRecipientsMock.mockResolvedValue({ status: "quota_exceeded", remaining: 0 });

    const { sendEmail, isEmailQuotaExceededError } = await import("./email");
    expect.hasAssertions();

    try {
      await sendEmail({
        actorUserId: "user_123",
        to: "contact@cleanmymap.fr",
        subject: "Test quota",
        html: "<p>Test</p>",
      });
      throw new Error("Expected sendEmail to reject with a quota error");
    } catch (error) {
      expect(isEmailQuotaExceededError(error)).toBe(true);
      expect(error).toMatchObject({
        code: "email_quota_exceeded",
        status: 429,
        actorUserId: "user_123",
        limit: 2,
      });
    }

    expect(resendSendMock).not.toHaveBeenCalled();
    expect(appendServiceEmailEventMock).not.toHaveBeenCalled();
    expect(reserveServiceEmailRecipientsMock).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: "user_123",
      reservation: expect.objectContaining({ recipientCount: 1 }),
      limit: 2,
    }));
  });

  it("rejects a multi-recipient reservation that exceeds the remaining quota without calling Resend", async () => {
    reserveServiceEmailRecipientsMock.mockResolvedValue({ status: "quota_exceeded", remaining: 1 });
    const sendMock = vi.fn();
    getResendClientMock.mockReturnValue({ emails: { send: sendMock } });
    const { sendEmail } = await import("./email");

    await expect(sendEmail({
      actorUserId: "user_123",
      to: ["one@example.com", "two@example.com"],
      subject: "Partial quota",
      html: "<p>Test</p>",
    })).rejects.toMatchObject({ code: "email_quota_exceeded", status: 429 });

    expect(reserveServiceEmailRecipientsMock).toHaveBeenCalledWith(expect.objectContaining({
      reservation: expect.objectContaining({ recipientCount: 2 }),
    }));
    expect(sendMock).not.toHaveBeenCalled();
    expect(appendServiceEmailEventMock).not.toHaveBeenCalled();
  });

  it("records a sent email event when resend succeeds", async () => {
    const sendMock = vi.fn().mockResolvedValue({
      data: { id: "email_123" },
      error: null,
    });
    getResendClientMock.mockReturnValue({
      emails: {
        send: sendMock,
      },
    });

    const { sendEmail } = await import("./email");
    const result = await sendEmail({
      actorUserId: "user_123",
      to: ["alpha@example.com", "beta@example.com"],
      subject: "Hello",
      html: "<p>Bonjour</p>",
      meta: { source: "test" },
    });

    expect(result).toEqual({ id: "email_123", status: "sent" });
    expect(sendMock).toHaveBeenCalledWith({
      from: "CleanMyMap <noreply@cleanmymap.fr>",
      to: ["alpha@example.com", "beta@example.com"],
      subject: "Hello",
      html: "<p>Bonjour</p>",
      replyTo: "contact@cleanmymap.fr",
    }, { idempotencyKey: expect.any(String) });
    expect(appendServiceEmailEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "resend",
        actorUserId: "user_123",
        recipientCount: 2,
        subject: "Hello",
        status: "sent",
        messageId: "email_123",
        meta: { source: "test" },
      }),
    );
    expect(appendServiceEmailEventMock.mock.calls[0][0]).toMatchObject({
      at: expect.any(String),
    });
    expect(reserveServiceEmailRecipientsMock).toHaveBeenCalledWith(expect.objectContaining({
      reservation: expect.objectContaining({ recipientCount: 2 }),
    }));
    expect(finishServiceEmailReservationMock).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: "user_123",
      status: "confirmed",
      messageId: "email_123",
    }));
  });

  it("forwards unsubscribe headers only when a caller supplies them", async () => {
    const sendMock = vi.fn().mockResolvedValue({ data: { id: "email_newsletter_123" }, error: null });
    getResendClientMock.mockReturnValue({ emails: { send: sendMock } });
    const { buildUnsubscribeHeaders, sendEmail } = await import("./email");
    const headers = buildUnsubscribeHeaders({
      unsubscribeUrl: "https://example.org/newsletter/unsubscribe",
      contactEmail: "unsubscribe@example.org",
    });

    await sendEmail({
      to: "subscriber@example.org",
      subject: "Newsletter",
      html: "<p>Newsletter</p>",
      headers,
    });

    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({ headers }),
      { idempotencyKey: expect.any(String) },
    );
  });

  it("skips the actor quota only for an explicitly exempt transactional email", async () => {
    reserveServiceEmailRecipientsMock.mockResolvedValue({ status: "quota_exceeded", remaining: 0 });
    const sendMock = vi.fn().mockResolvedValue({
      data: { id: "email_transactional_123" },
      error: null,
    });
    getResendClientMock.mockReturnValue({ emails: { send: sendMock } });

    const { sendEmail } = await import("./email");
    await expect(
      sendEmail({
        actorUserId: "user_123",
        quotaPolicy: "none",
        to: "creator@cleanmymap.fr",
        subject: "DSA notification",
        html: "<p>Notification</p>",
        meta: { source: "legal_content_report", notification: "creator_inbox" },
      }),
    ).resolves.toEqual({ id: "email_transactional_123", status: "sent" });

    expect(reserveServiceEmailRecipientsMock).not.toHaveBeenCalled();
    expect(appendServiceEmailEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "user_123",
        status: "sent",
        messageId: "email_transactional_123",
        meta: { source: "legal_content_report", notification: "creator_inbox" },
      }),
    );
  });

  it("records a bounded diagnostic for a non-Error provider failure", async () => {
    const providerError = {
      name: "validation_error",
      message: "Invalid sender; Authorization: Bearer secret-token; apiKey=secret-key",
      statusCode: 422,
      status: "error",
      code: "invalid_from",
      headers: { authorization: "secret-header" },
      payload: { html: "private payload" },
    };
    getResendClientMock.mockReturnValue({
      emails: {
        send: vi.fn().mockResolvedValue({ data: null, error: providerError }),
      },
    });

    const { sendEmail } = await import("./email");
    await expect(
      sendEmail({
        to: "recipient@example.com",
        subject: "Provider diagnostic",
        html: "<p>Test</p>",
      }),
    ).rejects.toBe(providerError);

    const event = appendServiceEmailEventMock.mock.calls[0]?.[0];
    expect(event).toMatchObject({
      provider: "resend",
      status: "error",
      messageId: null,
      meta: {
        error:
          "name=validation_error; message=Invalid sender; Authorization: [redacted]; apiKey=[redacted]; statusCode=422; status=error; code=invalid_from",
      },
    });
    expect(JSON.stringify(event)).not.toContain("secret-token");
    expect(JSON.stringify(event)).not.toContain("secret-key");
    expect(JSON.stringify(event)).not.toContain("secret-header");
    expect(JSON.stringify(event)).not.toContain("private payload");
    expect(logFailureMock).toHaveBeenCalledWith(
      "EmailService",
      "Send failed",
      undefined,
      expect.objectContaining({
        reason: expect.stringContaining("validation_error"),
      }),
    );
    expect(JSON.stringify(logFailureMock.mock.calls)).not.toContain("secret-token");
    expect(JSON.stringify(logFailureMock.mock.calls)).not.toContain("private payload");
  });

  it("fails closed to a recorded mock when the provider key is unavailable", async () => {
    getResendClientMock.mockReturnValue(null);
    const { sendEmail } = await import("./email");

    await expect(sendEmail({
      actorUserId: "user_123",
      to: ["one@example.com", "two@example.com"],
      subject: "Provider absent",
      html: "<p>Test</p>",
    })).resolves.toEqual({ id: "mock_id", status: "mocked" });
    expect(appendServiceEmailEventMock).toHaveBeenCalledWith(expect.objectContaining({
      provider: "mock",
      recipientCount: 2,
      status: "mocked",
      messageId: "mock_id",
    }));
  });

  it("records missing sender configuration without attempting the provider", async () => {
    resolveEmailFromMock.mockReturnValue("");
    const { sendEmail } = await import("./email");

    await expect(sendEmail({
      to: "recipient@example.com",
      subject: "Sender absent",
      html: "<p>Test</p>",
    })).resolves.toEqual({ id: null, status: "missing_config" });
    expect(getResendClientMock).not.toHaveBeenCalled();
    expect(appendServiceEmailEventMock).toHaveBeenCalledWith(expect.objectContaining({
      provider: "mock",
      status: "missing_config",
      messageId: null,
    }));
  });

  it("does not turn event-recording failure into a false delivery failure", async () => {
    appendServiceEmailEventMock.mockRejectedValueOnce(new Error("event store unavailable"));
    const { sendEmail } = await import("./email");

    await expect(sendEmail({
      actorUserId: "user_123",
      to: "recipient@example.com",
      subject: "Recorded best effort",
      html: "<p>Test</p>",
    })).resolves.toEqual({ id: "email_123", status: "sent" });
    expect(finishServiceEmailReservationMock).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: "user_123",
      status: "confirmed",
      messageId: "email_123",
    }));
    expect(logWarningMock).toHaveBeenCalledWith(
      "EmailService",
      "Failed to record email event",
      expect.objectContaining({ reason: "event store unavailable" }),
    );
  });

  it("reserves all recipients before concurrent sends and rejects the over-limit reservation", async () => {
    let reservations = 0;
    reserveServiceEmailRecipientsMock.mockImplementation(async ({ reservation }) => {
      reservations += reservation.recipientCount;
      return reservations <= 2 ? { status: "reserved" } : { status: "quota_exceeded", remaining: 0 };
    });
    const sendMock = vi.fn().mockResolvedValue({ data: { id: "email_123" }, error: null });
    getResendClientMock.mockReturnValue({ emails: { send: sendMock } });
    const { sendEmail } = await import("./email");
    const request = (to: string | string[]) => sendEmail({ actorUserId: "user_123", to, subject: "Concurrent", html: "<p>x</p>" });
    const results = await Promise.allSettled([request(["a@example.com", "b@example.com"]), request("c@example.com")]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("marks a lost provider response uncertain and keeps the reservation", async () => {
    const networkFailure = new Error("connection reset after request");
    getResendClientMock.mockReturnValue({ emails: { send: vi.fn().mockRejectedValue(networkFailure) } });
    const { sendEmail } = await import("./email");
    await expect(sendEmail({ actorUserId: "user_123", idempotencyKey: "stable-attempt", to: "a@example.com", subject: "Lost response", html: "<p>x</p>" }))
      .rejects.toBe(networkFailure);
    expect(finishServiceEmailReservationMock).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: "stable-attempt",
      status: "uncertain",
    }));
  });

  it("releases a reservation after an explicit provider refusal", async () => {
    const refusal = { statusCode: 422, message: "invalid recipient" };
    getResendClientMock.mockReturnValue({ emails: { send: vi.fn().mockResolvedValue({ data: null, error: refusal }) } });
    const { sendEmail } = await import("./email");
    await expect(sendEmail({ actorUserId: "user_123", to: "a@example.com", subject: "Refused", html: "<p>x</p>" }))
      .rejects.toBe(refusal);
    expect(finishServiceEmailReservationMock).toHaveBeenCalledWith(expect.objectContaining({ status: "rejected" }));
  });

  it.each([408, 409])("keeps the reservation uncertain after provider status %i", async (statusCode) => {
    const providerError = { statusCode, message: `provider status ${statusCode}` };
    getResendClientMock.mockReturnValue({
      emails: { send: vi.fn().mockResolvedValue({ data: null, error: providerError }) },
    });
    const { sendEmail } = await import("./email");

    await expect(sendEmail({
      actorUserId: "user_123",
      idempotencyKey: `provider-${statusCode}`,
      to: "a@example.com",
      subject: "Uncertain provider response",
      html: "<p>x</p>",
    })).rejects.toBe(providerError);

    expect(finishServiceEmailReservationMock).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: `provider-${statusCode}`,
      status: "uncertain",
    }));
    expect(finishServiceEmailReservationMock).not.toHaveBeenCalledWith(expect.objectContaining({ status: "rejected" }));
  });

  it("retries an uncertain delivery using the same Resend idempotency key", async () => {
    const sendMock = vi.fn()
      .mockRejectedValueOnce(new Error("connection reset after request"))
      .mockResolvedValueOnce({ data: { id: "email_reconciled" }, error: null });
    getResendClientMock.mockReturnValue({ emails: { send: sendMock } });
    const { sendEmail } = await import("./email");
    const payload = { actorUserId: "user_123", idempotencyKey: "stable-attempt", to: "a@example.com", subject: "Retry", html: "<p>x</p>" };
    await expect(sendEmail(payload)).rejects.toThrow("connection reset");
    await expect(sendEmail(payload)).resolves.toEqual({ id: "email_reconciled", status: "sent" });
    expect(sendMock.mock.calls[0][1]).toEqual({ idempotencyKey: "stable-attempt" });
    expect(sendMock.mock.calls[1][1]).toEqual({ idempotencyKey: "stable-attempt" });
    expect(finishServiceEmailReservationMock).toHaveBeenLastCalledWith(expect.objectContaining({
      idempotencyKey: "stable-attempt",
      status: "confirmed",
      messageId: "email_reconciled",
    }));
  });

  it("replays a confirmed idempotency key without sending again", async () => {
    reserveServiceEmailRecipientsMock.mockResolvedValue({ status: "already_confirmed", messageId: "email_existing" });
    const sendMock = vi.fn();
    getResendClientMock.mockReturnValue({ emails: { send: sendMock } });
    const { sendEmail } = await import("./email");
    await expect(sendEmail({ actorUserId: "user_123", idempotencyKey: "stable-attempt", to: "a@example.com", subject: "Replay", html: "<p>x</p>" }))
      .resolves.toEqual({ id: "email_existing", status: "sent" });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("reports a previously rejected idempotency key without claiming delivery is in progress", async () => {
    reserveServiceEmailRecipientsMock.mockResolvedValue({ status: "rejected" });
    const sendMock = vi.fn();
    getResendClientMock.mockReturnValue({ emails: { send: sendMock } });
    const { sendEmail } = await import("./email");

    await expect(sendEmail({
      actorUserId: "user_123",
      idempotencyKey: "previously-rejected",
      to: "a@example.com",
      subject: "Rejected replay",
      html: "<p>x</p>",
    })).rejects.toThrow("was already rejected. Use a new idempotency key to retry.");

    expect(sendMock).not.toHaveBeenCalled();
    expect(finishServiceEmailReservationMock).not.toHaveBeenCalled();
  });

  it("redacts string and hostile provider diagnostics while preserving the original rejection", async () => {
    const providerError = "Authorization: Bearer top-secret-token; password=secret-value";
    getResendClientMock.mockReturnValue({
      emails: { send: vi.fn().mockResolvedValue({ data: null, error: providerError }) },
    });
    const { sendEmail, isEmailQuotaExceededError } = await import("./email");

    await expect(sendEmail({ to: "recipient@example.com", subject: "String failure", html: "<p>Test</p>" }))
      .rejects.toBe(providerError);
    const diagnostic = JSON.stringify(appendServiceEmailEventMock.mock.calls[0]?.[0]);
    expect(diagnostic).toContain("Authorization: [redacted]");
    expect(diagnostic).not.toContain("top-secret-token");
    expect(diagnostic).not.toContain("secret-value");
    expect(isEmailQuotaExceededError(new Error("other"))).toBe(false);
  });

  it("handles empty provider responses and non-readable diagnostic fields safely", async () => {
    const { sendEmail, ensureEmailQuotaAvailable } = await import("./email");
    await expect(ensureEmailQuotaAvailable("user_123", 2)).resolves.toBeUndefined();

    getResendClientMock.mockReturnValue({
      emails: { send: vi.fn().mockResolvedValue({ data: null, error: null }) },
    });
    await expect(sendEmail({ to: "recipient@example.com", subject: "No provider id", html: "<p>Test</p>" }))
      .resolves.toEqual({ id: undefined, status: "sent" });

    const unreadable = {} as Record<string, unknown>;
    Object.defineProperties(unreadable, {
      name: { get: () => { throw new Error("unreadable"); } },
      message: { value: "" },
      statusCode: { value: Number.NaN },
      status: { value: {} },
      code: { value: 0 },
    });
    getResendClientMock.mockReturnValue({
      emails: { send: vi.fn().mockResolvedValue({ data: null, error: unreadable }) },
    });
    await expect(sendEmail({ to: "recipient@example.com", subject: "Unreadable failure", html: "<p>Test</p>" }))
      .rejects.toBe(unreadable);
    expect(appendServiceEmailEventMock).toHaveBeenLastCalledWith(expect.objectContaining({
      status: "error",
      meta: { error: "code=0" },
    }));
  });
});
