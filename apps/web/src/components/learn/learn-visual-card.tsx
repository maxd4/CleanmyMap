import Link from "next/link";
import {
  ArrowRight,
  Brain,
  CalendarDays,
  CheckCircle2,
  Compass,
  Layers3,
  BookOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  LearnCardVisual,
  LearnLinkCard,
  LearnLocale,
} from "@/lib/learning/learn-rubric-data";

type LearnVisualCardProps = {
  locale: LearnLocale;
  card: LearnLinkCard;
  index?: number;
  compact?: boolean;
  className?: string;
};

const TONE_CLASSES: Record<
  LearnCardVisual["tone"],
  { shell: string; badge: string; glow: string; border: string; accent: string; fill: string }
> = {
  amber: {
    shell: "bg-[linear-gradient(180deg,rgba(255,248,231,0.98),rgba(255,255,255,0.94))]",
    badge: "border-amber-200 bg-amber-50 text-amber-900",
    glow: "from-amber-300/24 via-orange-200/14 to-transparent",
    border: "hover:border-amber-300",
    accent: "text-amber-700",
    fill: "bg-amber-600",
  },
  cyan: {
    shell: "bg-[linear-gradient(180deg,rgba(255,250,238,0.98),rgba(255,255,255,0.94))]",
    badge: "border-orange-200 bg-orange-50 text-orange-900",
    glow: "from-orange-300/22 via-amber-200/16 to-transparent",
    border: "hover:border-orange-300",
    accent: "text-orange-700",
    fill: "bg-orange-500",
  },
  emerald: {
    shell: "bg-[linear-gradient(180deg,rgba(255,248,232,0.98),rgba(255,255,255,0.94))]",
    badge: "border-amber-200 bg-amber-50 text-amber-900",
    glow: "from-amber-300/24 via-orange-200/16 to-transparent",
    border: "hover:border-amber-300",
    accent: "text-amber-700",
    fill: "bg-amber-500",
  },
  violet: {
    shell: "bg-[linear-gradient(180deg,rgba(255,248,232,0.98),rgba(255,255,255,0.94))]",
    badge: "border-orange-200 bg-amber-100 text-orange-900",
    glow: "from-orange-300/24 via-amber-200/16 to-transparent",
    border: "hover:border-orange-300",
    accent: "text-orange-700",
    fill: "bg-orange-600",
  },
};

const MOTIF_ICONS: Record<LearnCardVisual["motif"], typeof Layers3> = {
  layers: Layers3,
  path: Compass,
  quiz: Brain,
  calendar: CalendarDays,
  guides: CheckCircle2,
  resources: BookOpen,
};

function getLocaleText(locale: LearnLocale, text: { fr: string; en: string }) {
  return text[locale];
}

function getActionLabel(locale: LearnLocale, motif: LearnCardVisual["motif"]) {
  switch (motif) {
    case "path":
      return locale === "fr" ? "Ouvrir la carte" : "Open map";
    case "quiz":
      return locale === "fr" ? "Lancer le quiz" : "Start quiz";
    case "calendar":
      return locale === "fr" ? "Voir le calendrier" : "View calendar";
    case "guides":
      return locale === "fr" ? "Ouvrir le guide" : "Open guide";
    case "resources":
      return locale === "fr" ? "Voir la ressource" : "View resource";
    default:
      return locale === "fr" ? "Explorer le contexte" : "Explore context";
  }
}

function renderMotif(motif: LearnCardVisual["motif"], tone: LearnCardVisual["tone"]) {
  const Icon = MOTIF_ICONS[motif];
  const iconTone = TONE_CLASSES[tone].accent;
  const iconFill = TONE_CLASSES[tone].fill;

  if (motif === "path") {
    return (
      <div className="relative flex h-full items-center justify-center">
        <div className="absolute left-6 right-6 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-slate-900/10" />
        <div className={cn("absolute left-6 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full", iconFill)} />
        <div className={cn("absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full", iconFill)} />
        <div className={cn("absolute right-6 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full", iconFill)} />
        <div className="absolute left-1/2 top-5 -translate-x-1/2 rounded-2xl border border-amber-200 bg-white px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.18em] text-amber-700 shadow-sm">
          <Icon size={14} className={cn("mr-1 inline-block align-text-bottom", iconTone)} />
          route
        </div>
      </div>
    );
  }

  if (motif === "quiz") {
    return (
      <div className="relative flex h-full items-end justify-center gap-3">
        <div className="absolute inset-x-6 top-6 rounded-2xl border border-slate-200 bg-white/80 p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
              quiz
            </span>
            <Icon size={14} className={iconTone} />
          </div>
          <div className="mt-3 grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((dot) => (
              <span
                key={dot}
                className={cn(
                  "h-2.5 rounded-full",
                dot <= 2 ? "bg-amber-300" : dot === 3 ? "bg-orange-400" : "bg-amber-200",
                )}
              />
            ))}
          </div>
        </div>
        <span className="h-12 w-12 rounded-2xl border border-amber-200 bg-amber-100/90 shadow-sm" />
        <span className="h-20 w-12 rounded-2xl border border-amber-200 bg-orange-100/90 shadow-sm" />
        <span className="h-16 w-12 rounded-2xl border border-amber-200 bg-amber-50/90 shadow-sm" />
      </div>
    );
  }

  if (motif === "calendar") {
    return (
      <div className="grid h-full grid-cols-3 gap-2">
         {Array.from({ length: 9 }, (_, index) => (
          <span
            key={index}
            className={cn(
              "rounded-xl border shadow-sm",
              index === 1 || index === 4 || index === 7
                ? "border-amber-200 bg-amber-100"
                : index === 2 || index === 6
                  ? "border-orange-200 bg-orange-100"
                  : "border-slate-200 bg-white",
            )}
          />
        ))}
      </div>
    );
  }

  if (motif === "guides") {
    return (
      <div className="flex h-full items-end justify-center gap-2">
        <span className="h-12 w-16 rounded-2xl border border-slate-200 bg-white shadow-sm" />
        <span className="h-18 w-16 rounded-2xl border border-amber-200 bg-amber-100/95 shadow-sm" />
        <span className="h-14 w-16 rounded-2xl border border-slate-200 bg-white shadow-sm" />
      </div>
    );
  }

  if (motif === "resources") {
    return (
      <div className="relative flex h-full items-center justify-center">
        <div className="grid h-24 w-24 place-items-center rounded-3xl border border-amber-200 bg-white shadow-sm">
          <Icon size={24} className={iconTone} />
        </div>
        <div className="absolute bottom-2 right-2 rounded-2xl border border-amber-200 bg-white px-2 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-amber-700 shadow-sm">
          repère
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full items-end justify-center gap-2">
      <span className="h-16 w-12 rounded-2xl border border-slate-200 bg-white shadow-sm" />
      <span className="h-24 w-12 rounded-2xl border border-slate-200 bg-white shadow-sm" />
      <span className="h-20 w-12 rounded-2xl border border-slate-200 bg-white shadow-sm" />
    </div>
  );
}

export function LearnVisualCard({
  locale,
  card,
  index,
  compact = false,
  className,
}: LearnVisualCardProps) {
  const tone = TONE_CLASSES[card.visual.tone];

  return (
    <Link
      href={card.href}
      aria-label={`${card.title} - ${getActionLabel(locale, card.visual.motif)}`}
      className={cn(
        "group flex h-full flex-col overflow-hidden rounded-[1.75rem] border border-slate-200 bg-white shadow-sm transition duration-150 ease-out hover:-translate-y-1 hover:shadow-lg",
        tone.border,
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 focus-visible:ring-offset-2 focus-visible:ring-offset-white",
        className,
      )}
    >
      <div className={cn("relative overflow-hidden p-4 sm:p-5", tone.shell)}>
        <div
          className={cn(
            "pointer-events-none absolute inset-0 bg-gradient-to-b",
            tone.glow,
          )}
          aria-hidden="true"
        />

        <div className="relative flex items-start justify-between gap-3">
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.18em]",
              tone.badge,
            )}
          >
            {getLocaleText(locale, card.visual.badge)}
          </span>
          <span className="inline-flex h-8 items-center rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
            {index ? `0${index}` : "01"}
          </span>
        </div>

        <div className={cn("relative mt-4 grid gap-4", compact ? "sm:grid-cols-[1fr_0.9fr]" : "sm:grid-cols-[1.05fr_0.95fr]")}>
          <div className={cn("rounded-[1.4rem] border border-slate-200 bg-white/85 p-3 shadow-sm", compact ? "h-24" : "h-32")}>
            {renderMotif(card.visual.motif, card.visual.tone)}
          </div>

          <div className="space-y-3">
            {card.visual.stats?.length ? (
              <div className="grid grid-cols-2 gap-2">
                {card.visual.stats.map((stat) => (
                  <div
                    key={`${card.href}-${stat.value}-${stat.label[locale]}`}
                    className="rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-sm"
                  >
                    <p className={cn("text-base font-black tracking-tight", tone.accent)}>
                      {stat.value}
                    </p>
                    <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
                      {getLocaleText(locale, stat.label)}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {card.visual.chips.slice(0, compact ? 1 : 2).map((chip) => (
                <span
                  key={`${card.href}-${chip[locale]}`}
                  className="inline-flex min-h-8 items-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-600 shadow-sm"
                >
                  {getLocaleText(locale, chip)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-5">
        <div className="space-y-2">
          <h3 className="line-clamp-2 text-lg font-black tracking-tight cmm-text-primary">
            {card.title}
          </h3>
          <p className="line-clamp-3 text-sm leading-relaxed cmm-text-secondary sm:line-clamp-2">
            <span className="text-slate-900 dark:text-slate-100">{card.detail}</span>
          </p>
        </div>

        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 shadow-sm">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
            {locale === "fr" ? "Accès direct" : "Direct access"}
          </p>
          <span className="mt-1 inline-flex items-center gap-2 text-sm font-bold text-slate-900">
            {getActionLabel(locale, card.visual.motif)}
            <ArrowRight size={14} aria-hidden="true" />
          </span>
        </div>
      </div>
    </Link>
  );
}
