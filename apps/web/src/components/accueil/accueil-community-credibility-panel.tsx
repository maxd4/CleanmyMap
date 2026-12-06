"use client";

import Link from "next/link";
import {
  ArrowRight,
  GraduationCap,
  Leaf,
  MapPin,
  MessageCircle,
} from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { CREDIBILITY_PROOF_CARDS } from "./accueil-credibility-proof-cards";
import {
  CommunityCredibilityLandscape,
  COMMUNITY_CREDIBILITY_TITLE_STYLE,
} from "./accueil-community-credibility-visuals";

export function HomeCommunityCredibilityPanel() {
  const { displayMode, locale } = useSitePreferences();

  return (
    <div className="relative isolate flex min-w-0 flex-col rounded-[2.25rem] border border-white/85 bg-white/58 p-5 shadow-[0_28px_70px_-50px_rgba(7,95,71,0.42)] backdrop-blur-xl sm:p-7 xl:p-8">
      <CommunityCredibilityLandscape variant="credibility" />
      <div className="relative flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white/75 text-emerald-700 shadow-[0_16px_30px_-22px_rgba(6,95,70,0.55)]">
          <Leaf size={26} />
        </div>
        <div className="min-w-0">
          <p className="cmm-text-caption font-black uppercase tracking-[0.28em] text-emerald-600">
            Crédibilité
          </p>
          <h2
            className="relative mt-2 text-[#063840]"
            style={COMMUNITY_CREDIBILITY_TITLE_STYLE}
          >
            Origine, terrain et crédibilité
          </h2>
        </div>
      </div>

      <article
        data-credibility-combined-card
        className="relative mt-5 flex min-w-0 flex-col rounded-[1.65rem] border border-white/25 bg-[linear-gradient(135deg,#20b384_0%,#179f98_46%,#7569ec_100%)] p-4 text-white shadow-[0_24px_48px_-32px_rgba(4,76,54,0.48)] sm:p-5 lg:p-6"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-emerald-100">
            <GraduationCap size={23} />
          </div>
          <div className="min-w-0">
            <p className="cmm-text-caption font-black uppercase tracking-[0.25em] text-emerald-100/90">
              {locale === "fr" ? "L’histoire du projet" : "The project’s origins"}
            </p>
            <h3 className="mt-2 min-w-0 text-balance text-[clamp(1.1rem,2.2vw,2.2rem)] font-black leading-tight tracking-tight">
              {locale === "fr"
                ? "Une démarche d’engagement concrète"
                : "A practical approach to civic engagement"}
            </h3>
          </div>
        </div>

        <CmmDisclosure
          summary={
            locale === "fr"
              ? "Origine, méthode et transparence"
              : "Origins, method and transparency"
          }
          defaultOpen={displayMode === "exhaustif"}
          tone="emerald"
          size="sm"
          className="mt-4 cmm-text-primary"
        >
          <div className="space-y-4 text-[14px] leading-relaxed cmm-text-primary sm:text-[15px]">
            <p>
              {locale === "fr"
                ? "Né au sein du DU Engagement de Sorbonne Université, CleanMyMap documente des actions de terrain à partir d’une méthodologie publiée et d’un code open source."
                : "Created within Sorbonne Université’s DU Engagement, CleanMyMap documents field actions through published methods and open-source code."}
            </p>

            <CmmButton
              href="/learn/ecole"
              tone="secondary"
              variant="pill"
              className="min-h-11 w-fit px-4 font-bold"
            >
              {locale === "fr"
                ? "Découvrir les ateliers scolaires"
                : "Discover the school workshops"}
              <ArrowRight size={16} aria-hidden="true" />
            </CmmButton>

            <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {CREDIBILITY_PROOF_CARDS.map(
                ({ icon: Icon, title, text, href, external }) => {
                  const cardClassName =
                    "min-w-0 rounded-[1.15rem] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3.5 shadow-[0_16px_30px_-24px_rgba(4,76,54,0.18)] transition hover:bg-[var(--bg-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:p-4";
                  const content = (
                    <>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-muted)] cmm-text-primary">
                          <Icon size={18} />
                        </div>
                        <p className="min-w-0 text-[10px] font-black uppercase leading-tight tracking-[0.04em] cmm-text-primary">
                          {title}
                        </p>
                      </div>
                      <p className="mt-2 whitespace-pre-line break-words text-sm leading-snug cmm-text-primary">
                        {text}
                      </p>
                    </>
                  );

                  if (!href) {
                    return (
                      <div key={title} className={cardClassName}>
                        {content}
                      </div>
                    );
                  }

                  return external ? (
                    <a
                      key={title}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className={cardClassName}
                    >
                      {content}
                    </a>
                  ) : (
                    <Link
                      key={title}
                      href={href}
                      prefetch={false}
                      className={cardClassName}
                    >
                      {content}
                    </Link>
                  );
                },
              )}
            </div>
          </div>
        </CmmDisclosure>
      </article>

      <div className="mt-auto grid gap-3 pt-5 sm:grid-cols-2 xl:grid-cols-3">
        <CmmButton
          href="/sections/messagerie"
          tone="important"
          variant="pill"
          className="h-12 w-full min-w-0 gap-2 px-5 text-[13px] font-black"
        >
          <MessageCircle className="shrink-0" size={16} />
          <span className="min-w-0 text-balance">Discuter</span>
          <ArrowRight size={15} />
        </CmmButton>
        <CmmButton
          href="/actions/map"
          tone="primary"
          variant="pill"
          className="h-12 w-full min-w-0 gap-2 px-5 text-[13px] font-black"
        >
          <MapPin className="shrink-0" size={16} />
          <span className="min-w-0 text-balance">Voir la carte</span>
          <ArrowRight size={15} />
        </CmmButton>
        <CmmButton
          href="/sections/annuaire"
          tone="secondary"
          variant="pill"
          className="h-12 w-full min-w-0 gap-2 px-5 text-[13px] font-black sm:col-span-2 xl:col-span-1"
        >
          <span className="min-w-0 text-balance">Voir les partenaires</span>
          <ArrowRight size={15} />
        </CmmButton>
      </div>
    </div>
  );
}
