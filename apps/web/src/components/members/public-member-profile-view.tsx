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
    {profile.gamification ? <section className="mt-6 rounded-xl border p-4"><h2 className="font-semibold">{fr ? "Progression" : "Progress"}</h2><p>{fr ? "Niveau" : "Level"} {profile.gamification.level} · {profile.gamification.xpValidated} XP {fr ? "validés" : "validated"}</p></section> : null}
    {profile.activity ? <section className="mt-4 rounded-xl border p-4"><h2 className="font-semibold">{fr ? "Activité" : "Activity"}</h2><p>{profile.activity.confirmedActions} {fr ? "actions confirmées" : "confirmed actions"}</p></section> : null}
    {profile.territory ? <p className="mt-4 text-sm text-slate-600">{fr ? "Territoire" : "Territory"}: {profile.territory}</p> : null}
  </main>;
}
