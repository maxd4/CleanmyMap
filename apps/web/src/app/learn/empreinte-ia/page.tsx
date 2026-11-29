import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = buildPageMetadata("/learn/empreinte-ia", {
  title: "Mon empreinte IA",
  description: "Estimez les impacts environnementaux de vos usages IA, sans compte, et enregistrez vos déclarations de façon privée si vous le souhaitez.",
  robots: { index: true, follow: true },
});

export default function PersonalAiDeclarationPage() {
  permanentRedirect("/reports?tab=empreinte-ia");
}
