import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { PublicMemberProfileView } from "@/components/members/public-member-profile-view";
import { loadPublicMemberProfile } from "@/lib/profile-publication";
import { getServerLocale } from "@/lib/server-preferences";

// Le rendu dynamique est justifié car l'identité Clerk et les préférences de publication courantes personnalisent les contrôles du propriétaire et les sections visibles.
export const dynamic = "force-dynamic";
export const revalidate = 0;

async function loadProfileOrUnavailable(handle: string, actionsPage = 0) {
  try {
    return { profile: await loadPublicMemberProfile(handle, actionsPage), unavailable: false };
  } catch {
    return { profile: null, unavailable: true };
  }
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const [result, locale] = await Promise.all([loadProfileOrUnavailable(handle), getServerLocale()]);
  const profile = result.profile;
  if (!profile) return { robots: { index: false, follow: false } };
  return {
    title: `${profile.displayName} (@${profile.handle}) | CleanMyMap`,
    description: profile.bio ?? (locale === "fr" ? `Profil public de ${profile.displayName} sur CleanMyMap.` : `Public profile for ${profile.displayName} on CleanMyMap.`),
    robots: { index: true, follow: false },
  };
}

export default async function PublicMemberPage({ params, searchParams }: {
  params: Promise<{ handle: string }>;
  searchParams?: Promise<{ actions_page?: string | string[] }>;
}) {
  const [{ handle }, query] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<{ actions_page?: string | string[] }>({}),
  ]);
  const pageValue = Array.isArray(query.actions_page) ? query.actions_page[0] : query.actions_page;
  const parsedPage = pageValue && /^\d{1,3}$/.test(pageValue) ? Number(pageValue) : 0;
  const actionsPage = Math.min(parsedPage, 100);
  const [result, locale, session] = await Promise.all([loadProfileOrUnavailable(handle, actionsPage), getServerLocale(), auth()]);
  if (result.unavailable) return <main className="mx-auto max-w-3xl px-5 py-12" role="status">{locale === "fr" ? "Ce profil est temporairement indisponible." : "This profile is temporarily unavailable."}</main>;
  const profile = result.profile;
  if (!profile) notFound();
  return <PublicMemberProfileView profile={profile} locale={locale} isOwner={session.userId === profile.profileId} />;
}
