import type { Metadata } from "next";
import { ActionDeclarationForm } from "@/components/actions/action-declaration/form";
import { CmmPageLayout, CmmSectionGroup } from "@/components/ui/cmm-section";

export const metadata: Metadata = {
  title: "Aperçu du formulaire bénévole",
  description:
    "Version publique de prévisualisation du formulaire bénévole, sans protection Clerk.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function PreviewActionsNewPage() {
  return (
    <CmmPageLayout>
      <CmmSectionGroup>
      <section>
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
      />
      </CmmSectionGroup>
    </CmmPageLayout>
  );
}
