"use client";

import { useClerk } from "@clerk/nextjs";
import { LogOut, Settings, Shield, UserRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { openCleanMyMapUserProfile } from "@/components/auth/clerk-account-user-button";
import type { ActivityStatus } from "@/lib/account/activity-status";
import type { Locale } from "@/lib/ui/preferences";
import { cn } from "@/lib/utils";

export function signOutToPublicHome(
  signOut: (options: { redirectUrl: string }) => Promise<unknown>,
) {
  return signOut({ redirectUrl: "/" });
}

export function AccountMenuActions({
  locale,
  activityStatus,
  isUpdatingActivityStatus,
  isAccountLoading = false,
  activityStatusError,
  onActivityStatusChange,
  onClose,
  onTrackNavigation,
}: {
  locale: Locale;
  activityStatus: ActivityStatus;
  isUpdatingActivityStatus: boolean;
  isAccountLoading?: boolean;
  activityStatusError: string | null;
  onActivityStatusChange: () => void;
  onClose: () => void;
  onTrackNavigation: (href: string, label: string, spaceId: string | null) => void;
}) {
  const { openUserProfile, signOut } = useClerk();
  const [actionError, setActionError] = useState<string | null>(null);
  const isFrench = locale === "fr";
  const links = [
    { href: "/dashboard", label: isFrench ? "Mon espace personnel" : "My personal space", icon: UserRound },
    { href: "/reglages", label: isFrench ? "Paramètres du compte" : "Account settings", icon: Settings },
  ];

  return (
    <>
      <ActivityStatusControl
        activityStatus={activityStatus}
        isUpdatingActivityStatus={isUpdatingActivityStatus}
        isAccountLoading={isAccountLoading}
        activityStatusError={activityStatusError}
        onActivityStatusChange={onActivityStatusChange}
        locale={locale}
      />
      <ul className="mt-3 space-y-1 border-t border-white/12 pt-3" aria-label={isFrench ? "Actions du compte" : "Account actions"}>
        {links.map(({ href, label, icon: Icon }) => (
          <li key={href} role="none">
            <Link
              role="menuitem"
              href={href}
              prefetch={false}
              onClick={() => {
                onClose();
                onTrackNavigation(href, label, null);
              }}
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-slate-100 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/70"
            >
              <Icon className="h-4 w-4 shrink-0 text-emerald-200" aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
        <li role="none">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              openCleanMyMapUserProfile(openUserProfile, isFrench ? "Profil CleanMyMap" : "CleanMyMap profile");
            }}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-slate-100 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/70"
          >
            <Shield className="h-4 w-4 shrink-0 text-emerald-200" aria-hidden="true" />
            {isFrench ? "Sécurité et connexion" : "Security and sign-in"}
          </button>
        </li>
        <li role="separator" className="my-2 border-t border-white/12" />
        <li role="none">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setActionError(null);
              void signOutToPublicHome(signOut).catch(() =>
                setActionError(isFrench ? "La déconnexion n’a pas abouti. Réessayez." : "Sign out failed. Please try again."),
              );
            }}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-rose-100 hover:bg-rose-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300/70"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {isFrench ? "Se déconnecter" : "Sign out"}
          </button>
        </li>
      </ul>
      {actionError ? <p role="alert" className="mt-2 px-2 text-sm text-rose-200">{actionError}</p> : null}
    </>
  );
}

function getActivityStatusLabel(locale: Locale, status: ActivityStatus, isAccountLoading: boolean) {
  if (isAccountLoading) return locale === "fr" ? "Statut : chargement..." : "Status: loading...";
  if (status === "active") return locale === "fr" ? "Statut : actif" : "Status: active";
  return locale === "fr" ? "Statut : inactif" : "Status: inactive";
}

function getActivityStatusActionLabel(locale: Locale, isAccountLoading: boolean, isUpdating: boolean) {
  if (isAccountLoading) return locale === "fr" ? "Patienter" : "Loading";
  if (isUpdating) return locale === "fr" ? "Enregistrement..." : "Saving...";
  return locale === "fr" ? "Changer" : "Toggle";
}

function ActivityStatusControl({
  activityStatus,
  isUpdatingActivityStatus,
  isAccountLoading,
  activityStatusError,
  onActivityStatusChange,
  locale,
}: {
  activityStatus: ActivityStatus;
  isUpdatingActivityStatus: boolean;
  isAccountLoading: boolean;
  activityStatusError: string | null;
  onActivityStatusChange: () => void;
  locale: Locale;
}) {
  const isActive = activityStatus === "active";
  const label = getActivityStatusLabel(locale, activityStatus, isAccountLoading);
  const actionLabel = getActivityStatusActionLabel(locale, isAccountLoading, isUpdatingActivityStatus);

  return (
    <div className="mt-2.5">
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={isActive}
        aria-disabled={isUpdatingActivityStatus || isAccountLoading || undefined}
        aria-busy={isUpdatingActivityStatus || isAccountLoading || undefined}
        disabled={isUpdatingActivityStatus || isAccountLoading}
        onClick={onActivityStatusChange}
        className="flex min-h-11 min-w-11 w-full items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 text-sm font-semibold text-white transition-colors hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/70 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "h-2.5 w-2.5 shrink-0 rounded-full",
              isAccountLoading ? "bg-slate-400" : isActive ? "bg-emerald-400" : "bg-rose-400",
            )}
          />
          <span>{label}</span>
        </span>
        <span className="cmm-text-caption font-medium text-slate-300">{actionLabel}</span>
      </button>
      {activityStatusError ? (
        <span role="alert" aria-live="assertive" className="mt-1 block cmm-text-caption text-rose-300">
          {activityStatusError}
        </span>
      ) : null}
    </div>
  );
}
