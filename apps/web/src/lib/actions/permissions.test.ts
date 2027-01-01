import { describe, expect, it } from "vitest";
import {
  canManageAction,
  canEditActionForm,
  canManageActionFormEditors,
  canManageActionByRelation,
  canManageActionsGlobally,
  canModerateActionsGlobally,
  canOverrideActionParticipants,
  canEditValidatedImpact,
  canReviewActionParticipants,
  canViewActionModerationAudit,
  canValidateActionAdministrativeRequirements,
} from "./permissions";

describe("action permissions", () => {
  it("grants form editing to an explicit delegate without granting action management", () => {
    const identity = { userId: "delegate-1", role: "benevole" as const, activeRole: "benevole" as const };
    const action = { createdByClerkId: "creator-1" };
    expect(canEditActionForm(identity, action, ["organizer-1"], ["delegate-1"])).toBe(true);
    expect(canEditActionForm(identity, action, ["organizer-1"], [])).toBe(false);
    expect(
      canEditActionForm(
        { userId: "outsider-1", role: "benevole", activeRole: "benevole" },
        action,
        ["organizer-1"],
        ["delegate-1"],
      ),
    ).toBe(false);
    expect(canManageAction(identity, action, ["organizer-1"])).toBe(false);
    expect(canEditActionForm(undefined, action, [], [])).toBe(false);
    expect(canManageActionFormEditors(undefined, action, [])).toBe(false);
  });

  it("allows any coorganizer to edit the form without granting outsiders access", () => {
    const action = { createdByClerkId: "creator-1" };
    const organizers = ["primary-1", "coorganizer-1"];

    expect(
      canEditActionForm(
        { userId: "coorganizer-1", role: "benevole", activeRole: "benevole" },
        action,
        organizers,
        [],
      ),
    ).toBe(true);
    expect(
      canEditActionForm(
        { userId: "outsider-1", role: "benevole", activeRole: "benevole" },
        action,
        organizers,
        [],
      ),
    ).toBe(false);
  });

  it("limits privilege grants to the creator, any coorganizer and active admin/max", () => {
    const action = { createdByClerkId: "creator-1" };
    expect(canManageActionFormEditors({ userId: "creator-1", role: "benevole", activeRole: "benevole" }, action, [])).toBe(true);
    expect(canManageActionFormEditors({ userId: "primary-1", role: "benevole", activeRole: "benevole" }, action, ["primary-1"])).toBe(true);
    expect(canManageActionFormEditors({ userId: "secondary-1", role: "benevole", activeRole: "benevole" }, action, ["primary-1", "secondary-1"])).toBe(true);
    expect(canManageActionFormEditors({ userId: "outsider-1", role: "benevole", activeRole: "benevole" }, action, ["primary-1"])).toBe(false);
    expect(canManageActionFormEditors({ userId: "admin-1", role: "admin", activeRole: "benevole" }, action, [])).toBe(false);
    expect(canManageActionFormEditors({ userId: "admin-1", role: "benevole", activeRole: "admin" }, action, [])).toBe(true);
    expect(canManageActionFormEditors({ userId: "max-1", role: "max", activeRole: "max" }, action, [])).toBe(true);
  });

  it("does not grant operational management to the creator without an organizer relation", () => {
    const identity = { userId: "creator-1", role: "benevole" as const, activeRole: "benevole" as const };
    const action = { createdByClerkId: "creator-1" };
    expect(canManageAction(identity, action, [])).toBe(false);
    expect(canEditActionForm(identity, action, [], [])).toBe(true);
  });

  it("keeps retrospective ownership relation-only, including for privileged roles", () => {
    const action = { createdByClerkId: "creator-1" };
    expect(canManageActionByRelation({ userId: "creator-1" }, action, [])).toBe(false);
    expect(canManageActionByRelation({ userId: "coorganizer-1" }, action, ["coorganizer-1"])).toBe(true);
    expect(canManageActionByRelation({ userId: "admin-1" }, action, [])).toBe(false);
  });

  it("rejects missing identities and unrelated users for relation-only management", () => {
    expect(
      canManageActionByRelation(null, { createdByClerkId: null }, []),
    ).toBe(false);
    expect(
      canManageActionByRelation(undefined, { createdByClerkId: null }, []),
    ).toBe(false);
    expect(
      canManageActionByRelation(
        { userId: "outsider-1" },
        { createdByClerkId: null },
        ["organizer-1"],
      ),
    ).toBe(false);
  });
  it.each(["admin", "max", "elu"] as const)(
    "allows the privileged active role %s to validate administrative requirements",
    (activeRole) => {
      expect(
        canValidateActionAdministrativeRequirements(
          { userId: "privileged-1", activeRole },
          { createdByClerkId: "creator-1" },
          [],
        ),
      ).toBe(true);
    },
  );

  it.each(["benevole", "coordinateur", "scientifique", "entreprise"] as const)(
    "requires the canonical organizer relation for %s",
    (activeRole) => {
      const action = { createdByClerkId: "creator-1" };
      expect(
        canValidateActionAdministrativeRequirements(
          { userId: "creator-1", activeRole },
          action,
          [],
        ),
      ).toBe(false);
      expect(
        canValidateActionAdministrativeRequirements(
          { userId: "organizer-1", activeRole },
          action,
          ["organizer-1", "coorganizer-1"],
        ),
      ).toBe(true);
    },
  );

  it.each([
    ["benevole", false],
    ["coordinateur", false],
    ["scientifique", false],
    ["entreprise", false],
    ["elu", false],
    ["admin", true],
    ["max", true],
  ] as const)("limits global action capabilities to admin/max: %s", (activeRole, expected) => {
    const identity = {
      userId: "actor-user",
      role: activeRole,
      activeRole,
    };

    expect(canModerateActionsGlobally(identity)).toBe(expected);
    expect(canManageActionsGlobally(identity)).toBe(expected);
    expect(canOverrideActionParticipants(identity)).toBe(expected);
    expect(canViewActionModerationAudit(identity)).toBe(expected);
    expect(
      canEditValidatedImpact(identity),
    ).toBe(expected);
  });

  it("lets only admin/max override participant review", () => {
    expect(canOverrideActionParticipants({ activeRole: "admin" })).toBe(true);
    expect(canOverrideActionParticipants({ activeRole: "max" })).toBe(true);
    expect(canOverrideActionParticipants({ activeRole: "elu" })).toBe(false);
    expect(canModerateActionsGlobally({ activeRole: "elu" })).toBe(false);
  });

  it("does not treat a granted admin role as an organizer relation when the active role is benevole", () => {
    const identity = {
      userId: "admin-1",
      role: "admin" as const,
      activeRole: "benevole" as const,
    };
    const action = { createdByClerkId: "creator-1" };

    expect(canManageAction(identity, action, [])).toBe(false);
    expect(canReviewActionParticipants(identity, action, [])).toBe(false);
    expect(
      canValidateActionAdministrativeRequirements(identity, action, []),
    ).toBe(false);
  });

  it.each(["admin", "max"] as const)(
    "uses the privileged active role %s as the only global action capability",
    (activeRole) => {
      const identity = {
        userId: "privileged-1",
        role: "benevole" as const,
        activeRole,
      };
      expect(canManageAction(identity, { createdByClerkId: "creator-1" }, [])).toBe(true);
    },
  );

  it("keeps operational rights with explicit organizer relations, not creator identity", () => {
    const action = { createdByClerkId: "creator-1" };
    expect(
      canManageAction(
        { userId: "organizer-1", role: "benevole", activeRole: "benevole" },
        action,
        ["organizer-1"],
      ),
    ).toBe(true);
    expect(
      canManageAction(
        { userId: "creator-1", role: "benevole", activeRole: "benevole" },
        action,
        [],
      ),
    ).toBe(false);
    expect(
      canValidateActionAdministrativeRequirements(
        { userId: "creator-1", activeRole: "benevole" },
        action,
        [],
      ),
    ).toBe(false);
  });

  it("lets organizers review their action participants but not creators without an organizer relation", () => {
    expect(
      canReviewActionParticipants(
        {
          userId: "creator-1",
          role: "benevole",
          activeRole: "benevole",
        },
        {
          createdByClerkId: "creator-1",
        },
        [],
      ),
    ).toBe(false);

    expect(
      canReviewActionParticipants(
        {
          userId: "organizer-1",
          role: "benevole",
          activeRole: "benevole",
        },
        {
          createdByClerkId: "creator-1",
        },
        ["organizer-1", "coorganizer-1"],
      ),
    ).toBe(true);

    expect(
      canReviewActionParticipants(
        {
          userId: "coorganizer-1",
          role: "benevole",
          activeRole: "benevole",
        },
        {
          createdByClerkId: "creator-1",
        },
        ["organizer-1", "coorganizer-1"],
      ),
    ).toBe(true);
  });

  it("normalizes relational identifiers and rejects blank identities", () => {
    const action = { createdByClerkId: " creator-1 " };

    expect(
      canReviewActionParticipants(
        { userId: "creator-1", role: "benevole", activeRole: "benevole" },
        action,
        [],
      ),
    ).toBe(false);
    expect(
      canManageActionFormEditors(
        { userId: "creator-1", role: "benevole", activeRole: "benevole" },
        action,
        [],
      ),
    ).toBe(true);
    expect(
      canReviewActionParticipants(
        { userId: "organizer-1", role: "benevole", activeRole: "benevole" },
        { createdByClerkId: "creator-1" },
        [" organizer-1 "],
      ),
    ).toBe(true);
    expect(
      canReviewActionParticipants(
        { userId: " ", role: "benevole", activeRole: "benevole" },
        action,
        [],
      ),
    ).toBe(false);
  });

  it("rejects missing identities and blank identifiers even when targets are blank", () => {
    expect(
      canReviewActionParticipants(undefined, { createdByClerkId: "" }, [""]),
    ).toBe(false);
    expect(
      canReviewActionParticipants(
        { userId: undefined as never, role: "benevole", activeRole: "benevole" },
        { createdByClerkId: "" },
        [""],
      ),
    ).toBe(false);
    expect(
      canManageActionByRelation(
        { userId: " " },
        { createdByClerkId: " " },
        [" "],
      ),
    ).toBe(false);
    expect(
      canValidateActionAdministrativeRequirements(undefined, {}, []),
    ).toBe(false);
    expect(
      canReviewActionParticipants(
        { userId: " ", role: "benevole", activeRole: "benevole" },
        { createdByClerkId: " " },
        [" "],
      ),
    ).toBe(false);
    expect(
      canReviewActionParticipants(
        { userId: "", role: "benevole", activeRole: "benevole" },
        { createdByClerkId: "creator-1" },
        [" "],
      ),
    ).toBe(false);
    expect(
      canValidateActionAdministrativeRequirements(
        { userId: undefined as never, activeRole: "benevole" },
        {},
        [],
      ),
    ).toBe(false);
  });

  it("does not resolve a missing identity through organizer relations", () => {
    expect(
      canManageAction(undefined, {}, ["user_organizer"]),
    ).toBe(false);
    expect(
      canManageAction({ userId: "", role: "benevole", activeRole: "benevole" }, {}, ["user_organizer"]),
    ).toBe(false);
  });

  it("matches a sole organizer after trimming its identifier", () => {
    expect(
      canValidateActionAdministrativeRequirements(
        { userId: "organizer-1", activeRole: "benevole" },
        { createdByClerkId: "creator-1" },
        [" organizer-1 "],
      ),
    ).toBe(true);
    expect(
      canValidateActionAdministrativeRequirements(
        { userId: " organizer-1 ", activeRole: "benevole" },
        { createdByClerkId: "creator-1" },
        ["organizer-1"],
      ),
    ).toBe(true);
    expect(
      canValidateActionAdministrativeRequirements(
        { userId: "outsider-1", activeRole: "benevole" },
        { createdByClerkId: "creator-1" },
        ["organizer-1"],
      ),
    ).toBe(false);
  });

  it("rejects outside users from action participant review", () => {
    expect(
      canReviewActionParticipants(
        {
          userId: "outside-1",
          role: "benevole",
          activeRole: "benevole",
        },
        {
          createdByClerkId: "creator-1",
        },
        ["organizer-1", "coorganizer-1"],
      ),
    ).toBe(false);
  });

  it("keeps action management relational for an elected outsider", () => {
    const action = { createdByClerkId: "creator-1" };

    expect(
      canReviewActionParticipants(
        { userId: "outside-1", role: "elu", activeRole: "elu" },
        action,
        ["organizer-1"],
      ),
    ).toBe(false);
    expect(
      canReviewActionParticipants(
        { userId: "admin-1", role: "admin", activeRole: "admin" },
        action,
        [],
      ),
    ).toBe(true);
  });

  it("uses active admin capabilities only for an account that obtained admin", () => {
    const identity = {
      userId: "admin-1",
      role: "admin" as const,
      activeRole: "admin" as const,
    };

    expect(canManageActionsGlobally(identity)).toBe(true);
    expect(canModerateActionsGlobally(identity)).toBe(true);
    expect(canOverrideActionParticipants(identity)).toBe(true);
    expect(canEditValidatedImpact(identity)).toBe(true);

    expect(
      canManageActionsGlobally({ ...identity, activeRole: "benevole" }),
    ).toBe(false);
    expect(
      canModerateActionsGlobally({ ...identity, activeRole: "benevole" }),
    ).toBe(false);
    expect(
      canOverrideActionParticipants({ ...identity, activeRole: "elu" }),
    ).toBe(false);
    expect(canEditValidatedImpact({ ...identity, activeRole: "elu" })).toBe(false);
  });
});
