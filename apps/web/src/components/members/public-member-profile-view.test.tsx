import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PublicMemberProfileView } from "./public-member-profile-view";

const profile = {
  profileId: "user-public-1",
  displayName: "Camille",
  handle: "camille_verte",
  previousHandle: "camille_old",
  avatarUrl: null,
  bio: "Je participe aux actions locales.",
  gamification: { level: 4, xpValidated: 120, badges: [{ id: "current-public", title: "Action fiable", kind: "grade" as const }] },
  activity: { confirmedActions: 3, actions: [{ date: "2026-12-30", type: "Nettoyage" }], page: 1, hasMore: true, contributions: ["participation" as const] },
  territory: "Paris",
};

describe("PublicMemberProfileView", () => {
  it("shows the current identity and owner edit link without exposing private fields", () => {
    const markup = renderToStaticMarkup(
      <PublicMemberProfileView profile={profile} locale="fr" isOwner />,
    );

    expect(markup).toContain("Camille");
    expect(markup).toContain("@camille_verte");
    expect(markup).toContain("Ancien pseudonyme : @camille_old");
    expect(markup).toContain('href="/reglages"');
    expect(markup).toContain("Badges actuels publics");
    expect(markup).toContain("Action fiable");
    expect(markup).toContain("Participations publiques vérifiées");
    expect(markup).toContain("2026-12-30 · Nettoyage");
    expect(markup).toContain("participation confirmée à une action publique terminée");
    expect(markup).toContain("href=\"/membres/camille_verte?actions_page=2\"");
    expect(markup).not.toContain("user-public-1");
    expect(markup).not.toMatch(/email|téléphone/i);
  });

  it("does not offer editing to an anonymous or third-party viewer", () => {
    const markup = renderToStaticMarkup(
      <PublicMemberProfileView profile={profile} locale="en" isOwner={false} />,
    );

    expect(markup).toContain("Camille");
    expect(markup).not.toContain("Edit my profile");
  });

  it("omits sections when their consented projection is absent", () => {
    const markup = renderToStaticMarkup(
      <PublicMemberProfileView
        profile={{ ...profile, previousHandle: null, bio: null, gamification: null, activity: null, territory: null }}
        locale="en"
        isOwner={false}
      />,
    );

    expect(markup).not.toContain("Progress");
    expect(markup).not.toContain("Activity");
    expect(markup).not.toContain("Territory:");
    expect(markup).not.toContain("Previous handle");
  });

  it("does not offer a next page beyond the bounded maximum", () => {
    const markup = renderToStaticMarkup(
      <PublicMemberProfileView
        profile={{ ...profile, activity: { ...profile.activity!, page: 100, hasMore: true } }}
        locale="en"
        isOwner={false}
      />,
    );

    expect(markup).not.toContain("actions_page=101");
  });
});
