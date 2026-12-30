"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import type { UserIdentity } from "@/lib/authz";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { getProfileLabel, type AppProfile } from "@/lib/profiles";
import { getRoleMenuGroups } from "./account-identity-chip.helpers";
import { useActiveRoleMutation } from "./use-active-role-mutation";

export type AccountIdentityController = {
  locale: Parameters<typeof getProfileLabel>[1];
  handleActiveRoleMutation: (profile: AppProfile | null) => Promise<void>;
  isUpdatingProfile: boolean;
  profileError: string | null;
  hasPendingPromotionRequest: boolean;
  gamificationBadges: UserIdentity["badges"];
  profileMenuGroups: ReturnType<typeof getRoleMenuGroups>;
  profileOptions: AppProfile[];
  isRoleMenuOpen: boolean;
  setIsRoleMenuOpen: (open: boolean) => void;
  isBadgeMenuOpen: boolean;
  setIsBadgeMenuOpen: (open: boolean) => void;
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: (open: boolean) => void;
};

async function fetchPromotionPendingStatus(): Promise<boolean> {
  try {
    const promotionResponse = await fetch("/api/account/promotion-requests", {
      headers: { Accept: "application/json" },
    });
    if (!promotionResponse.ok) return false;
    const promotionPayload = (await promotionResponse.json()) as {
      items?: Array<{ status?: unknown }>;
    };
    return promotionPayload.items?.[0]?.status === "pending_owner_review";
  } catch {
    return false;
  }
}

export function useAccountIdentityController(
  identity: UserIdentity | null,
): AccountIdentityController {
  const userId = identity?.userId ?? null;
  const { locale } = useSitePreferences();
  const { handleActiveRoleMutation, isUpdatingProfile, profileError } =
    useActiveRoleMutation(userId);
  const [trackedUserId, setTrackedUserId] = useState<string | null>(userId);
  const [openMenu, setOpenMenu] = useState<"role" | "badge" | "mobile" | null>(null);
  if (trackedUserId !== userId) {
    setTrackedUserId(userId);
    setOpenMenu(null);
  }

  const { data: hasPendingPromotionRequest = false } = useSWR<boolean>(
    userId ? ["account-promotion-requests", userId] : null,
    fetchPromotionPendingStatus,
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      shouldRetryOnError: false,
      dedupingInterval: 120_000,
    },
  );

  const isRoleMenuOpen = openMenu === "role";
  const isBadgeMenuOpen = openMenu === "badge";
  const isMobileMenuOpen = openMenu === "mobile";
  const setIsRoleMenuOpen = (open: boolean) =>
    setOpenMenu((current) => (open ? "role" : current === "role" ? null : current));
  const setIsBadgeMenuOpen = (open: boolean) =>
    setOpenMenu((current) => (open ? "badge" : current === "badge" ? null : current));
  const setIsMobileMenuOpen = (open: boolean) =>
    setOpenMenu((current) => (open ? "mobile" : current === "mobile" ? null : current));
  const gamificationBadges = useMemo(
    () => (identity?.badges ?? []).filter((badge) =>
      badge.id !== "admin" && !badge.id.startsWith("role_") && !badge.id.startsWith("profile_")),
    [identity?.badges],
  );
  const profileMenuGroups = useMemo(
    () => getRoleMenuGroups(identity?.role ?? "benevole"),
    [identity?.role],
  );
  const profileOptions = useMemo(
    () => [...profileMenuGroups.openProfiles, ...profileMenuGroups.obtainedProfiles],
    [profileMenuGroups],
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mediaQuery = window.matchMedia("(min-width: 1280px)");
    const closeBreakpointMenus = () => setOpenMenu(null);
    mediaQuery.addEventListener("change", closeBreakpointMenus);
    return () => mediaQuery.removeEventListener("change", closeBreakpointMenus);
  }, []);

  return {
    locale,
    handleActiveRoleMutation,
    isUpdatingProfile,
    profileError,
    hasPendingPromotionRequest,
    gamificationBadges,
    profileMenuGroups,
    profileOptions,
    isRoleMenuOpen,
    setIsRoleMenuOpen,
    isBadgeMenuOpen,
    setIsBadgeMenuOpen,
    isMobileMenuOpen,
    setIsMobileMenuOpen,
  };
}
