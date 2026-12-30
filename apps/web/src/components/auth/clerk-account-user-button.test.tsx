import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const clerkMock = vi.hoisted(() => ({
  userButtonProps: null as Record<string, unknown> | null,
}));

vi.mock("@clerk/nextjs", () => {
  const UserButton = Object.assign(
    ({ children, ...props }: { children?: React.ReactNode } & Record<string, unknown>) => {
      clerkMock.userButtonProps = props;
      return <div>{children}</div>;
    },
    {
      UserProfileLink: ({ url, label }: { url: string; label: string }) => <a href={url}>{label}</a>,
    },
  );
  return { UserButton };
});

import { AUTH_CLERK_USER_PROFILE_APPEARANCE } from "./auth-page-shell";
import {
  ClerkAccountUserButton,
  openCleanMyMapUserProfile,
} from "./clerk-account-user-button";

describe("ClerkAccountUserButton", () => {
  it.each([
    ["fr", "Profil CleanMyMap"],
    ["en", "CleanMyMap profile"],
  ] as const)("keeps the %s public profile link in the Clerk profile modal", (locale, label) => {
    const markup = renderToStaticMarkup(<ClerkAccountUserButton locale={locale} />);

    expect(markup).toContain(`<a href="/profil">${label}</a>`);
    expect(clerkMock.userButtonProps).toMatchObject({
      userProfileMode: "modal",
      userProfileProps: { appearance: AUTH_CLERK_USER_PROFILE_APPEARANCE },
    });
  });

  it("opens the branded Clerk profile with a translated link back to the public profile", () => {
    const openUserProfile = vi.fn();

    openCleanMyMapUserProfile(openUserProfile, "Profil CleanMyMap");

    expect(openUserProfile).toHaveBeenCalledWith({
      appearance: AUTH_CLERK_USER_PROFILE_APPEARANCE,
      customPages: [{ label: "Profil CleanMyMap", url: "/profil" }],
    });
  });
});
