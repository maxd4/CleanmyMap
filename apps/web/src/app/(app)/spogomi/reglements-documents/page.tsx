import type { Metadata } from "next";
import Link from "next/link";
import { CmmPageLayout } from "@/components/ui/cmm-section";
import { PageHeader } from "@/components/ui/page-header";
import { SpogomiRegulationsLibrary } from "@/components/spogomi/spogomi-index-sections";
import { getTranslation } from "@/lib/i18n/server-translation";
import { getServerLocale } from "@/lib/server-preferences";
import { buildPageMetadata } from "@/lib/metadata";
import { resolvePageFamily } from "@/lib/ui/page-families";
import { getSafeAuthSession } from "@/lib/auth/safe-session";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const { t } = getTranslation("spogomi", locale);
  return buildPageMetadata("/spogomi/reglements-documents", {
    title: t("understanding.library.pageTitle"),
    description: t("understanding.library.pageDescription"),
    robots: { index: true, follow: true },
  });
}

export default async function SpogomiRegulationsDocumentsPage() {
  const locale = await getServerLocale();
  const { t } = getTranslation("spogomi", locale);
  const { userId } = await getSafeAuthSession();
  return (
    <div className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-emerald-50">
      <CmmPageLayout>
        <Link href="/spogomi" className="inline-flex min-h-11 items-center font-bold text-emerald-900 underline decoration-2 underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">{t("understanding.library.backToSpogomi")}</Link>
        <PageHeader
          family={resolvePageFamily("/spogomi/reglements-documents")}
          tone="emerald"
          title={t("understanding.library.pageTitle")}
          subtitle={t("understanding.library.pageDescription")}
        />
        <SpogomiRegulationsLibrary locale={locale} t={t} isSignedIn={Boolean(userId)} />
      </CmmPageLayout>
    </div>
  );
}
