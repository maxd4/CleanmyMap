"use client";

import Link from "next/link";
import {
  ArrowRight,
  GraduationCap,
  Leaf,
  MapPin,
  MessageCircle,
  Users,
} from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { CREDIBILITY_PROOF_CARDS } from "./accueil-credibility-proof-cards";
import {
  CommunityCredibilityLandscape,
  COMMUNITY_CREDIBILITY_TITLE_STYLE,
} from "./accueil-community-credibility-visuals";

const ECOSYSTEM_STEPS = {
  fr: [
    { title: "Sensibiliser", text: "Ateliers scolaires en conception" },
    { title: "Mobiliser", text: "Ressources et participation citoyenne" },
    { title: "Agir", text: "Cleanwalks et actions de terrain" },
    { title: "Valoriser", text: "Actions et résultats documentés" },
  ],
  en: [
    { title: "Raise awareness", text: "School workshops in development" },
    { title: "Mobilize", text: "Resources and citizen participation" },
    { title: "Act", text: "Cleanwalks and field actions" },
    { title: "Show results", text: "Documented actions and results" },
  ],
} as const;

export function HomeCommunityCredibilityPanel() {
  const { displayMode, locale } = useSitePreferences();

  return (
    <div className="relative isolate flex min-w-0 flex-col overflow-hidden rounded-[2.25rem] border border-white/85 bg-white/58 p-5 shadow-[0_28px_70px_-50px_rgba(7,95,71,0.42)] backdrop-blur-xl sm:p-7 lg:min-h-[760px] lg:p-7 xl:p-8">
      <CommunityCredibilityLandscape variant="credibility" />
      <div className="flex items-start gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white/75 text-emerald-700 shadow-[0_16px_30px_-22px_rgba(6,95,70,0.55)]">
          <Leaf size={26} />
        </div>
        <div className="min-w-0">
          <p className="cmm-text-caption font-black uppercase tracking-[0.28em] text-emerald-600">
            Crédibilité
          </p>
          <h2 className="relative mt-2 text-[#063840]" style={COMMUNITY_CREDIBILITY_TITLE_STYLE}>
            Origine, terrain et crédibilité
          </h2>
        </div>
      </div>

      <article
        data-credibility-combined-card
        className="mt-5 flex flex-col rounded-[1.65rem] border border-white/25 bg-[linear-gradient(135deg,#20b384_0%,#179f98_46%,#7569ec_100%)] p-4 text-white shadow-[0_24px_48px_-32px_rgba(4,76,54,0.48)] sm:p-5 lg:p-6"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-emerald-100">
            <GraduationCap size={23} />
          </div>
          <div className="min-w-0">
            <p className="cmm-text-caption font-black uppercase tracking-[0.25em] text-emerald-100/90">
              {locale === "fr" ? "Le projet CleanMyMap" : "The CleanMyMap project"}
            </p>
            <h3 className="mt-2 text-[clamp(1.1rem,2.2vw,2.2rem)] font-black tracking-tight sm:whitespace-nowrap">
              {locale === "fr" ? "Deux volets complémentaires, une action concrète" : "Two complementary strands, practical action"}
            </h3>
          </div>
        </div>
        <CmmDisclosure
          summary={locale === "fr" ? "Plateforme, pédagogie et terrain" : "Platform, learning and field action"}
          defaultOpen={displayMode === "exhaustif"}
          tone="emerald"
          size="sm"
          className="mt-4 cmm-text-primary"
        >
        <div className="space-y-5 text-[14px] leading-relaxed cmm-text-primary sm:text-[15px]">
        <div className="space-y-2.5">
          <p>
            {locale === "fr"
              ? "CleanMyMap est un projet environnemental et pédagogique qui associe une plateforme numérique open source à des actions de sensibilisation et de terrain."
              : "CleanMyMap is an environmental and educational project combining an open-source digital platform with awareness and field activities."}
          </p>
          <p>
            {locale === "fr"
              ? "cleanmymap.fr facilite l’organisation, la participation et la valorisation des cleanwalks. Une vingtaine d’ateliers de sensibilisation sont en cours de conception pour les établissements scolaires."
              : "cleanmymap.fr helps organize, join and highlight cleanwalks. Around twenty awareness workshops for schools are in development."}
          </p>
          <p>
            {locale === "fr"
              ? "Les ressources numériques et les ateliers se complètent : sensibiliser, mobiliser, agir sur le terrain puis valoriser les résultats. Les ateliers sont prévus pour s’articuler avec une cleanwalk, avant ou après l’action."
              : "Digital resources and workshops complement each other: raise awareness, mobilize, take action in the field, then highlight results. Workshops are being designed to connect with a cleanwalk, before or after the field action."}
          </p>
          <CmmButton href="/learn/ecole" tone="secondary" variant="pill" className="w-fit min-h-11 px-4 font-bold">
            {locale === "fr" ? "Découvrir les ateliers scolaires" : "Discover the school workshops"}
            <ArrowRight size={16} aria-hidden="true" />
          </CmmButton>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {CREDIBILITY_PROOF_CARDS.map(({ icon: Icon, title, text, href, external }) => {
            const cardClassName = "min-h-[6.75rem] rounded-[1.15rem] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3.5 shadow-[0_16px_30px_-24px_rgba(4,76,54,0.18)] transition hover:bg-[var(--bg-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:p-4";
            const content = <><div className="flex items-center gap-2.5"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-muted)] cmm-text-primary"><Icon size={18} /></div><p className="cmm-text-caption font-black uppercase tracking-[0.18em] cmm-text-primary">{title}</p></div><p className="mt-2 whitespace-pre-line text-sm leading-snug cmm-text-primary">{text}</p></>;
            if (!href) return <div key={title} className={cardClassName}>{content}</div>;
            return external ? <a key={title} href={href} target="_blank" rel="noreferrer" className={cardClassName}>{content}</a> : <Link key={title} href={href} prefetch={false} className={cardClassName}>{content}</Link>;
          })}
        </div>

        <div className="border-t border-white/25 pt-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white">
              <Users size={23} />
            </div>
            <div>
              <p className="cmm-text-caption font-black uppercase tracking-[0.22em] cmm-text-secondary">
                {locale === "fr" ? "Une démarche complémentaire" : "A complementary approach"}
              </p>
              <h3 className="mt-2 text-xl font-black tracking-tight cmm-text-primary sm:text-2xl">
                {locale === "fr" ? "Du numérique au terrain" : "From digital resources to field action"}
              </h3>
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <p>
            {locale === "fr"
              ? "La plateforme soutient les bénévoles, associations, entreprises et étudiants qui organisent ou rejoignent des cleanwalks. Le volet pédagogique s’adresse aux établissements scolaires, aux enseignants et aux élèves."
              : "The platform supports volunteers, associations, companies and students who organize or join cleanwalks. The educational strand is for schools, teachers and pupils."}
          </p>
          <p>
            {locale === "fr"
              ? "Les ateliers aident les élèves à s’approprier les principes du développement durable; les cleanwalks les relient à l’action collective et à ses résultats."
              : "Workshops help pupils explore sustainable development; cleanwalks connect those ideas to collective action and its results."}
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4" role="list">
          {ECOSYSTEM_STEPS[locale].map((step) => (
            <div
              key={step.title}
              data-credibility-ecosystem-step
              className="rounded-[1rem] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-3"
              role="listitem"
            >
              <p className="text-sm font-black tracking-tight cmm-text-primary">
                {step.title}
              </p>
              <p className="mt-1 text-sm leading-snug cmm-text-secondary">
                {step.text}
              </p>
            </div>
          ))}
        </div>
        </div>
        </CmmDisclosure>
      </article>

      <div
        className="mt-5 grid gap-3 sm:grid-cols-2 lg:mt-5 lg:grid-cols-3"
      >
        <CmmButton
          href="/sections/messagerie"
          tone="important"
          variant="pill"
          className="h-12 w-full min-w-0 gap-2 px-5 text-[13px] font-black"
        >
          <MessageCircle size={16} />
          Discuter
          <ArrowRight size={15} />
        </CmmButton>
        <CmmButton
          href="/actions/map"
          tone="primary"
          variant="pill"
          className="h-12 w-full min-w-0 gap-2 px-5 text-[13px] font-black"
        >
          <MapPin size={16} />
          Voir la carte
          <ArrowRight size={15} />
        </CmmButton>
        <CmmButton
          href="/sections/annuaire"
          tone="secondary"
          variant="pill"
          className="h-12 w-full min-w-0 gap-2 px-5 text-[13px] font-black"
        >
          Voir les partenaires
          <ArrowRight size={15} />
        </CmmButton>
      </div>
    </div>
  );
}
