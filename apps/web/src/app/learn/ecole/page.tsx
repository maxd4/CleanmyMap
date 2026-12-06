import type { Metadata } from "next";
import { QuizSchoolKitPage } from "@/components/learn/quiz/quiz-school-kit-page";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = buildPageMetadata("/learn/ecole", {
  title: "École et ateliers pédagogiques CleanMyMap",
  description:
    "Découvrez le projet pédagogique CleanMyMap : une vingtaine d’ateliers de sensibilisation en conception, en complément des ressources numériques et des cleanwalks scolaires.",
});

export default function LearnSchoolKitPage() {
  return <QuizSchoolKitPage />;
}
