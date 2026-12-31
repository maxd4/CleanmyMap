import { describe, expect, it } from "vitest";
import {
  parseOrganizerAccounts,
} from "./payload";
import { buildActionPayload, buildBaseForm } from "./payload.test-fixtures";

describe("action declaration payload identity and organisation", () => {
  it("normalizes organizer account tokens before payload creation", () => {
    expect(parseOrganizerAccounts("  @alice, bob ; alice\ncarol  ")).toEqual([
      "alice",
      "bob",
      "carol",
    ]);

    const form = buildBaseForm();
    form.associationName = "Association Sans Murs Paris 15";
    form.organizerAccounts = "alice, bob, alice";

    const payload = buildActionPayload(form);

    expect(payload.organizerAccounts).toEqual(["alice", "bob"]);
  });

  it("forwards the authenticated user metadata unchanged", () => {
    const form = buildBaseForm();
    const userMetadata = {
      userId: "user-test-123",
      username: "alice",
      displayName: "Alice Test",
      email: "alice@example.com",
    };

    const payload = buildActionPayload(form, userMetadata);

    expect(payload.userMetadata).toEqual(userMetadata);
  });

  it("keeps the record type in the payload", () => {
    const form = buildBaseForm();
    form.recordType = "clean_place";
    form.routeTopology = "point_to_point";
    form.arrivalLocationLabel = "Complément du lieu";

    const payload = buildActionPayload(form);

    expect(payload.recordType).toBe("clean_place");
    expect(payload.routeTopology).toBe("loop");
    expect(payload.arrivalLocationLabel).toBe("Complément du lieu");
    expect(payload.preparationData?.zoneCiblePrevue).toBe("Complément du lieu");
    expect(payload.preparationData?.arrivalCoordinates).toBeUndefined();
  });

  it("does not re-inject out-of-range manual coordinates into the payload", () => {
    const form = buildBaseForm();
    form.latitude = "91";
    form.longitude = "2.3522";

    const payload = buildActionPayload(form);

    expect(payload.latitude).toBeUndefined();
    expect(payload.longitude).toBeUndefined();
  });

  it("keeps the structure type separate from the organizer name", () => {
    const form = buildBaseForm();
    form.associationName = "Action spontanée";
    form.organizerType = "student_association";
    form.organizerAccounts = "club-etudiant";

    const payload = buildActionPayload(form);

    expect(payload.organizerType).toBe("student_association");
    expect(payload.associationName).toBe("Action spontanée");
  });

  it("normalizes the other volunteer UI sentinel before payload creation", () => {
    const form = buildBaseForm();
    form.actorName = "Bénévole invité";
    form.associationName = "__autre_benevole__";

    const payload = buildActionPayload(form);

    expect(payload.actorName).toBe("Bénévole invité");
    expect(payload.associationName).toBe("Action spontanée");
  });

  it("preserves selected organizer accounts for spontaneous actions", () => {
    const form = buildBaseForm();
    form.associationName = "Action spontanée";
    form.organizerAccounts = "alice, bob";

    const payload = buildActionPayload(form);

    expect(payload.associationName).toBe("Action spontanée");
    expect(payload.organizerAccounts).toEqual(["alice", "bob"]);
  });

  it("persists an explicit collaboration declaration only for a non-spontaneous action", () => {
    const form = buildBaseForm();
    form.cleanmymapCollaborationDeclared = true;
    expect(buildActionPayload(form).cleanmymapCollaborationDeclared).toBe(true);
    form.organizerType = "spontaneous";
    expect(buildActionPayload(form).cleanmymapCollaborationDeclared).toBe(false);
  });


});
