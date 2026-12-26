import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import { SectionRenderer } from "@/components/sections/rubriques/section-renderer";
import { ClerkRequiredGate } from "@/components/ui/clerk-required-gate";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { GovernancePage } from "@/components/sections/rubriques/governance-page";
import { env } from "@/lib/env";
import {
  getSectionRubriqueById,
  getSectionRouteParams,
} from "@/lib/sections-registry";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import {
  LEGACY_JOIN_FORM_ROUTE,
} from "@/lib/sections/join-action-routes";
import {
  buildSeoRedirectTarget,
  PUBLIC_INDEXABLE_SECTION_IDS,
  PUBLIC_NOINDEX_SECTION_IDS,
} from "@/lib/seo/indexability";
import { buildPageMetadata } from "@/lib/metadata";
import { loadPublicSectionInitialData } from "@/lib/sections/public-section-snapshots";

type SectionPageProps = {
  params: Promise<{ sectionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export function generateStaticParams() {
  return getSectionRouteParams();
}

async function redirectLegacySection(sectionId: string, searchParams: SectionPageProps["searchParams"]): Promise<void> {
  if (sectionId === LEGACY_JOIN_FORM_ROUTE.split("/").at(-1)) {
    permanentRedirect(buildSeoRedirectTarget("/sections/rejoindre-un-formulaire", await searchParams));
  }
  if (sectionId === "actors") {
    permanentRedirect(buildSeoRedirectTarget("/sections/actors", await searchParams));
  }
  if (sectionId === "dm") {
    permanentRedirect(buildSeoRedirectTarget("/sections/dm", await searchParams));
  }
  if (sectionId === "guide" || sectionId === "weather") {
    const target = sectionId === "guide" ? "/sections/guide" : "/sections/weather";
    permanentRedirect(buildSeoRedirectTarget(target, await searchParams));
  }
}

export async function generateMetadata({
  params,
}: SectionPageProps): Promise<Metadata> {
  const { sectionId } = await params;
  const normalizedSectionId = sectionId.toLowerCase();
  if (
    normalizedSectionId === "actors" ||
    normalizedSectionId === "dm" ||
    normalizedSectionId === "guide" ||
    normalizedSectionId === "route" ||
    normalizedSectionId === "weather" ||
    normalizedSectionId === LEGACY_JOIN_FORM_ROUTE.split("/").at(-1)
  ) {
    return {
      robots: { index: false, follow: false },
    };
  }
  const section = getSectionRubriqueById(normalizedSectionId);

  if (!section) {
    return {
      title: "Section introuvable",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const localizedLabel = section.label.fr;
  const localizedDescription = section.description.fr;
  const isIndexable = PUBLIC_INDEXABLE_SECTION_IDS.has(section.id);
  const isPublicNoindex = PUBLIC_NOINDEX_SECTION_IDS.has(section.id);
  const robots = isIndexable
    ? { index: true, follow: true }
    : isPublicNoindex
      ? { index: false, follow: true, nocache: true }
      : { index: false, follow: false, nocache: true };

  const pageMetadata = {
    title: localizedLabel,
    description: localizedDescription,
    robots,
  } satisfies Metadata;

  return isIndexable
    ? buildPageMetadata(`/sections/${section.id}`, pageMetadata)
    : pageMetadata;
}

export default async function SectionPage({ params, searchParams }: SectionPageProps) {
  const { sectionId } = await params;
  const normalizedSectionId = sectionId.toLowerCase();
  await redirectLegacySection(normalizedSectionId, searchParams);

  const section = getSectionRubriqueById(sectionId);

  if (!section) {
    notFound();
  }

  if (section.id === "elus") return <GovernancePage searchParams={await searchParams} />;

  const accessMode = section.anonymousPresentation;
  const fundingOnParticipeUrl =
    section.id === "funding" || section.id === "open-data"
      ? env.FUNDING_ONPARTICIPE_URL
      : undefined;
  const publicInitialData = await loadPublicSectionInitialData(section.id);

  if (accessMode === "visible") {
    const initialSearchParams =
      section.id === "feedback" || section.id === "annuaire" ? await searchParams : undefined;
    return (
      <Suspense fallback={null}>
        <SectionRenderer
          section={section}
          fundingOnParticipeUrl={fundingOnParticipeUrl}
          publicInitialData={publicInitialData}
          initialSearchParams={initialSearchParams}
        />
      </Suspense>
    );
  }

  const sectionSearchParams = await searchParams;
  const returnQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(sectionSearchParams)) {
    if (Array.isArray(value)) {
      for (const item of value) returnQuery.append(key, item);
    } else if (value !== undefined) {
      returnQuery.set(key, value);
    }
  }
  const sectionReturnRoute = `/sections/${section.id}${returnQuery.size ? `?${returnQuery}` : ""}`;
  const signInHref = buildSignInRedirectHref(sectionReturnRoute);
  const { userId } = await getSafeAuthSession();

  if (!userId && accessMode === "blur") {
    return (
      <ClerkRequiredGate
        isAuthenticated={false}
        mode="blur"
        signInHref={signInHref}
        lockedPreview={
          <SectionRenderer
            section={section}
            fundingOnParticipeUrl={fundingOnParticipeUrl}
            publicInitialData={publicInitialData}
          />
        }
      >
        <SectionRenderer
          section={section}
          fundingOnParticipeUrl={fundingOnParticipeUrl}
          publicInitialData={publicInitialData}
        />
      </ClerkRequiredGate>
    );
  }

  if (!userId && accessMode === "disabled") {
    return (
      <ClerkRequiredGate
        isAuthenticated={false}
        mode="disabled"
        signInHref={signInHref}
      >
        <SectionRenderer
          section={section}
          fundingOnParticipeUrl={fundingOnParticipeUrl}
          publicInitialData={publicInitialData}
        />
      </ClerkRequiredGate>
    );
  }

  return (
    <SectionRenderer
      section={section}
      fundingOnParticipeUrl={fundingOnParticipeUrl}
      publicInitialData={publicInitialData}
    />
  );
}
