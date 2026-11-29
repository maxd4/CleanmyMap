import { ArrowRight } from "lucide-react";

import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import type { ThemeGuide } from "./learn-practice-theme-tabs.data";

export function GuideCard({
  locale,
  guide,
}: {
  locale: LearnLocale;
  guide: ThemeGuide;
}) {
  const Icon = guide.icon;

  return (
    <CmmCard tone="slate" variant="outlined" className="flex h-full flex-col justify-between gap-3 p-4">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="text-base font-bold tracking-tight cmm-text-primary">
              {guide.title[locale]}
            </h4>
          </div>
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--bg-muted)] text-[color:var(--cmm-family-heading)]">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="cmm-text-small leading-relaxed cmm-text-secondary">{guide.detail[locale]}</p>
      </div>

      <CmmButton
        href={guide.href}
        tone="secondary"
        variant="pill"
        className="mt-auto w-full justify-between"
      >
        {guide.cta[locale]}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </CmmButton>
    </CmmCard>
  );
}
