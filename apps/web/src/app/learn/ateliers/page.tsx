import type { Metadata } from "next";
import { WorkshopCatalogPage } from "@/components/learn/workshop-catalog-page";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = buildPageMetadata("/learn/ateliers", {
  title: "Mode Ateliers CleanMyMap",
  description: "Découvrez les concepts d’ateliers de sensibilisation en préparation et accédez au Mode École existant.",
  robots: { index: true, follow: true },
});

export default function LearnWorkshopsPage() {
  return <WorkshopCatalogPage />;
}
