"use client";

import { useEffect, useState } from "react";
import { z } from "zod";

const metricSchema = z.object({ value: z.number().nullable(), known: z.number().int().nonnegative(), total: z.number().int().nonnegative() });
const actionSchema = z.object({
  id: z.string().uuid(), date: z.string(), titleKey: z.enum(["citizen", "company", "school", "general"]),
  territory: z.string().nullable(), role: z.enum(["organizer", "coorganizer"]),
  measures: z.object({ wasteKg: z.number().nullable(), cigaretteButts: z.number().nullable(), participants: z.number().nullable() }),
  provenance: z.literal("real"), status: z.literal("approved"),
}).strict();
const projectionSchema = z.object({
  totals: z.object({
    actionCount: z.number().int().nonnegative(), wasteKg: metricSchema, cigaretteButts: metricSchema,
    participants: metricSchema, period: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
  }),
  actions: z.array(actionSchema), offset: z.number().int().nonnegative(), pageSize: z.number().int().positive(), hasMore: z.boolean(),
}).passthrough();
type Projection = z.infer<typeof projectionSchema>;
type Copy = ReturnType<typeof copyFor>;
const PAGE_SIZE = 20;

function copyFor(fr: boolean) {
  return fr ? {
    title: "Contributions publiques vérifiées", loading: "Chargement des contributions…", error: "Contributions temporairement indisponibles.",
    summary: "Résumé des actions publiques vérifiées", period: "Période", waste: "Déchets", butts: "Mégots", participants: "Participants déclarés",
    unknown: "Donnée inconnue", coverage: "actions documentées", none: "Aucune contribution publique vérifiée.", more: "Afficher plus", back: "Revenir au début",
    territory: "Territoire non précisé", organizer: "organisatrice", coorganizer: "coorganisatrice", people: "personnes",
  } : {
    title: "Verified public contributions", loading: "Loading contributions…", error: "Contributions are temporarily unavailable.",
    summary: "Verified public actions summary", period: "Period", waste: "Waste", butts: "Cigarette butts", participants: "Declared participants",
    unknown: "Unknown", coverage: "actions reported", none: "No verified public contributions.", more: "Show more", back: "Back to start",
    territory: "Territory unspecified", organizer: "organizer", coorganizer: "co-organizer", people: "people",
  };
}

function formatValue(value: number | null, unit: string, unknown: string) {
  if (value === null) return unknown;
  return unit ? `${value} ${unit}` : String(value);
}

function MetricLine({ label, item, unit, copy }: { label: string; item: Projection["totals"]["wasteKg"]; unit: string; copy: Copy }) {
  return <li>
    <span className="font-semibold">{label} :</span> {formatValue(item.value, unit, copy.unknown)}
    <span className="ml-1 text-sm cmm-text-secondary">({item.known}/{item.total} {copy.coverage})</span>
  </li>;
}

function ContributionRow({ action, copy, fr }: { action: Projection["actions"][number]; copy: Copy; fr: boolean }) {
  const role = action.role === "organizer" ? copy.organizer : copy.coorganizer;
  const territory = action.territory ?? copy.territory;
  return <li className="py-3">
    <a className="font-medium underline" href={`/actions/map?actionId=${encodeURIComponent(action.id)}`}>
      {action.date} · {territory} · {role}
    </a>
    <p className="text-sm cmm-text-secondary">
      {copy.waste}: {formatValue(action.measures.wasteKg, "kg", copy.unknown)} · {copy.butts}: {formatValue(action.measures.cigaretteButts, fr ? "mégots" : "butts", copy.unknown)} · {copy.participants}: {formatValue(action.measures.participants, copy.people, copy.unknown)}
    </p>
  </li>;
}

export function OrganizationPublicActionContributions({ entryId, fr }: { entryId: string; fr: boolean }) {
  const [data, setData] = useState<Projection | null>(null);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/organizations/environmental-reports/public?entryId=${encodeURIComponent(entryId)}&view=directory_contributions&offset=${offset}&pageSize=${PAGE_SIZE}`, {
      cache: "no-store", signal: controller.signal,
    }).then(response => { if (!response.ok) throw Error(); return response.json(); })
      .then(value => { setData(projectionSchema.parse(value)); setError(false); })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [entryId, offset]);
  const copy = copyFor(fr);
  function changePage(nextOffset: number) {
    setLoading(true);
    setError(false);
    setOffset(nextOffset);
  }
  return <section aria-labelledby="public-action-contributions-title" className="rounded-2xl border border-[var(--cmm-surface-border)] p-4 sm:p-5">
    <h3 id="public-action-contributions-title" className="text-lg font-semibold">{copy.title}</h3>
    {loading && <p role="status">{copy.loading}</p>}
    {error && <p role="alert">{copy.error}</p>}
    {data && <>
      <p className="mt-1">{copy.summary}: {data.totals.actionCount}</p>
      {data.totals.period.from && <p className="text-sm cmm-text-secondary">{copy.period}: {data.totals.period.from} – {data.totals.period.to}</p>}
      <ul className="mt-2 space-y-1">
        <MetricLine label={copy.waste} item={data.totals.wasteKg} unit="kg" copy={copy} />
        <MetricLine label={copy.butts} item={data.totals.cigaretteButts} unit={fr ? "mégots" : "butts"} copy={copy} />
        <MetricLine label={copy.participants} item={data.totals.participants} unit={copy.people} copy={copy} />
      </ul>
      <ul className="mt-4 divide-y divide-[var(--cmm-surface-border)]">
        {data.actions.map(action => <ContributionRow key={action.id} action={action} copy={copy} fr={fr} />)}
      </ul>
      {data.totals.actionCount === 0 && !loading && <p>{copy.none}</p>}
      {data.hasMore && <button type="button" className="mt-3 underline" onClick={() => changePage(offset + PAGE_SIZE)}>{copy.more}</button>}
      {offset > 0 && <button type="button" className="ml-4 mt-3 underline" onClick={() => changePage(0)}>{copy.back}</button>}
    </>}
  </section>;
}
