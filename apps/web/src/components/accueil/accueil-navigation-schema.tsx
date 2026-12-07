import { ArrowRight, BookOpen, Leaf, MapPinned } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";

const pillars = [
  {
    id: "numerique",
    eyebrow: "Volet numérique",
    title: "Agir sur le terrain",
    description:
      "Une plateforme open source pour organiser, rejoindre et valoriser les cleanwalks.",
    points: [
      "Cartographier les actions",
      "Mobiliser les communautés",
      "Mesurer et partager les résultats",
    ],
    href: "/actions/map",
    cta: "Découvrir la plateforme",
    icon: MapPinned,
    visual: "map",
  },
  {
    id: "pedagogique",
    eyebrow: "Volet pédagogique",
    title: "Comprendre pour agir",
    description:
      "Des ateliers de sensibilisation destinés aux établissements scolaires, en complément des cleanwalks.",
    points: [
      "Sensibiliser les élèves",
      "Comprendre le développement durable",
      "Relier apprentissage et action",
    ],
    href: "/learn/ecole",
    cta: "Découvrir les ateliers",
    icon: BookOpen,
    visual: "learn",
  },
] as const;

function NavigationLandscape() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
      viewBox="0 0 1440 680"
      preserveAspectRatio="none"
    >
      <path d="M0 130c150-70 270-57 410-10 132 44 235 14 352-50 128-70 230-51 350 30 110 74 199 75 328 20v365H0Z" fill="#c6f2dc" opacity=".34" />
      <path d="M0 220c137-38 247-20 355 28 122 54 215 51 334-19 125-73 231-64 360 12 122 72 244 71 391-24v463H0Z" fill="#d9f4e7" opacity=".3" />
      <path d="M0 0h1440v70c-142 32-236 91-335 134-128 56-218 55-338-5-135-68-254-64-378 8C265 279 160 274 0 201Z" fill="#f7fffb" opacity=".28" />
      <path d="M0 607c182-34 332-10 485 30 164 44 308 54 473 13 173-43 309-45 482-5v35H0Z" fill="#c8f1dc" opacity=".46" />
      <path d="M52 204c21-54 43-88 74-119 31 32 48 59 56 105-43-11-82-5-130 14Zm1248 379c21-54 43-88 74-119 27 30 43 57 50 103-43-10-79-3-123 16Z" fill="#b5ead1" opacity=".45" />
    </svg>
  );
}

function PillarIllustration({ type }: { type: "map" | "learn" }) {
  const isMap = type === "map";
  const accent = isMap ? "#047857" : "#a64b08";
  const pale = isMap ? "#d1fae5" : "#ffe5b6";

  return (
    <svg aria-hidden="true" viewBox="0 0 460 180" preserveAspectRatio="none" className="h-full w-full rounded-[1.4rem]">
      <rect width="460" height="180" fill={isMap ? "#ecfdf5" : "#fff9d6"} />
      <path d="M0 112c58-33 104-31 157-3 58 30 100 24 153-12 57-39 97-35 150 3v80H0Z" fill={pale} />
      <path d="M0 142c64-23 108-19 159 3 58 26 106 18 153-11 60-37 100-31 148-5v51H0Z" fill={accent} opacity=".18" />
      {isMap ? (
        <>
          <path d="M75 132c46-37 85-28 123-6 44 25 74 18 117-18 25-21 49-27 79-24" fill="none" stroke={accent} strokeDasharray="7 9" strokeWidth="4" />
          <circle cx="76" cy="132" r="9" fill={accent} /><circle cx="198" cy="126" r="9" fill={accent} /><circle cx="315" cy="108" r="9" fill={accent} />
          <path d="M340 77c0-15 12-27 27-27s27 12 27 27c0 20-27 48-27 48s-27-28-27-48Z" fill={accent} />
          <circle cx="367" cy="77" r="8" fill="white" />
        </>
      ) : (
        <>
          <path d="M112 68c25-20 57-20 82 0v67c-25-20-57-20-82 0Zm82 0c25-20 57-20 82 0v67c-25-20-57-20-82 0Z" fill="white" stroke={accent} strokeWidth="5" strokeLinejoin="round" />
          <path d="M127 85h48m-48 15h48m33-15h48m-48 15h48" stroke={accent} strokeWidth="4" strokeLinecap="round" opacity=".65" />
          <path d="M332 131c0-22 8-39 23-55 15 16 23 33 23 55Zm-14 8h74v8h-74Z" fill={accent} opacity=".8" />
        </>
      )}
      <circle cx="72" cy="46" r="18" fill="white" opacity=".75" />
      <circle cx="97" cy="45" r="24" fill="white" opacity=".75" />
      <circle cx="125" cy="48" r="16" fill="white" opacity=".75" />
    </svg>
  );
}

export function HomeNavigationSchema() {
  return (
    <section
      data-homepage-section="navigation"
      aria-labelledby="home-navigation-title"
      className="relative isolate mx-auto w-[calc(100%_-_4px)] max-w-none py-9 sm:py-11"
    >
      <NavigationLandscape />
      <div className="cmm-page-width relative z-10 px-4 sm:px-8 lg:px-0">
        <header className="mx-auto text-center">
          <h2 id="home-navigation-title" className="text-balance text-emerald-950 text-[clamp(2rem,4.4vw,4.5rem)] font-black leading-none tracking-[-0.03em]">
            L&apos;union fait la force
          </h2>
          <p className="mx-auto mt-3 max-w-3xl text-balance text-base font-semibold leading-snug text-slate-700 sm:text-lg">
            Sensibiliser, mobiliser et agir ensemble en faveur de l&apos;environnement.
          </p>
        </header>

        <div className="mt-7 grid items-stretch gap-4 sm:mt-8 sm:grid-cols-2 sm:gap-6">
          {pillars.map((pillar) => {
            const Icon = pillar.icon;
            const isLearning = pillar.id === "pedagogique";
            return (
              <article
                key={pillar.id}
                className={`flex min-w-0 flex-col rounded-[1.75rem] border-2 p-3 shadow-[0_24px_54px_-38px_rgba(15,23,42,0.3)] sm:p-4 ${isLearning ? "border-amber-200 bg-white" : "border-emerald-200 bg-white"}`}
              >
                <div className="relative h-32 shrink-0 rounded-[1.4rem] sm:h-36 lg:h-40">
                  <PillarIllustration type={pillar.visual} />
                  <span className={`absolute -bottom-5 left-5 grid size-14 place-items-center rounded-full border-4 border-white shadow-sm sm:left-6 ${isLearning ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
                    <Icon aria-hidden="true" className="size-7" />
                  </span>
                </div>
                <div className="flex flex-1 flex-col px-2 pb-2 pt-8 sm:px-3">
                  <p className={`text-xs font-black uppercase tracking-[0.12em] ${isLearning ? "text-amber-800" : "text-emerald-800"}`}>
                    {pillar.eyebrow}
                  </p>
                  <h3 className="mt-1 text-balance text-2xl font-black leading-tight tracking-tight text-slate-950 sm:text-3xl">
                    {pillar.title}
                  </h3>
                  <p className="mt-2 max-w-prose text-sm leading-snug text-slate-700 sm:text-base">
                    {pillar.description}
                  </p>
                  <ul className="mt-3 grid gap-1.5 text-sm font-medium leading-snug text-slate-800 sm:text-base">
                    {pillar.points.map((point) => (
                      <li key={point} className="flex min-w-0 items-start gap-2">
                        <Leaf aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${isLearning ? "text-amber-700" : "text-emerald-700"}`} />
                        <span className="min-w-0">{point}</span>
                      </li>
                    ))}
                  </ul>
                  {isLearning ? (
                    <p className="mt-3 text-sm font-bold text-amber-900">
                      Une vingtaine d&apos;ateliers en cours de conception
                    </p>
                  ) : null}
                  <div className="mt-auto pt-4">
                    <CmmButton
                      href={pillar.href}
                      tone={isLearning ? "secondary" : "primary"}
                      variant="pill"
                      className="min-h-11 w-full justify-center gap-2 px-4 text-sm font-black sm:w-fit"
                    >
                      {pillar.cta}
                      <ArrowRight aria-hidden="true" size={16} />
                    </CmmButton>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <p className="mt-4 text-center text-xs font-semibold tracking-wide text-slate-700 sm:mt-5 sm:text-sm">
          Engagement citoyen <span aria-hidden="true">·</span> Sciences participatives <span aria-hidden="true">·</span> Open source
        </p>
      </div>
    </section>
  );
}
