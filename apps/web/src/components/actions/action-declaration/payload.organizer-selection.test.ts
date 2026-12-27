import { describe, expect, it } from "vitest";
import { buildActionPayload, buildBaseForm } from "./payload.test-fixtures";
import {
  mergeOrganizerAccountSelection,
  preservePersistedOrganizerPrimary,
  preserveSpontaneousOrganizerName,
} from "./payload";

describe("action declaration organizer selection", () => {
  it("puts a selected spontaneous organizer first without duplicating or exceeding the server limit", () => {
    expect(mergeOrganizerAccountSelection("alice, bob, alice", ["bob"])).toEqual(["bob", "alice"]);
    const fullSelection = Array.from({ length: 20 }, (_, index) => `user-${index}`);
    expect(mergeOrganizerAccountSelection(fullSelection.join(", "), ["user-0"])).toEqual([
      "user-0",
      ...fullSelection.slice(1),
    ]);
    expect(mergeOrganizerAccountSelection(fullSelection.join(", "), ["user-new"])).toEqual(fullSelection);

    const form = buildBaseForm();
    form.associationName = "Action spontanée";
    form.organizerAccounts = mergeOrganizerAccountSelection("alice, bob", ["referent"]).join(", ");
    const payload = buildActionPayload(form);

    expect(payload.organizerAccounts).toEqual(["referent", "alice", "bob"]);
  });

  it("keeps existing spontaneous accounts when Autre is chosen and avoids a false pending label", () => {
    const accounts = ["user-primary", "user-helper"];

    expect(mergeOrganizerAccountSelection(accounts.join(", "), [])).toEqual(accounts);
    expect(preserveSpontaneousOrganizerName("Organisateur en attente de compte", "Organisateur en attente de compte", accounts))
      .toBe("user-primary");
    expect(preserveSpontaneousOrganizerName("Alice", "Organisateur en attente de compte", accounts)).toBe("Alice");
    expect(preserveSpontaneousOrganizerName("", "Organisateur en attente de compte", [])).toBe("Organisateur en attente de compte");
  });

  it("keeps the persisted primary first without restoring an explicitly removed co-organizer", () => {
    expect(
      mergeOrganizerAccountSelection("user-primary, user-helper", ["user-new"], {
        persistedPrimaryId: "user-primary",
      }),
    ).toEqual(["user-primary", "user-new", "user-helper"]);
    expect(preservePersistedOrganizerPrimary("user-helper, user-new", "user-primary")).toEqual([
      "user-primary",
      "user-helper",
      "user-new",
    ]);
  });
});
