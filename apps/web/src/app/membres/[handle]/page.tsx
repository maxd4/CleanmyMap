import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { PublicMemberProfileView } from "@/components/members/public-member-profile-view";
import { loadPublicMemberProfile } from "@/lib/profile-publication";
import { getServerLocale } from "@/lib/server-preferences";

// Clerk-backed ownership controls make this profile view viewer-specific, so dynamic rendering avoids shared cache reuse.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const [profile, locale] = await Promise.all([loadPublicMemberProfile(handle), getServerLocale()]);
  if (!profile) return { robots: { index: false, follow: false } };
  return {
    title: `${profile.displayName} (@${profile.handle}) | CleanMyMap`,
    description: profile.bio ?? (locale === "fr" ? `Profil public de ${profile.displayName} sur CleanMyMap.` : `Public profile for ${profile.displayName} on CleanMyMap.`),
    robots: { index: true, follow: false },
  };
}

export default async function PublicMemberPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const [profile, locale, session] = await Promise.all([loadPublicMemberProfile(handle), getServerLocale(), auth()]);
  if (!profile) notFound();
  return <PublicMemberProfileView profile={profile} locale={locale} isOwner={session.userId === profile.profileId} />;
}
