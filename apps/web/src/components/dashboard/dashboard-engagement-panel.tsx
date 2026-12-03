import Link from "next/link";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { DashboardReferralCard } from "./dashboard-referral-card";
import { DashboardUserLevelRanking } from "./dashboard-user-level-ranking";
import { loadDashboardEngagementData } from "@/lib/dashboard/page-data";
import { buildProfileRoute } from "@/lib/accueil-pilotage-routes";
import type { AppProfile } from "@/lib/profiles";
import type { Locale } from "@/lib/ui/preferences";

export async function DashboardEngagementPanel({ userId, profile, locale }: { userId: string; profile: AppProfile; locale: Locale }) {
  const { userLevelRanking, referralSummary, ownedMissions } = await loadDashboardEngagementData(userId);
  return (
    <section className="space-y-4" aria-labelledby="dashboard-engagement-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="dashboard-engagement-title" className="text-xl font-bold cmm-text-primary">{locale === "fr" ? "Mon engagement" : "My engagement"}</h2>
        <div className="flex flex-wrap gap-2">
          <CmmButton href="/profil/engagement" tone="primary">{locale === "fr" ? "Mon dossier" : "My record"}</CmmButton>
          <CmmButton href="/profil/impact" tone="secondary">{locale === "fr" ? "Mon impact" : "My impact"}</CmmButton>
          <CmmButton href="/actions/history" tone="secondary">{locale === "fr" ? "Historique terrain" : "Field history"}</CmmButton>
          <CmmButton href="/spogomi/mes-evenements" tone="secondary">{locale === "fr" ? "Mes événements SPOGOMI" : "My SPOGOMI events"}</CmmButton>
          <CmmButton href={`${buildProfileRoute(profile)}?tab=badges`} tone="secondary">{locale === "fr" ? "Progression et badges" : "Progress and badges"}</CmmButton>
        </div>
      </div>
      {ownedMissions.status === "unavailable" ? <p role="status" className="text-sm cmm-text-secondary">{locale === "fr" ? "Vos missions ne peuvent pas être chargées pour le moment." : "Your missions cannot be loaded right now."}</p> : ownedMissions.items.length > 0 ? (
        <section aria-labelledby="dashboard-owned-missions-title" className="space-y-2">
          <h3 id="dashboard-owned-missions-title" className="font-bold cmm-text-primary">{locale === "fr" ? "Mes missions autorisées" : "My authorized missions"}</h3>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ownedMissions.items.map((mission) => <li key={mission.id}><Link href={`/missions/${encodeURIComponent(mission.id)}`} className="block rounded-xl border border-slate-200 bg-white/70 p-3 font-semibold cmm-text-primary hover:underline dark:border-slate-700 dark:bg-slate-900/60">{mission.label || (locale === "fr" ? "Mission terrain" : "Field mission")}</Link></li>)}
          </ul>
        </section>
      ) : null}
      <div className="grid items-start gap-4 xl:grid-cols-[0.85fr_1.15fr]">
        <DashboardReferralCard locale={locale} summary={referralSummary} profile={profile} />
        {userLevelRanking ? <DashboardUserLevelRanking locale={locale} userId={userId} userLevelRanking={userLevelRanking} /> : (
          <CmmCard><p role="status" className="cmm-text-secondary">{locale === "fr" ? "Classement momentanément indisponible." : "Ranking temporarily unavailable."}</p></CmmCard>
        )}
      </div>
    </section>
  );
}
