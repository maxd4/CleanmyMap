import { describe, expect, it } from "vitest";
import { buildPreparationDataFromForm } from "./payload";
import { buildActionPayload, buildBaseForm } from "./payload.test-fixtures";

describe("action declaration participant composition", () => {
  it("uses category sources for participants and keeps operational units separate", () => {
    const form = buildBaseForm();
    form.childrenCount = "2";
    form.retiredCount = "2";
    form.volunteersCount = "8";
    form.adultCount = "4";

    const payload = buildActionPayload(form);

    expect(payload.volunteersCount).toBe(8);
    expect(payload.volunteerParticipation).toMatchObject({
      childrenCount: 2,
      adultCount: 4,
      retiredCount: 2,
    });
    expect(payload.volunteerParticipation).not.toHaveProperty("participantsCount");
    expect(payload.volunteerParticipation).not.toHaveProperty("effectiveVolunteerUnits");
    expect(payload.preparationData?.volunteerParticipation).toEqual({
      childrenCount: 2,
      adultCount: 4,
      retiredCount: 2,
    });
  });

  it("uses the declared total when the final category split is unknown", () => {
    const form = buildBaseForm();
    form.volunteersCount = "7";
    form.childrenCount = "";
    form.adultCount = "";
    form.retiredCount = "";

    const payload = buildActionPayload(form);

    expect(payload.volunteersCount).toBe(7);
    expect(payload.volunteerParticipation).toEqual({
      childrenCount: null,
      adultCount: null,
      retiredCount: null,
    });
  });

  it("derives adults from total 15 when both optional categories are known", () => {
    const form = buildBaseForm();
    form.volunteersCount = "15";
    form.childrenCount = "1";
    form.retiredCount = "1";
    form.adultCount = "11";

    const payload = buildActionPayload(form);

    expect(payload.volunteerParticipation).toMatchObject({
      childrenCount: 1,
      adultCount: 13,
      retiredCount: 1,
    });
    expect(payload.volunteersCount).toBe(15);
    expect(payload.preparationData?.volunteerParticipation).toEqual({
      childrenCount: 1,
      adultCount: 11,
      retiredCount: 1,
    });
  });

  it("keeps adults unknown when either optional category is unknown", () => {
    const form = buildBaseForm();
    form.volunteersCount = "15";
    form.childrenCount = "1";
    form.retiredCount = "";
    form.adultCount = "13";

    const payload = buildActionPayload(form);

    expect(payload.volunteersCount).toBe(15);
    expect(payload.volunteerParticipation).toMatchObject({
      childrenCount: 1,
      adultCount: null,
      retiredCount: null,
    });
  });

  it("keeps preparation composition on its separate category-based contract", () => {
    const form = buildBaseForm();
    form.volunteersCount = "15";
    form.childrenCount = "1";
    form.retiredCount = "1";
    form.adultCount = "13";

    const preparation = buildPreparationDataFromForm(form);

    expect(preparation.volunteerParticipation).toEqual({
      childrenCount: 1,
      adultCount: 13,
      retiredCount: 1,
    });
  });
});
