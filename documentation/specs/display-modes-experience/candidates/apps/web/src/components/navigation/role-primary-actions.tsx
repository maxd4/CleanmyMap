"use client";

import Link from "next/link";
import { trackRoleCtaClick } from "@/lib/analytics/navigation-client";
import type { CtaSlot } from "@/lib/domain-language";
import { getProfileActions, type AppProfile, type ProfileAction } from "@/lib/profiles";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { cn } from "@/lib/utils";

const ACTION_SLOT_LABELS = [
  { fr: "Faire maintenant", en: "Act now" },
  { fr: "Gérer", en: "Manage" },
  { fr: "Vérifier", en: "Check" },
  { fr: "Approfondir", en: "Explore" },
] as const;

type RolePrimaryActionsProps = {
  profile: AppProfile;
  title?: string;
  tone?: "light" | "dark" | "warm";
  actionsOverride?: ProfileAction[];
  /** @deprecated All available actions are preserved in every display mode. */
  preserveAll?: boolean;
};

function resolveCtaSlot(index: number): CtaSlot {
  if (index === 0) return "primary";
  if (index === 1) return "secondary";
  return "additional";
}

type ToneTheme = {
  section: string;
  heading: string;
  primaryCard: string;
  secondaryCard: string;
  slotPrimary: string;
  slotSecondary: string;
  badgePrimary: string;
  badgeSecondary: string;
  titlePrimary: string;
  titleSecondary: string;
  detailPrimary: string;
  detailSecondary: string;
};

const TONE_THEMES: Record<NonNullable<RolePrimaryActionsProps["tone"]>, ToneTheme> = {
  light: {
    section: "border-slate-200 bg-white",
    heading: "cmm-text-primary decoration-emerald-500",
    primaryCard: "border-emerald-500 bg-emerald-50 text-emerald-950 hover:bg-emerald-100",
    secondaryCard: "border-slate-200 bg-white text-slate-900 hover:border-emerald-200 hover:bg-emerald-50",
    slotPrimary: "text-emerald-700",
    slotSecondary: "text-slate-500",
    badgePrimary: "border-emerald-200 bg-white/70 text-emerald-700",
    badgeSecondary: "border-slate-200 bg-slate-50 text-slate-500",
    titlePrimary: "",
    titleSecondary: "",
    detailPrimary: "opacity-90",
    detailSecondary: "cmm-text-caption text-slate-600",
  },
  dark: {
    section: "border-white/10 bg-black/25",
    heading: "text-white decoration-amber-400",
    primaryCard:
      "border-amber-300/80 bg-amber-100 text-slate-900 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.2),inset_0_1px_0_rgba(255,255,255,0.7)] hover:bg-amber-50 hover:border-amber-400 hover:-translate-y-0.5 hover:shadow-[0_6px_20px_-4px_rgba(0,0,0,0.25)]",
    secondaryCard:
      "border-orange-300/60 bg-orange-100/80 text-slate-900 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.15),inset_0_1px_0_rgba(255,255,255,0.6)] hover:bg-amber-100 hover:border-amber-300 hover:-translate-y-0.5 hover:shadow-[0_6px_20px_-4px_rgba(0,0,0,0.2)]",
    slotPrimary: "text-amber-700",
    slotSecondary: "text-orange-600",
    badgePrimary: "border-amber-300/60 bg-amber-200/60 text-amber-900",
    badgeSecondary: "border-orange-200/60 bg-orange-100/60 text-orange-800",
    titlePrimary: "text-slate-900",
    titleSecondary: "text-slate-900",
    detailPrimary: "text-slate-600",
    detailSecondary: "text-slate-600",
  },
  warm: {
    section:
      "border-amber-200/20 bg-[linear-gradient(145deg,rgba(44,28,15,0.76)_0%,rgba(124,53,15,0.78)_52%,rgba(245,158,11,0.24)_100%)]",
    heading: "text-white decoration-amber-300",
    primaryCard:
      "border-amber-200/30 bg-[linear-gradient(135deg,rgba(69,26,3,0.88)_0%,rgba(124,45,18,0.86)_52%,rgba(251,146,60,0.36)_100%)] text-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.12)] hover:border-amber-200/50 hover:bg-[linear-gradient(135deg,rgba(82,33,8,0.90)_0%,rgba(154,52,18,0.88)_52%,rgba(245,158,11,0.42)_100%)] hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-4px_rgba(0,0,0,0.24)]",
    secondaryCard:
      "border-orange-200/25 bg-[linear-gradient(135deg,rgba(59,29,9,0.82)_0%,rgba(124,53,15,0.78)_52%,rgba(251,146,60,0.28)_100%)] text-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.14),inset_0_1px_0_rgba(255,255,255,0.10)] hover:border-orange-200/40 hover:bg-[linear-gradient(135deg,rgba(82,33,8,0.88)_0%,rgba(154,52,18,0.84)_52%,rgba(245,158,11,0.34)_100%)] hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-4px_rgba(0,0,0,0.2)]",
    slotPrimary: "text-amber-100",
    slotSecondary: "text-orange-100",
    badgePrimary: "border-amber-200/30 bg-amber-100/18 text-amber-50",
    badgeSecondary: "border-orange-200/22 bg-orange-100/14 text-orange-50",
    titlePrimary: "text-white",
    titleSecondary: "text-white",
    detailPrimary: "text-white",
    detailSecondary: "text-white/78",
  },
};

const SIMPLE_TONE: ToneTheme = {
  section: "border-[color:var(--border-default)] bg-[color:var(--cmm-surface-background)]",
  heading: "cmm-text-primary",
  primaryCard: "border-[color:var(--border-strong)] bg-[color:var(--cmm-surface-background)] cmm-text-primary",
  secondaryCard: "border-[color:var(--border-default)] bg-[color:var(--cmm-surface-background)] cmm-text-primary",
  slotPrimary: "cmm-text-primary",
  slotSecondary: "cmm-text-secondary",
  badgePrimary: "border-[color:var(--border-strong)] cmm-text-primary",
  badgeSecondary: "border-[color:var(--border-default)] cmm-text-secondary",
  titlePrimary: "cmm-text-primary",
  titleSecondary: "cmm-text-primary",
  detailPrimary: "cmm-text-secondary",
  detailSecondary: "cmm-text-secondary",
};

export function RolePrimaryActions({
  profile,
  title = "Actions principales",
  tone = "light",
  actionsOverride,
}: RolePrimaryActionsProps) {
  const { locale, displayMode } = useSitePreferences();
  const actions = actionsOverride ?? getProfileActions(profile);
  const gridClassName = "grid-cols-1 sm:grid-cols-2 xl:grid-cols-4";
  const theme = displayMode === "exhaustif" ? TONE_THEMES[tone] : SIMPLE_TONE;
  const transition = displayMode === "sobre"
    ? "transition-none"
    : displayMode === "exhaustif" ? "transition-all duration-200 motion-reduce:transition-none" : "transition-colors duration-150 motion-reduce:transition-none";

  return (
    <section
      className={cn("rounded-3xl border p-5", theme.section, transition)}
    >
      {title && <h2
        className={cn(
          "text-base font-semibold underline decoration-4 underline-offset-4",
          theme.heading,
        )}
      >
        {title}
      </h2>}

      <div className={cn("grid gap-4", title && "mt-4", gridClassName)}>
        {actions.map((action, index) => {
          const isPrimary = index === 0;
          const slotLabel =
            ACTION_SLOT_LABELS[index] ?? ACTION_SLOT_LABELS[ACTION_SLOT_LABELS.length - 1];

          return (
            <Link
              key={`${action.href}-${index}`}
              href={action.href}
              onClick={() =>
                trackRoleCtaClick({
                  profile,
                  ctaType: resolveCtaSlot(index),
                  href: action.href,
                  label: action.label[locale],
                })
              }
              className={cn(
                "group flex h-full flex-col justify-between rounded-2xl border px-5 py-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transform-none",
                isPrimary ? theme.primaryCard : theme.secondaryCard,
                transition,
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <p
                  className={cn(
                    "text-xs font-black uppercase tracking-[0.24em]",
                    isPrimary ? theme.slotPrimary : theme.slotSecondary,
                  )}
                >
                  {slotLabel[locale]}
                </p>
                <span
                  className={cn(
                    "rounded-full border px-2 py-1 text-xs font-bold uppercase tracking-[0.18em]",
                    isPrimary ? theme.badgePrimary : theme.badgeSecondary,
                  )}
                >
                  {index === 0
                    ? locale === "fr"
                      ? "Prioritaire"
                      : "Priority"
                    : locale === "fr"
                      ? "Rapide"
                      : "Quick"}
                </span>
              </div>

              <div className="mt-4 space-y-1">
                <p
                  className={cn(
                    "font-bold",
                    "text-lg",
                    isPrimary ? theme.titlePrimary : theme.titleSecondary,
                  )}
                >
                  {action.label[locale]}
                </p>
                <p
                  className={cn(
                    "mt-1 font-medium",
                    "text-sm",
                    isPrimary ? theme.detailPrimary : theme.detailSecondary,
                  )}
                >
                  {action.description[locale]}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
