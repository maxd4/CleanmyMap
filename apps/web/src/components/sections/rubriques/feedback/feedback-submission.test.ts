import { describe, expect, it, vi } from "vitest";

const uploadFeedbackScreenshotMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/community/feedback-screenshot-client", () => ({
  uploadFeedbackScreenshot: uploadFeedbackScreenshotMock,
}));
import { buildFeedbackCanonicalHref } from "./feedback-section.shared";
import {
  buildSuggestedFeedbackTitle,
  FEEDBACK_DESCRIPTION_MAX_LENGTH,
  formatQuestionnaireDescription,
  isFeedbackDescriptionWithinLimit,
  submitFeedbackQuestionnaire,
  FeedbackContextChangedError,
} from "./feedback-submission";
import { QUESTIONNAIRES } from "./questionnaire-config";

type FeedbackSubmissionInput = Parameters<typeof submitFeedbackQuestionnaire>[0];

function createSubmissionInput(
  type: (typeof QUESTIONNAIRES)[number]["id"],
  overrides: Partial<FeedbackSubmissionInput> = {},
): FeedbackSubmissionInput {
  const questionnaire = QUESTIONNAIRES.find((candidate) => candidate.id === type)!;
  return {
    questionnaire,
    values: Object.fromEntries(
      questionnaire.fields.map((field) => [field.key, `Valeur ${field.key}`]),
    ),
    pagePath: "/sections/feedback",
    source: "feedback_section",
    locale: "fr",
    honeypot: "",
    submittedAt: 1_761_480_000_000,
    ...overrides,
  };
}

describe("feedback submission contract", () => {
  function valuesForDescriptionLength(
    type: (typeof QUESTIONNAIRES)[number]["id"],
    targetLength: number,
  ) {
    const questionnaire = QUESTIONNAIRES.find((candidate) => candidate.id === type)!;
    const values = Object.fromEntries(
      questionnaire.fields.map((field) => [field.key, "x".repeat(field.minLength ?? 1)]),
    );
    const pagePath = `/sections/feedback#${type}`;
    const currentLength = formatQuestionnaireDescription(
      questionnaire,
      values,
      pagePath,
      "fr",
    ).length;
    const firstField = questionnaire.fields[0].key;
    values[firstField] += "x".repeat(targetLength - currentLength);
    return { questionnaire, values, pagePath };
  }

  it.each(["bug", "idea", "improvement", "collaboration"] as const)(
    "formats the %s questionnaire for the existing API contract",
    (type) => {
      const questionnaire = QUESTIONNAIRES.find((candidate) => candidate.id === type);
      expect(questionnaire).toBeDefined();

      const values = Object.fromEntries(
        questionnaire!.fields.map((field) => [field.key, `Valeur ${field.key}`]),
      );
      const description = formatQuestionnaireDescription(
        questionnaire!,
        values,
        `/sections/feedback#${type}`,
        "fr",
      );

      expect(description).toContain(`Type: ${questionnaire!.title.fr}`);
      expect(description).toContain(`Page: /sections/feedback#${type}`);
      expect(description).toContain("Valeur");
    },
  );

  it("keeps the bug prefill and discussion provenance on the canonical link", () => {
    expect(
      buildFeedbackCanonicalHref({
        type: "bug",
        source: "feedback_discussion",
        supportPrefill: {
          subject: "Carte bloquée",
          context: "Mobile",
          steps: "Ouvrir la carte",
          expected: "La carte s'affiche",
        },
      }),
    ).toBe(
      "/sections/feedback?type=bug&subject=Carte+bloqu%C3%A9e&context=Mobile&steps=Ouvrir+la+carte&expected=La+carte+s%27affiche&source=feedback_discussion#bug",
    );
  });

  it("suggests an editable title from the first useful answer when the title is blank", () => {
    const questionnaire = QUESTIONNAIRES.find((candidate) => candidate.id === "bug")!;
    const values = {
      subject: "",
      context: "J'ouvrais la carte depuis Missions",
      steps: "La carte restait vide",
      expected: "La carte devait apparaître",
    };

    expect(buildSuggestedFeedbackTitle(questionnaire, values, "fr")).toBe(
      "Bug signalé — J'ouvrais la carte depuis Missions",
    );
  });

  it("keeps an explicitly edited title instead of replacing it", () => {
    const questionnaire = QUESTIONNAIRES.find((candidate) => candidate.id === "bug")!;
    expect(
      buildSuggestedFeedbackTitle(
        questionnaire,
        { subject: "Titre choisi", context: "Autre contexte" },
        "fr",
      ),
    ).toBe("Titre choisi");
  });

  it("submits an explicitly edited collaboration title", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ requestId: "collaboration-42" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const input = createSubmissionInput("collaboration");
    input.values.subject = "Partenariat terrain choisi";

    await submitFeedbackQuestionnaire(input);

    const request: unknown = fetchMock.mock.calls[0]?.[1];
    if (typeof request !== "object" || request === null || !("body" in request)) {
      throw new Error("Feedback request body was not captured.");
    }
    const requestBody = typeof request.body === "string" ? request.body : "";
    const body = JSON.parse(requestBody) as { title: string };
    expect(body.title).toBe("Partenariat terrain choisi");
    vi.unstubAllGlobals();
  });

  it("suggests a collaboration title when the optional title is absent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ requestId: "collaboration-43" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const input = createSubmissionInput("collaboration");
    input.values.subject = "";

    await submitFeedbackQuestionnaire(input);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { title: string };
    expect(body.title).toBe("Collaboration proposée — Valeur organization");
    vi.unstubAllGlobals();
  });

  it("returns the request id from the existing API response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "queued", requestId: "report-42" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      submitFeedbackQuestionnaire(createSubmissionInput("idea")),
    ).resolves.toEqual({
      requestId: "report-42",
      screenshot: "not_requested",
      screenshotError: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/community/bug-reports",
      expect.objectContaining({ method: "POST" }),
    );

    vi.unstubAllGlobals();
  });

  it("submits only the controlled page id, current revision, and stable idempotency key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ requestId: "report-context-1" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await submitFeedbackQuestionnaire(createSubmissionInput("idea", {
      contextPageId: "page-actions-new",
      contextRevision: "act026-feedback-targets-v1",
      submissionKey: "11111111-1111-4111-8111-111111111111",
      pagePath: "https://untrusted.example/forged",
    }));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      contextPageId: "page-actions-new",
      contextRevision: "act026-feedback-targets-v1",
      submissionKey: "11111111-1111-4111-8111-111111111111",
      pagePath: "/actions/new#idea",
    });
    vi.unstubAllGlobals();
  });

  it("requires a second explicit submit after the server reports a stale target", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        code: "context_changed",
        message: "Context changed",
        targetRevision: "act026-feedback-targets-v2",
        target: { pageId: "page-actions-new" },
      }), { status: 409 }),
    ));
    await expect(submitFeedbackQuestionnaire(createSubmissionInput("idea", {
      contextPageId: "page-actions-new",
      contextRevision: "act026-feedback-targets-v1",
    }))).rejects.toBeInstanceOf(FeedbackContextChangedError);
    vi.unstubAllGlobals();
  });

  it("keeps a saved questionnaire successful when the optional screenshot upload fails", async () => {
    uploadFeedbackScreenshotMock.mockRejectedValueOnce(new Error("Stockage indisponible."));
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ requestId: "bug-42" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      submitFeedbackQuestionnaire(createSubmissionInput("bug", {
        screenshotFile: new File(["png"], "capture.png", { type: "image/png" }),
      })),
    ).resolves.toEqual({
      requestId: "bug-42",
      screenshot: "failed",
      screenshotError: "Stockage indisponible.",
    });
    expect(uploadFeedbackScreenshotMock).toHaveBeenCalledWith("bug-42", expect.any(File));
    expect(fetchMock).toHaveBeenCalledOnce();

    vi.unstubAllGlobals();
  });

  it("accepts a serialized description exactly at the API limit", () => {
    const { questionnaire, values, pagePath } = valuesForDescriptionLength(
      "improvement",
      FEEDBACK_DESCRIPTION_MAX_LENGTH,
    );
    const description = formatQuestionnaireDescription(
      questionnaire,
      values,
      pagePath,
      "fr",
    );

    expect(description).toHaveLength(FEEDBACK_DESCRIPTION_MAX_LENGTH);
    expect(isFeedbackDescriptionWithinLimit(description)).toBe(true);
  });

  it("blocks a serialized description one character over the API limit before fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { questionnaire, values } = valuesForDescriptionLength(
      "improvement",
      FEEDBACK_DESCRIPTION_MAX_LENGTH + 1,
    );

    await expect(
      submitFeedbackQuestionnaire(createSubmissionInput("improvement", { questionnaire, values })),
    ).rejects.toThrow("Votre retour est trop long");
    expect(fetchMock).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("surfaces an API failure instead of treating it as a submission", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "Quota atteint." }), {
          status: 429,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(
      submitFeedbackQuestionnaire(createSubmissionInput("idea")),
    ).rejects.toThrow("Quota atteint.");

    vi.unstubAllGlobals();
  });
});
