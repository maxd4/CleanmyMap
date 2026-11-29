"use client";

import { useEffect, useMemo, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { QRCodeDialog } from "@/components/ui/qrcode-dialog";
import { PrivateActionAccessSection } from "@/components/actions/action-declaration/before/private-action-access-section";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";

type EditorAction = { accessMode?: "public" | "invite_link" | "internal"; actionDate?: string; locationLabel?: string; eventStartTime?: string | null; eventEndTime?: string | null; preparationData?: Record<string, unknown>; actionPhase?: string };
type EditorResponse = { status?: string; action?: EditorAction };
function readString(value: unknown): string | null { return typeof value === "string" && value.trim() ? value.trim() : null; }

export function EnterpriseCommunicationPanel({ workspace, locale, onOpenReports }: { workspace: OrganizationWorkspace; locale: "fr" | "en"; onOpenReports?: () => void }) {
  const fr = locale === "fr";
  const [actionId, setActionId] = useState("");
  const [action, setAction] = useState<EditorAction | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [invitationUrl, setInvitationUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [publicQrOpen, setPublicQrOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportUrl, setReportUrl] = useState("");
  const manageableActions = useMemo(() => workspace.actions.filter(item => item.can_manage), [workspace.actions]);
  useEffect(() => {
    if (!actionId) return;
    const controller = new AbortController();
    void fetch(`/api/actions/${encodeURIComponent(actionId)}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body = await response.json().catch(() => null) as EditorResponse | null;
        if (!response.ok || !body?.action) throw new Error(fr ? "Accès à cette collecte refusé." : "Access to this collection was denied.");
        setAction(body.action);
      })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : (fr ? "Données indisponibles." : "Data unavailable.")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [actionId, fr]);
  const title = manageableActions.find(item => item.id === actionId)?.title ?? "";
  const preparation = action?.preparationData ?? {};
  const materials = readString(preparation.recommendedMaterials) ?? readString(preparation.materials) ?? readString(preparation.materialsToBring) ?? readString(preparation.equipment);
  const safety = readString(preparation.safetyInstructions) ?? readString(preparation.safetyGuidelines) ?? readString(preparation.instructions);
  const registrationUrl = action?.accessMode === "internal" ? "" : action?.accessMode === "invite_link" ? invitationUrl : actionId ? `${typeof window !== "undefined" ? window.location.origin : ""}/sections/rejoindre-une-action?actionId=${encodeURIComponent(actionId)}` : "";
  const message = [fr ? `Bonjour, nous vous invitons à participer à la collecte « ${title} ».` : `Hello, you are invited to join the “${title}” collection.`, action?.actionDate ? `${fr ? "Date" : "Date"} : ${action.actionDate}` : null, action?.eventStartTime ? `${fr ? "Horaires" : "Time"} : ${action.eventStartTime}${action.eventEndTime ? `–${action.eventEndTime}` : ""}` : null, action?.locationLabel ? `${fr ? "Lieu" : "Location"} : ${action.locationLabel}` : null, materials ? `${fr ? "À prévoir" : "Please bring"} : ${materials}` : null, safety ? `${fr ? "Consignes" : "Safety"} : ${safety}` : null, registrationUrl ? `${fr ? "Inscription" : "Registration"} : ${registrationUrl}` : action?.accessMode === "invite_link" ? (fr ? "Générez le lien d’invitation privé ci-dessous avant de partager." : "Generate the private invitation link below before sharing.") : null].filter(Boolean).join("\n");
  async function copyMessage() {
    if (!registrationUrl) return;
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true); window.setTimeout(() => setCopied(false), 1800);
    } catch { setError(fr ? "Le presse-papiers est indisponible. Sélectionnez le texte pour le copier." : "Clipboard access is unavailable. Select the text to copy it."); }
  }
  async function generateReport() {
    setReportBusy(true); setError("");
    try {
      const response = await fetch("/api/reports/generations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { type: "single_action", actionId }, detailLevel: "default", theme: "impact", modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: false } }) });
      const body = await response.json().catch(() => null) as { id?: string; item?: { id?: string }; generation?: { id?: string }; error?: string } | null;
      const id = body?.item?.id ?? body?.id ?? body?.generation?.id;
      if (!response.ok || !id) throw new Error(body?.error ?? (fr ? "Le rapport officiel n’est pas disponible pour cette collecte." : "The official report is unavailable for this collection."));
      setReportUrl(`/api/reports/generations/${encodeURIComponent(id)}/pdf?theme=impact`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : (fr ? "Rapport indisponible." : "Report unavailable.")); }
    finally { setReportBusy(false); }
  }
  return <div className="space-y-4">
    <CmmCard className="space-y-3"><h2 className="font-bold">{fr ? "Préparer une invitation" : "Prepare an invitation"}</h2><p>{fr ? "Seules les collectes que vous pouvez gérer sont proposées. L’accès et l’inscription restent vérifiés par les routes Actions." : "Only collections you can manage are listed. Access and registration remain enforced by the Actions routes."}</p>
      <label>{fr ? "Collecte" : "Collection"}<select className="cmm-input mt-1 w-full" value={actionId} onChange={event => { setAction(null); setInvitationUrl(""); setReportUrl(""); setError(""); setLoading(Boolean(event.target.value)); setActionId(event.target.value); }}><option value="">{fr ? "Choisir" : "Choose"}</option>{manageableActions.map(item => <option key={item.id} value={item.id}>{item.title} — {item.action_date}</option>)}</select></label>
      {loading ? <p role="status">{fr ? "Chargement des informations autorisées…" : "Loading authorized details…"}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {action ? <>
        {action.accessMode === "invite_link" ? <PrivateActionAccessSection accessMode="invite_link" actionId={actionId} onChange={() => undefined} locale={locale} showModeControl={false} onInvitationUrlChange={setInvitationUrl} /> : action.accessMode === "internal" ? <p role="status">{fr ? "Inscription réservée aux membres actifs dans l’espace entreprise." : "Registration is limited to active members in the enterprise workspace."}</p> : <p role="status">{fr ? "Inscription publique via le parcours Actions canonique." : "Public registration through the canonical Actions flow."}</p>}
        <label className="block">{fr ? "Texte réutilisable" : "Reusable message"}<textarea className="cmm-input mt-1 min-h-40 w-full" readOnly value={message} /></label>
        <div className="flex flex-wrap gap-2"><CmmButton type="button" disabled={!registrationUrl} onClick={() => void copyMessage()}>{copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier le texte et le lien" : "Copy text and link")}</CmmButton>{action.accessMode === "public" && registrationUrl ? <CmmButton type="button" tone="secondary" onClick={() => setPublicQrOpen(true)}>{fr ? "Afficher le QR code" : "Show QR code"}</CmmButton> : null}{typeof navigator !== "undefined" && "share" in navigator && registrationUrl ? <CmmButton type="button" tone="secondary" onClick={() => void navigator.share({ title, text: message, url: registrationUrl })}>{fr ? "Partager…" : "Share…"}</CmmButton> : null}</div>
        {action.accessMode === "public" && registrationUrl ? <QRCodeDialog isOpen={publicQrOpen} onClose={() => setPublicQrOpen(false)} value={registrationUrl} title={fr ? "Inscription à la collecte" : "Collection registration"} description={fr ? "Ce QR code ouvre le parcours public d’inscription Actions." : "This QR code opens the public Actions registration flow."} /> : null}
        {action.accessMode === "invite_link" ? <p className="text-sm">{fr ? "Le QR code du lien privé est disponible dans le panneau ci-dessus. Il ne confère aucun droit supplémentaire et le lien reste révocable/expirable." : "The private link QR code is available above. It grants no extra access and the link remains revocable and expiring."}</p> : null}
        <div className="border-t pt-3"><h3 className="font-semibold">{fr ? "Ressources pour les participants" : "Participant resources"}</h3><ul className="list-inside list-disc"><li><a className="underline" href="/learn/bonnes-pratiques">{fr ? "Bonnes pratiques" : "Good practices"}</a></li>{safety ? <li>{safety}</li> : null}{materials ? <li>{materials}</li> : null}</ul></div>
        {action.actionPhase === "post_action_complete" ? <div className="border-t pt-3 space-y-2"><h3 className="font-semibold">{fr ? "Support après collecte" : "Post-collection material"}</h3><p>{fr ? "Les résultats sont produits par Reports selon leur périmètre et les données réellement renseignées. Aucun chiffre ni certification n’est ajouté ici." : "Results come from Reports according to its scope and actually reported data. No figures or certification are added here."}</p>{action.accessMode !== "public" ? <CmmButton type="button" tone="secondary" onClick={onOpenReports}>{fr ? "Ouvrir les bilans autorisés" : "Open authorized reports"}</CmmButton> : <CmmButton type="button" tone="secondary" disabled={reportBusy} onClick={() => void generateReport()}>{reportBusy ? (fr ? "Préparation…" : "Preparing…") : (fr ? "Générer le rapport officiel" : "Generate official report")}</CmmButton>}{reportUrl ? <p><a className="underline" href={reportUrl}>{fr ? "Télécharger le rapport PDF" : "Download PDF report"}</a></p> : null}</div> : null}
      </> : null}
    </CmmCard>
  </div>;
}
