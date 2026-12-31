import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { FounderSignature } from "@/components/about/founder-signature";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmPageLayout, CmmSectionGroup } from "@/components/ui/cmm-section";
import { PageHeader } from "@/components/ui/page-header";
import { buildPageMetadata } from "@/lib/metadata";
import { getServerLocale } from "@/lib/server-preferences";

export async function generateMetadata(): Promise<Metadata> {
  const isEn = (await getServerLocale()) === "en";
  return buildPageMetadata("/a-propos", {
    title: isEn ? "About CleanMyMap" : "À propos de CleanMyMap",
    description: isEn
      ? "Learn about CleanMyMap’s mission, origins, founder and next steps."
      : "Découvrez la mission de CleanMyMap, son origine, son fondateur et les prochaines étapes du projet.",
  });
}

export default async function AboutPage() {
  const isEn = (await getServerLocale()) === "en";

  return (
    <CmmPageLayout>
      <Link
        href="/"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-300 dark:hover:text-white"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {isEn ? "Back to home" : "Retour à l’accueil"}
      </Link>

      <CmmSectionGroup>
        <PageHeader
          tone="slate"
          title={isEn ? "About CleanMyMap" : "À propos de CleanMyMap"}
          subtitle={
            isEn
              ? "A project for field action, shared knowledge and environmental awareness."
              : "Un projet pour agir sur le terrain, partager les connaissances et sensibiliser à l’environnement."
          }
        />

        <section aria-labelledby="about-mission-title" className="grid gap-4 md:grid-cols-2">
          <CmmCard className="space-y-3">
            <h2 id="about-mission-title" className="text-xl font-bold cmm-text-primary">
              {isEn ? "Mission and origins" : "Mission et origine"}
            </h2>
            <p className="cmm-text-body">
              {isEn
                ? "CleanMyMap combines an open-source platform to organize and highlight cleanwalks with school awareness workshops that are still being designed. The project began within Sorbonne University’s DU Engagement."
                : "CleanMyMap associe une plateforme open source pour organiser et valoriser les cleanwalks à des ateliers scolaires de sensibilisation encore en conception. Le projet est né au sein du DU Engagement de Sorbonne Université."}
            </p>
          </CmmCard>

          <CmmCard className="space-y-3">
            <h2 className="text-xl font-bold cmm-text-primary">
              {isEn ? "The founder" : "Le fondateur"}
            </h2>
            <p className="cmm-text-body">
              {isEn
                ? "CleanMyMap is created and maintained by its founder. The creator’s highest account role also carries the initials IMU, a small account marker used in the interface."
                : "CleanMyMap est créé et développé par son fondateur. Le rôle maximal du créateur porte aussi le sigle IMU, un petit repère de compte utilisé dans l’interface."}
            </p>
            <FounderSignature
              label={isEn ? "Founder’s editorial signature" : "Signature éditoriale du fondateur"}
              text="Maxence Deroome, alias IMU"
            />
          </CmmCard>
        </section>

        <section aria-labelledby="about-team-title">
          <CmmCard className="space-y-3">
            <h2 id="about-team-title" className="text-xl font-bold cmm-text-primary">
              {isEn ? "The team and the association" : "L’équipe et l’association"}
            </h2>
            <p className="cmm-text-body">
              {isEn
                ? "This part of the project is still taking shape. No team members or association are presented here before they are confirmed. The page will evolve when those plans become concrete."
                : "Cette partie du projet reste à construire. Aucun membre d’équipe ni aucune association ne sont présentés avant que leur situation soit confirmée. Cette page évoluera lorsque ces projets seront précisés."}
            </p>
          </CmmCard>
        </section>

        <nav aria-label={isEn ? "Learn more" : "En savoir plus"} className="flex flex-wrap gap-3">
          <CmmButton href="/methodologie" tone="secondary">
            {isEn ? "Methodology" : "Méthodologie"}
          </CmmButton>
          <CmmButton href="/contact" tone="secondary">
            Contact
          </CmmButton>
          <CmmButton href="/mentions-legales" tone="secondary">
            {isEn ? "Legal notice" : "Mentions légales"}
          </CmmButton>
        </nav>
      </CmmSectionGroup>
    </CmmPageLayout>
  );
}
