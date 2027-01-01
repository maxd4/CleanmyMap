"use client";

import { useState } from "react";
import type { ActionPollutionReferenceRecord } from "@/lib/admin/moderation/action-pollution-reference-records";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmField, CmmInput, CmmTextarea } from "@/components/ui/cmm-field";
import {
  displayAuditNumber,
  fetchReferenceRecordHistory,
  fetchReferenceRecordPage,
  referenceRecordLabel,
  submitReferenceRecordCorrection,
  type AuditHistoryItem,
  type AuditPage,
} from "./action-pollution-reference-records-panel.model";

const COPY = {
  fr: {
    waste: "Déchets", butts: "Mégots", participants: "Effectif", noRegion: "Non attribuée",
    wasteMax: "global déchets", buttsMax: "global mégots", regionWasteMax: "région déchets", regionButtsMax: "région mégots",
    audit: "Auditer / corriger", preview: "Prévisualiser la correction", description: "Le ratio est recalculé par quantité / effectif; les versions antérieures et le motif restent dans le journal admin.",
    wasteKg: "Déchets (kg)", volunteers: "Effectif", before: "Avant", after: "Après", requiredReason: "Motif obligatoire", confirm: "Confirmer la correction", history: "Historique admin", noHistory: "Aucune correction antérieure trouvée.",
  },
  en: {
    waste: "Waste", butts: "Butts", participants: "Participants", noRegion: "Unassigned",
    wasteMax: "global waste", buttsMax: "global butts", regionWasteMax: "regional waste", regionButtsMax: "regional butts",
    audit: "Audit / correct", preview: "Preview correction", description: "The ratio is recalculated as amount / participants; prior versions and reason remain in the admin audit log.",
    wasteKg: "Waste (kg)", volunteers: "Participants", before: "Before", after: "After", requiredReason: "Required reason", confirm: "Confirm correction", history: "Admin history", noHistory: "No prior corrections found.",
  },
} as const;

function RecordRows({ records, fr, onSelect }: {
  records: ActionPollutionReferenceRecord[];
  fr: boolean;
  onSelect: (record: ActionPollutionReferenceRecord) => void;
}) {
  const copy = COPY[fr ? "fr" : "en"];
  return <tbody>{records.map((record) => <tr key={record.actionId} className="border-t border-slate-100 align-top">
    <td className="p-2"><span className="font-mono">{record.actionId.slice(0, 8)}</span><br />{record.actionDate}</td>
    <td className="p-2">{copy.waste}: {displayAuditNumber(record.wasteKg)} kg<br />{copy.butts}: {displayAuditNumber(record.cigaretteButts)}<br />{copy.participants}: {record.volunteersCount}</td>
    <td className="p-2">{displayAuditNumber(record.wastePerVolunteer)} kg<br />{displayAuditNumber(record.buttsPerVolunteer)}</td>
    <td className="p-2">{record.regionCountryCode && record.regionCode ? `${record.regionCountryCode}:${record.regionCode}` : copy.noRegion}<br />{record.regionName ?? ""}</td>
    <td className="p-2">{record.dataProvenance}<br />{referenceRecordLabel(record, fr)}<br />{record.publishedAt ?? (fr ? "date inconnue" : "date unknown")}<br />v{record.versionNumber}</td>
    <td className="p-2">{[
      record.globalWasteMaximum && copy.wasteMax,
      record.globalButtsMaximum && copy.buttsMax,
      record.regionalWasteMaximum && copy.regionWasteMax,
      record.regionalButtsMaximum && copy.regionButtsMax,
    ].filter(Boolean).join(" · ") || "—"}</td>
    <td className="p-2"><CmmButton tone="secondary" onClick={() => onSelect(record)}>{copy.audit}</CmmButton></td>
  </tr>)}</tbody>;
}

function CorrectionEditor({ selected, history, fr, busy, onSave }: {
  selected: ActionPollutionReferenceRecord;
  history: AuditHistoryItem[];
  fr: boolean;
  busy: boolean;
  onSave: (values: { wasteText: string; buttsText: string; volunteersText: string; reason: string }) => void;
}) {
  const copy = COPY[fr ? "fr" : "en"];
  const [wasteText, setWasteText] = useState(selected.wasteKg === null ? "" : String(selected.wasteKg));
  const [buttsText, setButtsText] = useState(selected.cigaretteButts === null ? "" : String(selected.cigaretteButts));
  const [volunteersText, setVolunteersText] = useState(String(selected.volunteersCount));
  const [reason, setReason] = useState("");
  const volunteers = Number(volunteersText);
  const waste = Number(wasteText.replace(",", "."));
  const butts = Number(buttsText.replace(",", "."));
  const wasteRatio = wasteText.trim() && Number.isFinite(waste) && Number.isInteger(volunteers) && volunteers > 0 ? waste / volunteers : null;
  const buttsRatio = buttsText.trim() && Number.isFinite(butts) && Number.isInteger(volunteers) && volunteers > 0 ? butts / volunteers : null;
  return <div className="mt-4 rounded-lg border border-sky-300 bg-white p-3">
    <h4 className="font-bold cmm-text-primary">{copy.preview} · <span className="font-mono">{selected.actionId}</span></h4>
    <p className="mt-1 cmm-text-caption cmm-text-secondary">{copy.description}</p>
    <div className="mt-3 grid gap-3 md:grid-cols-3">
      <CmmField label={copy.wasteKg}><CmmInput inputMode="decimal" value={wasteText} onChange={(event) => setWasteText(event.target.value)} /></CmmField>
      <CmmField label={fr ? "Mégots" : "Butts"}><CmmInput inputMode="decimal" value={buttsText} onChange={(event) => setButtsText(event.target.value)} /></CmmField>
      <CmmField label={copy.volunteers}><CmmInput inputMode="numeric" value={volunteersText} onChange={(event) => setVolunteersText(event.target.value)} /></CmmField>
    </div>
    <p className="mt-2 cmm-text-caption cmm-text-secondary">{copy.before}: {displayAuditNumber(selected.wastePerVolunteer)} kg / bénévole · {displayAuditNumber(selected.buttsPerVolunteer)} mégot / bénévole. {copy.after}: {displayAuditNumber(wasteRatio)} kg / bénévole · {displayAuditNumber(buttsRatio)} mégot / bénévole.</p>
    <CmmField className="mt-3" label={copy.requiredReason}><CmmTextarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} /></CmmField>
    <CmmButton className="mt-3" tone="primary" loading={busy} disabled={busy || reason.trim().length < 5} onClick={() => onSave({ wasteText, buttsText, volunteersText, reason })}>{copy.confirm}</CmmButton>
    <div className="mt-4 border-t border-slate-200 pt-3">
      <h5 className="font-semibold cmm-text-primary">{copy.history}</h5>
      {history.length ? history.map((entry) => <p key={`${entry.at}:${entry.actorUserId}`} className="mt-1 cmm-text-caption cmm-text-secondary">{entry.at} · {entry.actorUserId} · {entry.outcome} · {typeof entry.details.reason === "string" ? entry.details.reason : "—"}</p>) : <p className="mt-1 cmm-text-caption cmm-text-muted">{copy.noHistory}</p>}
    </div>
  </div>;
}

export function ActionPollutionReferenceRecordsPanel({ fr }: { fr: boolean }) {
  const [page, setPage] = useState<AuditPage | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<ActionPollutionReferenceRecord | null>(null);
  const [history, setHistory] = useState<AuditHistoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function loadPage(nextCursor: string | null) {
    setBusy(true);
    setError(null);
    try { setPage(await fetchReferenceRecordPage(nextCursor)); setCursor(nextCursor); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Unable to read reference records"); }
    finally { setBusy(false); }
  }

  async function selectRecord(record: ActionPollutionReferenceRecord) {
    setSelected(record);
    setSuccess(null);
    try { setHistory(await fetchReferenceRecordHistory(record.actionId)); }
    catch { setHistory([]); }
  }

  async function saveCorrection(values: { wasteText: string; buttsText: string; volunteersText: string; reason: string }) {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await submitReferenceRecordCorrection({ selected, ...values, fr });
      setSuccess(fr ? "Correction enregistrée; références invalidées et actualisées à la lecture si nécessaire." : "Correction saved; references invalidated and refreshed on read if needed.");
      await loadPage(cursor);
      setSelected(null);
      setHistory([]);
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Correction failed"); }
    finally { setBusy(false); }
  }

  return <section className="mt-5 rounded-xl border border-sky-200 bg-sky-50/50 p-4" aria-labelledby="pollution-reference-records-title">
    <div className="flex flex-wrap items-center justify-between gap-3"><div>
      <h3 id="pollution-reference-records-title" className="font-bold cmm-text-primary">{fr ? "Records des références pollution" : "Pollution reference records"}</h3>
      <p className="mt-1 cmm-text-caption cmm-text-secondary">{fr ? "Lecture admin bornée; unknown et approbations historiques restent visibles et éligibles selon le contrat courant." : "Bounded admin read; unknown and historical approvals remain visible and eligible under the current contract."}</p>
    </div><CmmButton tone="secondary" loading={busy} onClick={() => { void loadPage(null); }}>{fr ? "Charger les records" : "Load records"}</CmmButton></div>
    {error ? <p role="alert" className="mt-3 cmm-text-small text-red-700">{error}</p> : null}
    {success ? <p role="status" className="mt-3 cmm-text-small text-emerald-700">{success}</p> : null}
    {page ? <><div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white"><table className="w-full min-w-[980px] text-left cmm-text-caption">
      <thead className="bg-slate-50 cmm-text-secondary"><tr><th className="p-2">Record / date</th><th className="p-2">{fr ? "Mesures" : "Measurements"}</th><th className="p-2">{fr ? "Ratios / bénévole" : "Ratios / volunteer"}</th><th className="p-2">{fr ? "Région" : "Region"}</th><th className="p-2">Provenance / publication</th><th className="p-2">Maximum</th><th className="p-2">Audit</th></tr></thead>
      <RecordRows records={page.items} fr={fr} onSelect={(record) => { void selectRecord(record); }} />
    </table></div><div className="mt-3 flex gap-2">
      <CmmButton tone="secondary" disabled={!cursor || busy} onClick={() => { void loadPage(null); }}>{fr ? "Première page" : "First page"}</CmmButton>
      <CmmButton tone="secondary" disabled={!page.hasMore || !page.nextCursor || busy} onClick={() => { void loadPage(page.nextCursor); }}>{fr ? "Page suivante" : "Next page"}</CmmButton>
    </div></> : null}
    {selected ? <CorrectionEditor selected={selected} history={history} fr={fr} busy={busy} onSave={(values) => { void saveCorrection(values); }} /> : null}
  </section>;
}
