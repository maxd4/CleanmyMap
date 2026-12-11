import { describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "../payload";
import { buildBeforeActionPayload, validateBeforeActionForm } from "./form-logic";

function buildValidPreActionForm() {
  return {
    ...createInitialFormState("legacy-alias", "action"),
    actionTitle: "Nettoyage du canal",
    actionDate: "2026-10-09",
    associationName: "Association locale",
    organizerType: "association" as const,
    departureLocationLabel: "Quai nord",
  };
}

describe("pre-action volunteer forecast", () => {
  it("keeps an empty forecast empty while preserving the SQL compatibility count", () => {
    const form = buildValidPreActionForm();
    form.volunteersCount = "";
    form.childrenCount = "";
    form.adultCount = "";
    form.retiredCount = "";

    expect(validateBeforeActionForm(form)).toEqual([]);
    const payload = buildBeforeActionPayload({
      form,
      userMetadata: { userId: "user-creator", displayName: "Maxence" },
    });

    expect(payload.volunteersCount).toBe(1);
    expect(payload.preparationData?.volunteersExpected).toBeUndefined();
  });

  it("persists an explicit total without manufacturing category values", () => {
    const form = buildValidPreActionForm();
    form.volunteersCount = "12";
    form.childrenCount = "";
    form.adultCount = "";
    form.retiredCount = "";

    expect(validateBeforeActionForm(form)).toEqual([]);
    const payload = buildBeforeActionPayload({
      form,
      userMetadata: { userId: "user-creator", displayName: "Maxence" },
    });

    expect(payload.volunteersCount).toBe(12);
    expect(payload.preparationData?.volunteersExpected).toBe(12);
    expect(payload.preparationData?.volunteerParticipation).toEqual({
      childrenCount: null,
      adultCount: null,
      retiredCount: null,
    });
  });

  it("accepts a structure-derived zero total without creating age categories", () => {
    const form = buildValidPreActionForm();
    form.volunteersCount = "0";
    form.organizationalRelations = { primaryExpectedParticipants: 0, independentExpectedParticipants: 0 };

    expect(validateBeforeActionForm(form)).toEqual([]);
    const payload = buildBeforeActionPayload({ form, userMetadata: { userId: "user-creator" } });
    expect(payload.volunteersCount).toBe(0);
    expect(payload.preparationData?.volunteerParticipation).toEqual({ childrenCount: null, adultCount: null, retiredCount: null });
  });

  it("keeps structure totals identical through validation and the persistence payload", () => {
    const form = buildValidPreActionForm();
    form.organizationalRelations = {
      primaryExpectedParticipants: 60,
      independentExpectedParticipants: 1,
      coorganizers: [{
        structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e",
        organizerType: "association",
        organizerId: "org-co",
        name: "Association partenaire",
        expectedParticipants: 2,
      }],
    };
    form.volunteersCount = "63";

    expect(validateBeforeActionForm(form)).toEqual([]);
    const payload = buildBeforeActionPayload({ form, userMetadata: { userId: "user-creator" } });
    expect(payload.volunteersCount).toBe(63);
    expect(payload.preparationData?.volunteersExpected).toBe(63);
    expect(payload.preparationData?.organizationalRelations).toEqual(form.organizationalRelations);
  });

  it.each(["0", "10000"])("accepts an effectif boundary of %s", (count) => {
    const form = buildValidPreActionForm();
    form.volunteersCount = count;
    form.organizationalRelations = { primaryExpectedParticipants: Number(count), independentExpectedParticipants: 0 };
    expect(validateBeforeActionForm(form)).toEqual([]);
  });

  it("rejects out-of-range totals and unnamed co-organizers without dropping their draft row", () => {
    const form = buildValidPreActionForm();
    const incomplete = {
      structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e",
      organizerType: "association" as const,
      organizerId: null,
      name: "",
      expectedParticipants: 10001,
    };
    form.volunteersCount = "10001";
    form.organizationalRelations = { coorganizers: [incomplete] };
    const messages = validateBeforeActionForm(form).map((issue) => issue.message);
    expect(messages).toContain("Le nombre de bénévoles attendus doit être un entier positif ou nul.");
    expect(messages).toContain("Renseignez le nom de chaque structure coorganisatrice ou supprimez sa ligne avant l'enregistrement.");
    expect(messages).toContain("Chaque effectif doit être un entier compris entre 0 et 10 000.");
  });

  it("ignores legacy demographic draft values because categories now come from the participant registry", () => {
    const form = buildValidPreActionForm();
    form.volunteersCount = "12";
    form.childrenCount = "2";
    form.adultCount = "4";
    form.retiredCount = "";

    form.retiredCount = "invalid legacy value";
    expect(validateBeforeActionForm(form)).toEqual([]);
    const payload = buildBeforeActionPayload({ form, userMetadata: { userId: "user-creator" } });
    expect(payload.preparationData?.volunteerParticipation).toEqual({
      childrenCount: null,
      adultCount: null,
      retiredCount: null,
    });
  });
});

describe("pre-action route topology", () => {
  it("requires an explicit arrival for point-to-point actions", () => {
    const form = buildValidPreActionForm();
    form.routeTopology = "point_to_point";
    form.arrivalLocationLabel = "";

    expect(validateBeforeActionForm(form).map((issue) => issue.message)).toContain(
      "Indiquez l'arrivée pour un parcours départ → arrivée.",
    );

    form.arrivalLocationLabel = "Place de la République, Paris";
    expect(validateBeforeActionForm(form)).toEqual([]);
  });

  it("keeps a loop independent from a stale arrival label in its payload", () => {
    const form = buildValidPreActionForm();
    form.routeTopology = "loop";
    form.arrivalLocationLabel = "Ancienne arrivée";

    const payload = buildBeforeActionPayload({
      form,
      userMetadata: { userId: "user-creator", displayName: "Maxence" },
    });

    expect(payload.routeTopology).toBe("loop");
    expect(payload.arrivalLocationLabel).toBeUndefined();
    expect(payload.preparationData?.zoneCiblePrevue).toBeUndefined();
  });
});

describe("pre-action temporal validation", () => {
  it("keeps a new action date and duration empty until explicitly entered", () => {
    const form = createInitialFormState("Maxence", "action");

    expect(form.actionDate).toBe("");
    expect(form.durationMinutes).toBe("");
    expect(validateBeforeActionForm(buildValidPreActionForm())).toEqual([]);
  });

  it("reports temporal errors on their concerned fields", () => {
    const form = buildValidPreActionForm();
    form.meetingTime = "09:30";
    form.departureTime = "09:00";
    form.durationMinutes = "120";
    form.eventStartTime = "09:00";
    form.eventEndTime = "10:00";

    expect(validateBeforeActionForm(form).map((issue) => issue.field)).toEqual([
      "departureTime",
      "durationMinutes",
    ]);

    form.departureTime = "09:30";
    form.eventEndTime = "12:00";

    expect(validateBeforeActionForm(form)).toEqual([]);
  });

  it("does not validate an absent optional global window as a zero-duration event", () => {
    const form = buildValidPreActionForm();
    form.durationMinutes = "";
    form.meetingTime = "09:00";
    form.departureTime = "09:00";

    expect(validateBeforeActionForm(form)).toEqual([]);
  });

  it("validates preserved global-window values before sending the unchanged payload", () => {
    const form = buildValidPreActionForm();
    form.eventStartTime = "25:00";
    form.eventEndTime = "08:00";
    form.durationMinutes = "1500";

    expect(validateBeforeActionForm(form).map((issue) => issue.field)).toEqual([
      "durationMinutes",
      "eventStartTime",
    ]);
  });

  it("preserves the saved timezone and global window in the edit payload", () => {
    const form = buildValidPreActionForm();
    form.actionTimezone = "America/Montreal";
    form.eventStartTime = "08:30";
    form.eventEndTime = "11:00";

    const payload = buildBeforeActionPayload({
      form,
      userMetadata: { userId: "user-creator" },
    });

    expect(payload).toMatchObject({
      actionTimezone: "America/Montreal",
      eventStartTime: "08:30",
      eventEndTime: "11:00",
    });
  });
});

describe("pre-action identity payload", () => {
  it("carries an explicit organization handoff, including enterprise duplication, but not action editing", () => {
    const organizationId = "00000000-0000-4000-8000-000000000001";
    const siteId = "00000000-0000-4000-8000-000000000002";
    try {
      vi.stubGlobal("window", { location: { search: `?organizationId=${organizationId}&siteId=${siteId}` } });
      expect(buildBeforeActionPayload({ form: buildValidPreActionForm(), userMetadata: { userId: "creator" } }).organizationLink)
        .toEqual({ organizationId, siteId });

      vi.stubGlobal("window", { location: { search: `?organizationId=${organizationId}&duplicateFrom=source-action` } });
      expect(buildBeforeActionPayload({ form: buildValidPreActionForm(), userMetadata: { userId: "creator" } }).organizationLink)
        .toEqual({ organizationId, siteId: null });

      vi.stubGlobal("window", { location: { search: "?duplicateFrom=source-action" } });
      expect(buildBeforeActionPayload({ form: buildValidPreActionForm(), userMetadata: { userId: "creator" } }).organizationLink)
        .toBeUndefined();

      vi.stubGlobal("window", { location: { search: `?actionId=source-action&organizationId=${organizationId}` } });
      expect(buildBeforeActionPayload({ form: buildValidPreActionForm(), userMetadata: { userId: "creator" } }).organizationLink)
        .toBeUndefined();

      expect(buildBeforeActionPayload({
        form: buildValidPreActionForm(),
        userMetadata: { userId: "creator" },
        organizationLink: { organizationId, siteId, organizationName: "E2E Organization" },
      }).organizationLink).toEqual({ organizationId, siteId });
      expect(buildBeforeActionPayload({
        form: buildValidPreActionForm(),
        userMetadata: { userId: "creator" },
        organizationLink: null,
      }).organizationLink).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("defaults to public and persists the private invitation choice", () => {
    const form = buildValidPreActionForm();
    expect(form.accessMode).toBe("public");
    form.accessMode = "invite_link";

    const payload = buildBeforeActionPayload({
      form,
      userMetadata: { userId: "user-creator", displayName: "Maxence" },
    });

    expect(payload.accessMode).toBe("invite_link");
    expect(payload.actionPhase).toBe("pre_action");
  });

  it("sends the authenticated creator label and distinct organizer/participant ids", () => {
    const form = createInitialFormState("legacy-alias", "action");
    form.associationName = "Association locale";
    form.organizerType = "association";
    form.organizerAccounts = "user-organizer, user-organizer";
    form.participantAccounts = ["user-participant", "user-participant"];

    const payload = buildBeforeActionPayload({
      form,
      userMetadata: {
        userId: "user-creator",
        displayName: "Maxence",
        handle: "maxence_deroome",
      },
    });

    expect(payload.actorName).toBe("Maxence");
    expect(payload.organizerAccounts).toEqual(["user-organizer"]);
    expect(payload.participantAccounts).toEqual(["user-participant"]);
  });
});
