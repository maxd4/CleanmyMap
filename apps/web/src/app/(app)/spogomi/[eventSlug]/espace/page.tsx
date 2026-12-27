import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SpogomiEventCockpit } from "@/components/spogomi/spogomi-event-cockpit";
import { getCurrentUserActiveRole, requireAuthenticatedAccess } from "@/lib/authz";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { hasSpogomiCapability, resolveSpogomiEventAccessBySlug } from "@/lib/spogomi/authorization";
import { loadSpogomiFieldOperationsAccess } from "@/lib/spogomi/field-operations-service";
import { loadSpogomiEventQuizInspection } from "@/lib/spogomi/quiz-inspection-service";

type Props = { params: Promise<{ eventSlug: string }> };

async function loadFieldOperationsAccess(eventSlug: string, userId: string) {
  const supabase = getSupabaseServerClient(true);
  const eventResult = await supabase.from("spogomi_events").select("id").eq("event_slug", eventSlug).maybeSingle();
  if (eventResult.error || !eventResult.data) return null;
  return loadSpogomiFieldOperationsAccess({
    supabase,
    eventId: String(eventResult.data.id),
    userId,
  });
}

async function resolveFieldOperationsAccess(
  eventAccess: Awaited<ReturnType<typeof resolveSpogomiEventAccessBySlug>>,
  eventSlug: string,
  userId: string,
) {
  if (eventAccess?.event) {
    return loadSpogomiFieldOperationsAccess({
      supabase: getSupabaseServerClient(true),
      eventId: String(eventAccess.event.id),
      userId,
    });
  }
  return loadFieldOperationsAccess(eventSlug, userId);
}

function canOpenEventSpace(
  eventAccess: Awaited<ReturnType<typeof resolveSpogomiEventAccessBySlug>>,
  hasFieldOperationsAccess: boolean,
) {
  const canObserve = eventAccess && hasSpogomiCapability(eventAccess, "observe");
  const canManage = eventAccess && hasSpogomiCapability(eventAccess, "manage");
  const canCheckIn = eventAccess && hasSpogomiCapability(eventAccess, "checkin");
  return Boolean(canObserve || canManage || canCheckIn || hasFieldOperationsAccess);
}

export const metadata: Metadata = {
  title: "Espace événementiel SPOGOMI",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function SpogomiEventSpacePage({ params }: Props) {
  const { eventSlug } = await params;
  const access = await requireAuthenticatedAccess();
  if (!access.ok) redirect(buildSignInRedirectHref(`/spogomi/${eventSlug}/espace`));
  const eventAccess = await resolveSpogomiEventAccessBySlug({
    supabase: getSupabaseServerClient(true),
    eventSlug,
    userId: access.userId,
  });
  const fieldOperationsAccess = await resolveFieldOperationsAccess(eventAccess, eventSlug, access.userId);
  if (!canOpenEventSpace(eventAccess, Boolean(fieldOperationsAccess))) notFound();
  const effectiveEvent = eventAccess?.event ?? fieldOperationsAccess?.event;
  if (!effectiveEvent) notFound();
  const activeRole = await getCurrentUserActiveRole();
  const quizInspection = eventAccess && hasSpogomiCapability(eventAccess, "manage")
    ? await loadSpogomiEventQuizInspection({ supabase: getSupabaseServerClient(true), eventId: String(effectiveEvent.id) })
    : undefined;

  return (
    <>
      <nav className="cmm-page-width flex flex-wrap gap-3 px-4 pt-6" aria-label="Navigation SPOGOMI">
        <Link href="/spogomi/mes-evenements" className="font-bold text-emerald-800 hover:underline">Retour à mes événements</Link>
        {activeRole === "admin" || activeRole === "max" ? <Link href="/spogomi/nouveau" className="font-bold text-emerald-800 hover:underline">Nouvelle compétition</Link> : null}
        <Link href="/spogomi" className="font-bold text-emerald-800 hover:underline">Index public SPOGOMI</Link>
      </nav>
      <SpogomiEventCockpit
        event={{
          id: String(effectiveEvent.id),
          name: String(effectiveEvent.name),
          eventSlug: effectiveEvent.event_slug,
          mode: effectiveEvent.mode,
          state: effectiveEvent.state,
          startsAt: effectiveEvent.starts_at,
          endsAt: effectiveEvent.ends_at,
          officialTimezone: effectiveEvent.official_timezone,
          publicVisibility: effectiveEvent.public_visibility,
          compositionRevision: effectiveEvent.composition_revision ?? 0,
        }}
        role={eventAccess?.role ?? null}
        capabilities={eventAccess ? [...eventAccess.capabilities] : []}
        reviewerRoles={eventAccess?.reviewerRoles ?? []}
        fieldCapabilities={fieldOperationsAccess ? [...fieldOperationsAccess.capabilities] : []}
        activeRole={activeRole}
        quizInspection={quizInspection}
      />
    </>
  );
}
