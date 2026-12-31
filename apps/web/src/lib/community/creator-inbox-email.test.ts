import { beforeEach, describe, expect, it, vi } from "vitest";

const sendEmailMock = vi.hoisted(() => vi.fn());
const resolveEmailFromMock = vi.hoisted(() => vi.fn());
const resolveEmailReplyToMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", () => ({
  env: { CREATOR_INBOX_EMAIL: "creator@cleanmymap.fr" },
}));
vi.mock("@/lib/email-config", () => ({
  resolveContactEmail: () => "contact@cleanmymap.fr",
  resolveEmailFrom: resolveEmailFromMock,
  resolveEmailReplyTo: resolveEmailReplyToMock,
}));
vi.mock("@/lib/services/email", () => ({ sendEmail: sendEmailMock }));

describe("creator inbox email", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    resolveEmailFromMock.mockReturnValue("CleanMyMap <noreply@cleanmymap.fr>");
    resolveEmailReplyToMock.mockReturnValue("contact@cleanmymap.fr");
    sendEmailMock.mockResolvedValue({ id: "email_123", status: "sent" });
  });

  it("forwards an explicit quota policy while preserving actor and metadata", async () => {
    const { sendCreatorInboxEmail } = await import("./creator-inbox-email");

    await expect(
      sendCreatorInboxEmail({
        actorUserId: "user_123",
        quotaPolicy: "none",
        subject: "DSA notification",
        title: "Notification légale",
        intro: "Une notification est disponible.",
        lines: [{ label: "Suivi", value: "report_123" }],
        meta: { source: "legal_content_report", notification: "creator_inbox" },
      }),
    ).resolves.toBe(true);

    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "user_123",
        quotaPolicy: "none",
        meta: { source: "legal_content_report", notification: "creator_inbox" },
      }),
    );
  });

  it("keeps the default quota policy implicit for existing callers", async () => {
    const { sendCreatorInboxEmail } = await import("./creator-inbox-email");

    await sendCreatorInboxEmail({
      actorUserId: "user_123",
      subject: "Normal notification",
      title: "Notification",
      intro: "Une notification est disponible.",
      lines: [],
    });

    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "user_123" }),
    );
    expect(sendEmailMock.mock.calls[0][0]).not.toHaveProperty("quotaPolicy", "none");
    expect(sendEmailMock.mock.calls[0][0]).toMatchObject({ subject: "Normal notification", meta: {} });
    expect(sendEmailMock.mock.calls[0][0]).not.toHaveProperty("headers");
  });

  it("normalizes private account erasure notifications for mailbox filters", async () => {
    const { sendCreatorInboxEmail } = await import("./creator-inbox-email");

    await sendCreatorInboxEmail({
      category: "erasure_rgpd",
      subject: "[CMM:ERASURE_RGPD] [CleanMyMap] Demande d'effacement request_123",
      title: "Demande de suppression de compte",
      intro: "Une demande authentifiée doit être traitée.",
      lines: [{ label: "Identifiant", value: "request_123" }],
      meta: { source: "account_erasure" },
    });

    expect(sendEmailMock).toHaveBeenCalledWith(expect.objectContaining({
      subject: "[CMM:ERASURE_RGPD] [CleanMyMap] Demande d'effacement request_123",
      headers: { "X-CleanMyMap-Category": "erasure_rgpd" },
      meta: { source: "account_erasure", category: "erasure_rgpd" },
    }));
  });

  it("escapes user controlled values in the email body without creating markup or attributes", async () => {
    const { sendCreatorInboxEmail } = await import("./creator-inbox-email");
    const hostile = '<img src=x onerror="alert(1)"><style>body{background:url(javascript:alert(2))}</style>';

    await sendCreatorInboxEmail({
      actorUserId: "user_123",
      subject: "Notification",
      title: hostile,
      intro: hostile,
      lines: [{ label: hostile, value: hostile }],
      footer: hostile,
    });

    const sentEmail: unknown = sendEmailMock.mock.calls[0]?.[0];
    const html = sentEmail && typeof sentEmail === "object" && "html" in sentEmail && typeof sentEmail.html === "string"
      ? sentEmail.html
      : "";
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("&lt;style&gt;body{background:url(javascript:alert(2))}&lt;/style&gt;");
    expect(html).not.toContain('<img src=x onerror="alert(1)">');
    expect(html).not.toContain("<style>");
  });
});
