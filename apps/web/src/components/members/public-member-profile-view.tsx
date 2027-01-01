import Image from "next/image";
import Link from "next/link";
import type { Locale } from "@/lib/ui/preferences";
import type { loadPublicMemberProfile } from "@/lib/profile-publication";

type Profile = NonNullable<Awaited<ReturnType<typeof loadPublicMemberProfile>>>;

export function PublicMemberProfileView({ profile, locale, isOwner }: {
  profile: Profile;
  locale: Locale;
  isOwner: boolean;
}) {
  const fr = locale === "fr";
  return <main className="mx-auto min-h-screen max-w-3xl px-5 py-12">
    <header className="flex items-center gap-4">
      {profile.avatarUrl ? <Image src={profile.avatarUrl} alt="" width={64} height={64} unoptimized className="h-16 w-16 rounded-full object-cover" /> : <span aria-hidden="true" className="grid h-16 w-16 place-items-center rounded-full bg-sky-100 text-xl">{profile.displayName.slice(0, 1)}</span>}
      <div><h1 className="text-2xl font-bold">{profile.displayName}</h1><p className="text-slate-600">@{profile.handle}</p>
        {profile.previousHandle ? <p className="text-sm text-slate-500">{fr ? "Ancien pseudonyme" : "Previous handle"} : @{profile.previousHandle}</p> : null}
      </div>
      {isOwner ? <Link className="ml-auto rounded-lg border px-3 py-2 text-sm font-semibold" href="/reglages">{fr ? "Modifier mon profil" : "Edit my profile"}</Link> : null}
    </header>
    {profile.bio ? <p className="mt-6 whitespace-pre-wrap">{profile.bio}</p> : null}
    {profile.gamification ? <section className="mt-6 rounded-xl border p-4"><h2 className="font-semibold">{fr ? "Progression" : "Progress"}</h2>
      {profile.gamification.level !== null && profile.gamification.xpValidated !== null
        ? <p>{fr ? "Niveau" : "Level"} {profile.gamification.level} · {profile.gamification.xpValidated} XP {fr ? "validés" : "validated"}</p>
        : null}
      {profile.gamification.badges.length > 0 ? <div className="mt-3"><h3 className="text-sm font-semibold">{fr ? "Badges actuels publics" : "Public current badges"}</h3><ul className="mt-1 list-disc pl-5">{profile.gamification.badges.map((badge) => <li key={badge.id}>{badge.title}</li>)}</ul></div> : null}
    </section> : null}
    {profile.activity ? <section className="mt-4 rounded-xl border p-4"><h2 className="font-semibold">{fr ? "Activité" : "Activity"}</h2>
      <p>{profile.activity.confirmedActions} {fr ? "actions confirmées" : "confirmed actions"}</p>
      {profile.activity.actions.length > 0 ? <><h3 className="mt-3 text-sm font-semibold">{fr ? "Participations publiques vérifiées" : "Verified public participation"}</h3><ul className="mt-1 list-disc pl-5">{profile.activity.actions.map((action, index) => <li key={`${action.date}-${action.type}-${index}`}>{action.date} · {action.type}</li>)}</ul></> : null}
      {profile.activity.contributions.length > 0 ? <div className="mt-3"><h3 className="text-sm font-semibold">{fr ? "Contributions vérifiées" : "Verified contributions"}</h3><ul className="mt-1 list-disc pl-5">{profile.activity.contributions.map((family) => <li key={family}>{contributionLabel(family, fr)} — {contributionMethod(family, fr)}</li>)}</ul></div> : null}
      {profile.activity.page > 0 ? <Link className="mr-4 mt-3 inline-block underline" href={activityPageHref(profile.handle, profile.activity.page - 1)}>{fr ? "Page précédente" : "Previous page"}</Link> : null}
      {profile.activity.hasMore && profile.activity.page < 100 ? <Link className="mt-3 inline-block underline" href={activityPageHref(profile.handle, profile.activity.page + 1)}>{fr ? "Page suivante" : "Next page"}</Link> : null}
    </section> : null}
    {profile.territory ? <p className="mt-4 text-sm text-slate-600">{fr ? "Territoire" : "Territory"}: {profile.territory}</p> : null}
  </main>;
}

function activityPageHref(handle: string, page: number): string {
  const path = `/membres/${encodeURIComponent(handle)}`;
  return page > 0 ? `${path}?actions_page=${page}` : path;
}

function contributionLabel(family: Exclude<Profile["activity"], null>["contributions"][number], fr: boolean): string {
  const labels = {
    participation: "Participation",
    organisation: fr ? "Organisation d’action" : "Action organization",
    clean_zones: fr ? "Zone nettoyée" : "Clean zone",
    learning: fr ? "Apprentissage" : "Learning",
    cartography: fr ? "Cartographie" : "Cartography",
  };
  return labels[family];
}

function contributionMethod(family: Exclude<Profile["activity"], null>["contributions"][number], fr: boolean): string {
  const methods = {
    participation: fr ? "participation confirmée à une action publique terminée" : "confirmed participation in a completed public action",
    organisation: fr ? "action validée par la revue canonique" : "action validated by the canonical review",
    clean_zones: fr ? "source canonique de zone nettoyée" : "canonical clean zone source",
    learning: fr ? "progression de quiz canonique validée" : "validated canonical quiz progress",
    cartography: fr ? "contribution acceptée par la revue cartographique canonique" : "contribution accepted by the canonical cartography review",
  };
  return methods[family];
}
