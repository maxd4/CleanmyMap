"use client";

import { useMemo } from "react";
import { useTranslation } from "@/lib/i18n/use-translation";
import { InfiniteBadge } from "./infinite-badge";
import { SensitiveZoneBadge } from "../sensitive-zone-badge";
import type { GamificationProgressionState } from "@/lib/gamification/progression/progression-types";
import { findBadgeDefinitionByFamily } from "@/lib/gamification/progression/badge-catalog";

export function InfiniteBadgesPanel({
  totals,
}: {
  totals: {
    newPlaces?: number;
    organisationCount?: number;
    participationCount?: number;
    cleanZonesCount?: number;
    cartographyCount?: number;
    productFeedbackCount?: number;
    regularityCount?: number;
    versatilityCount?: number;
    sensitiveZoneApaisement?: Parameters<typeof SensitiveZoneBadge>[0]["summary"] | null;
    moderationProgression?: GamificationProgressionState | null;
  };
}) {
  const { t } = useTranslation("gamification");

  const items = useMemo(
    () => [
      ...([
        ["explorer", "exploration", "map-pin", totals.newPlaces ?? 0, "lieux"],
        ["organisation", "organisation", "users", totals.organisationCount ?? 0, "actions"],
        ["participant", "participation", "footprints", totals.participationCount ?? 0, "actions"],
        ["clean-zones", "clean_zones", "leaf", totals.cleanZonesCount ?? 0, "zones"],
        ["cartography", "cartography", "route", totals.cartographyCount ?? 0, "contributions"],
        ["regularity", "regularity", "calendar-days", totals.regularityCount ?? 0, "mois"],
        ["versatility", "versatility", "layers", totals.versatilityCount ?? 0, "cycles"],
        ["product-feedback", "product_feedback", "messages-square", totals.productFeedbackCount ?? 0, "retours"],
      ] as const).map(([family, mission, icon, total, unitLabel]) => ({
        family, icon, total, unitLabel,
        title: findBadgeDefinitionByFamily(family)?.label ?? mission,
        description: findBadgeDefinitionByFamily(family)?.rule.description ?? mission,
      })),
    ],
    [totals.organisationCount, totals.newPlaces, totals.participationCount, totals.cleanZonesCount,
      totals.cartographyCount, totals.regularityCount, totals.versatilityCount, totals.productFeedbackCount],
  );

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-100/80">
          {t("badge.panel.eyebrow")}
        </p>
        <p className="mt-2 text-sm font-bold text-amber-50/70">
          {t("badge.panel.subtitle")}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {items.map((item) => (
          <InfiniteBadge
            key={item.family}
            icon={item.icon}
            title={item.title}
            description={item.description}
            total={item.total}
            step={1}
            unitLabel={item.unitLabel}
            family={item.family}
          />
        ))}
      </div>

      {totals.moderationProgression ? (
        <InfiniteBadge
          icon="shield-check"
          title="Modération"
          description="Dossiers uniques réellement résolus"
          total={totals.moderationProgression.currentValue}
          step={1}
          unitLabel="dossiers"
          family="moderation"
        />
      ) : null}

      {totals.sensitiveZoneApaisement ? (
        <div className="pt-1">
          <SensitiveZoneBadge summary={totals.sensitiveZoneApaisement} />
        </div>
      ) : null}
    </div>
  );
}
