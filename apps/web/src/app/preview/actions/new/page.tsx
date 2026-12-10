import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ActionDeclarationForm } from "@/components/actions/action-declaration/form";
import { CmmPageLayout, CmmSectionGroup } from "@/components/ui/cmm-section";
import { isQaPreviewAllowed } from "@/lib/security/qa-preview-policy";

export const metadata: Metadata = {
  title: "Aperçu du formulaire bénévole",
  description:
    "Aperçu QA local du formulaire bénévole, sans données réelles ni persistance.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function PreviewActionsNewPage() {
  const requestHeaders = await headers();
  if (!isQaPreviewAllowed(process.env, requestHeaders)) notFound();
  return (
    <CmmPageLayout>
      <CmmSectionGroup>
      <section>
        <h1 className="text-3xl font-black tracking-tight text-emerald-950 dark:text-emerald-50">
          Prévisualisation QA du formulaire canonique
        </h1>
        <div className="rounded-[2rem] border border-emerald-300/20 bg-emerald-50 px-5 py-4 text-emerald-950 shadow-sm dark:bg-emerald-950/80 dark:text-emerald-50">
          <p className="cmm-text-caption font-black uppercase tracking-[0.18em] text-emerald-800 dark:text-emerald-200">
            Outil QA
          </p>
          <p className="mt-1 text-sm leading-6 text-emerald-950 dark:text-emerald-100">
            Revue publique du formulaire canonique, sans second parcours métier ni persistance d&apos;action.
          </p>
        </div>
      </section>

      <ActionDeclarationForm
        actorNameOptions={["Aperçu local"]}
        defaultActorName="Aperçu local"
        userMetadata={{
          userId: "preview-local",
          displayName: "Aperçu local",
          username: "preview-local",
          email: undefined,
        }}
        initialRecordType="action"
        isAuthenticated={false}
        qaPreview
      />
      </CmmSectionGroup>
    </CmmPageLayout>
  );
}
