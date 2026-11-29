import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Mail, MessageSquare, Shield } from "lucide-react";
import { RgpdRequestForm } from "@/components/sections/rubriques/rgpd-request-form";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmPageLayout, CmmSectionGroup } from "@/components/ui/cmm-section";
import { PageHeader } from "@/components/ui/page-header";
import { resolvePublicContactEmail } from "@/lib/email-config";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = buildPageMetadata("/contact", {
  title: "Contact",
  description:
    "Contactez CleanMyMap pour les demandes générales, juridiques ou RGPD. Adresse officielle et formulaire public de contact.",
});

export default function ContactPage() {
  const contactEmail = resolvePublicContactEmail() ?? "contact@cleanmymap.fr";

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -left-16 top-10 h-72 w-72 rounded-full bg-slate-300/15 blur-3xl" />
        <div className="absolute right-0 top-24 h-80 w-80 rounded-full bg-sky-300/12 blur-3xl" />
      </div>
      <CmmPageLayout>
      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 transition-colors hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour à l&apos;accueil
        </Link>
      </div>

      <div className="rounded-[2.5rem] border border-slate-200/70 bg-white/82 p-6 shadow-[0_24px_80px_-55px_rgba(15,23,42,0.35)] backdrop-blur-2xl sm:p-10">
      <CmmSectionGroup>
        <PageHeader
          tone="slate"
          title="Contactez CleanMyMap"
          subtitle="Pour les demandes générales, juridiques ou RGPD, utilisez l'adresse officielle ou le formulaire ci-dessous."
        />

        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-3xl border border-slate-200/70 bg-white/82 p-5 shadow-[0_14px_40px_-40px_rgba(15,23,42,0.28)]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-700">
                  Adresse officielle
                </p>
                <h2 className="text-xl font-bold text-slate-950">
                  {contactEmail}
                </h2>
              </div>
            </div>
            <p className="cmm-text-body mt-4">
              Cette adresse sert pour les réponses et le support. Les retours
              produit plus détaillés restent accessibles dans la rubrique
              feedback après connexion.
            </p>
            <div className="mt-4">
              <CmmButton
                href={`mailto:${contactEmail}`}
                tone="primary"
                variant="pill"
                className="px-4 py-2"
              >
                <Mail className="h-4 w-4" />
                Écrire un mail
              </CmmButton>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/70 bg-white/82 p-5 shadow-[0_14px_40px_-40px_rgba(15,23,42,0.28)]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                <MessageSquare className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.18em] text-sky-700">
                  Formulaire public
                </p>
                <h2 className="text-xl font-bold text-slate-950">
                  Demandes RGPD et support
                </h2>
              </div>
            </div>
            <p className="cmm-text-body mt-4">
              Remplissez le formulaire pour envoyer la demande depuis le site
              ou ouvrir votre boîte mail afin de modifier le texte avant envoi.
            </p>
            <p className="cmm-text-caption mt-3 text-slate-600">
              Cette entrée publique permet aussi de demander la suppression de
              votre compte après désinstallation de l’application mobile ; une
              demande enregistrée n’est pas une suppression immédiate.
            </p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700">
              <Shield className="h-4 w-4 text-sky-600" />
              Deux modes disponibles
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-3xl border border-slate-200/70 bg-white/82 p-5 shadow-[0_14px_40px_-40px_rgba(15,23,42,0.28)]">
          <h2 className="text-2xl font-bold text-slate-950">
            Formulaire de contact
          </h2>
          <p className="cmm-text-body">
            Utilisez ce formulaire pour une demande RGPD, un support ou une
            question générale. Vous choisissez si le message part depuis le
            site ou s&apos;ouvre dans votre client mail pour être ajusté.
          </p>
          <RgpdRequestForm />
        </section>
      </CmmSectionGroup>
      </div>
      </CmmPageLayout>
    </div>
  );
}
