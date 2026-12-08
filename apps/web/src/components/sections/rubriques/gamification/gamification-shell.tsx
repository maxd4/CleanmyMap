import type { LucideIcon } from "lucide-react";

export function SectionLabel({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#c51f1f] text-white shadow-[0_10px_30px_rgba(197,31,31,0.28)]">
        <Icon size={18} strokeWidth={2.3} />
      </div>
      <div className="space-y-1">
        <h3 className="text-[11px] font-black uppercase tracking-[0.28em] text-[#211312]">
          {title}
        </h3>
        <p className="max-w-2xl text-[13px] leading-relaxed text-[#7f635d]">
          {subtitle}
        </p>
      </div>
    </div>
  );
}
export function GamificationPanelLoading({
  ariaLabel,
  headingWidth,
  cardHeight,
}: {
  ariaLabel: string;
  headingWidth: string;
  cardHeight: string;
}) {
  return (
    <section className="rounded-[2.25rem] border border-[#ead8d2] bg-white p-6 shadow-[0_18px_60px_rgba(126,31,20,0.08)] lg:p-7">
      <div className="animate-pulse space-y-4" aria-label={ariaLabel}>
        <div className="h-4 w-52 rounded-full bg-[#f5e7e2]" />
        <div className={`h-7 ${headingWidth} rounded-full bg-[#f5e7e2]`} />
        <div className="grid gap-3 lg:grid-cols-2">
          <div className={`${cardHeight} rounded-[1.35rem] bg-[#fff8f6]`} />
          <div className={`${cardHeight} rounded-[1.35rem] bg-[#fff8f6]`} />
        </div>
      </div>
    </section>
  );
}
