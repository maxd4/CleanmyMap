"use client";

import { UserButton } from "@clerk/nextjs";
import { UserRound } from "lucide-react";
import type { ComponentProps } from "react";

import { AUTH_CLERK_USER_PROFILE_APPEARANCE } from "./auth-page-shell";

type Locale = "fr" | "en";

type ClerkAccountUserButtonProps = {
  locale: Locale;
  appearance?: ComponentProps<typeof UserButton>["appearance"];
};

type ClerkUserProfileOpenOptions = {
  appearance: typeof AUTH_CLERK_USER_PROFILE_APPEARANCE;
  customPages: Array<{ label: string; url: string }>;
};

export function openCleanMyMapUserProfile(
  openUserProfile: (options: ClerkUserProfileOpenOptions) => void,
  publicProfileLabel: string,
) {
  openUserProfile({
    appearance: AUTH_CLERK_USER_PROFILE_APPEARANCE,
    customPages: [{ label: publicProfileLabel, url: "/profil" }],
  });
}

export function ClerkAccountUserButton({
  locale,
  appearance,
}: ClerkAccountUserButtonProps) {
  const profileLabel = locale === "fr" ? "Profil CleanMyMap" : "CleanMyMap profile";

  return (
    <UserButton
      appearance={appearance}
      userProfileMode="modal"
      userProfileProps={{ appearance: AUTH_CLERK_USER_PROFILE_APPEARANCE }}
    >
      <UserButton.UserProfileLink
        url="/profil"
        label={profileLabel}
        labelIcon={<UserRound aria-hidden="true" />}
      />
    </UserButton>
  );
}
