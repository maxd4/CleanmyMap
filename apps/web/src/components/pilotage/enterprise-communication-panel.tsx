"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { QRCodeDialog } from "@/components/ui/qrcode-dialog";
import { PrivateActionAccessSection } from "@/components/actions/action-declaration/before/private-action-access-section";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";

type EditorAction = { accessMode?: unknown; actionDate?: string; locationLabel?: string; eventStartTime?: string | null; eventEndTime?: string | null; preparationData?: Record<string, unknown>; actionPhase?: string };
type EditorResponse = { status?: string; action?: EditorAction };
function readString(value: unknown): string | null { return typeof value === "string" && value.trim() ? value.trim() : null; }
function isKnownAccessMode(value: unknown): value is "public" | "invite_link" | "internal" { return value === "public" || value === "invite_link" || value === "internal"; }
function isAbortError(value: unknown): boolean { return typeof value === "object" && value !== null && "name" in value && value.name === "AbortError"; }

export function EnterpriseCommunicationPanel({ workspace, locale, onOpenReports }: { workspace: OrganizationWorkspace; locale: "fr" | "en"; onOpenReports?: () => void }) {
  const fr = locale === "fr";
  const [actionId, setActionId] = useState("");
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [errorResult, setErrorResult] = useState<{ key: string; value: string } | null>(null);
  const [invitationResult, setInvitationResult] = useState<{ key: string; value: string } | null>(null);
  const [copiedContext, setCopiedContext] = useState("");
  const [publicQrOpen, setPublicQrOpen] = useState(false);
  const [reportBusyContext, setReportBusyContext] = useState("");
  const [reportResult, setReportResult] = useState<{ key: string; value: string } | null>(null);
  const [actionResult, setActionResult] = useState<{ key: string; value: EditorAction } | null>(null);
  const requestId = useRef(0);
  const reportRequestId = useRef(0);
  const manageableActions = useMemo(() => workspace.actions.filter(item => item.can_manage), [workspace.actions]);
  const selectedAction = manageableActions.find(item => item.id === actionId);
  const contextKey = selectedAction
    ? `${selectionVersion}:${locale}:${workspace.id}:${workspace.role}:${workspace.site_id ?? "central"}:${selectedAction.id}:${selectedAction.site_id ?? "central"}`
    : "";
  const currentContextKey = useRef(contextKey);
  useLayoutEffect(() => { currentContextKey.current = contextKey; }, [contextKey]);
  const reportBusy = Boolean(contextKey) && reportBusyContext === contextKey;
  const action = actionResult?.key === contextKey ? actionResult.value : null;
  const invitationUrl = invitationResult?.key === contextKey ? invitationResult.value : "";
  const reportUrl = reportResult?.key === contextKey ? reportResult.value : "";
  const copied = Boolean(contextKey) && copiedContext === contextKey;
  const error = actionId && !contextKey
    ? (fr ? "Les droits sur cette collecte ne sont plus disponibles." : "Access to this collection is no longer available.")
    : errorResult?.key === contextKey ? errorResult.value : "";
  const loading = Boolean(actionId && contextKey && !action && !error);
  function setError(value: string) {
    setErrorResult(value ? { key: currentContextKey.current, value } : null);
  }
  const updateInvitationUrl = useCallback((url: string) => {
    if (currentContextKey.current === contextKey) setInvitationResult(url ? { key: contextKey, value: url } : null);
  }, [contextKey]);
  useEffect(() => {
    const request = ++requestId.current;
    reportRequestId.current += 1;
    if (!actionId || !contextKey) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    void fetch(`/api/actions/${encodeURIComponent(actionId)}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body = await response.json().catch(() => null) as EditorResponse | null;
        if (!response.ok || !body?.action) throw new Error(fr ? "Accès à cette collecte refusé." : "Access to this collection was denied.");
        if (!isKnownAccessMode(body.action.accessMode)) throw new Error(fr ? "Mode d’accès inconnu : aucun lien ne sera proposé." : "Unknown access mode: no link will be offered.");
        if (active && request === requestId.current && currentContextKey.current === contextKey) setActionResult({ key: contextKey, value: body.action });
      })
      .catch(cause => { if (active && !controller.signal.aborted && request === requestId.current) setError(cause instanceof Error ? cause.message : (fr ? "Données indisponibles." : "Data unavailable.")); });
    return () => { active = false; controller.abort(); };
  }, [actionId, contextKey, fr]);
  const title = selectedAction?.title ?? "";
  const preparation = action?.preparationData ?? {};
  const materials = readString(preparation.recommendedMaterials) ?? readString(preparation.materials) ?? readString(preparation.materialsToBring) ?? readString(preparation.equipment);
  const safety = readString(preparation.safetyInstructions) ?? readString(preparation.safetyGuidelines) ?? readString(preparation.instructions);
  const registrationUrl = !selectedAction || !isKnownAccessMode(action?.accessMode) ? "" : action.accessMode === "internal" ? "" : action.accessMode === "invite_link" ? invitationUrl : `${typeof window !== "undefined" ? window.location.origin : ""}/sections/rejoindre-une-action?actionId=${encodeURIComponent(actionId)}`;
  const message = [fr ? `Bonjour, nous vous invitons à participer à la collecte « ${title} ».` : `Hello, you are invited to join the “${title}” collection.`, action?.actionDate ? `${fr ? "Date" : "Date"} : ${action.actionDate}` : null, action?.eventStartTime ? `${fr ? "Horaires" : "Time"} : ${action.eventStartTime}${action.eventEndTime ? `–${action.eventEndTime}` : ""}` : null, action?.locationLabel ? `${fr ? "Lieu" : "Location"} : ${action.locationLabel}` : null, materials ? `${fr ? "À prévoir" : "Please bring"} : ${materials}` : null, safety ? `${fr ? "Consignes" : "Safety"} : ${safety}` : null, registrationUrl ? `${fr ? "Inscription" : "Registration"} : ${registrationUrl}` : action?.accessMode === "invite_link" ? (fr ? "Générez le lien d’invitation privé ci-dessous avant de partager." : "Generate the private invitation link below before sharing.") : null].filter(Boolean).join("\n");
  async function copyMessage() {
    if (!registrationUrl) return;
    const context = contextKey;
    try {
      await navigator.clipboard.writeText(message);
      if (currentContextKey.current === context) { setCopiedContext(context); window.setTimeout(() => { if (currentContextKey.current === context) setCopiedContext(""); }, 1800); }
    } catch { if (currentContextKey.current === context) setError(fr ? "Le presse-papiers est indisponible. Sélectionnez le texte pour le copier." : "Clipboard access is unavailable. Select the text to copy it."); }
  }
  async function generateReport() {
    const context = contextKey;
    const request = ++reportRequestId.current;
    setReportBusyContext(context); setError("");
    try {
      const response = await fetch("/api/reports/generations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { type: "single_action", actionId }, detailLevel: "default", theme: "impact", modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: false } }) });
      const body = await response.json().catch(() => null) as { id?: string; item?: { id?: string }; generation?: { id?: string }; error?: string } | null;
      const id = body?.item?.id ?? body?.id ?? body?.generation?.id;
      if (!response.ok || !id) throw new Error(body?.error ?? (fr ? "Le rapport officiel n’est pas disponible pour cette collecte." : "The official report is unavailable for this collection."));
      if (request === reportRequestId.current && currentContextKey.current === context) setReportResult({ key: context, value: `/api/reports/generations/${encodeURIComponent(id)}/pdf?theme=impact` });
    } catch (cause) { if (request === reportRequestId.current && currentContextKey.current === context) setError(cause instanceof Error ? cause.message : (fr ? "Rapport indisponible." : "Report unavailable.")); }
    finally { if (request === reportRequestId.current && currentContextKey.current === context) setReportBusyContext(current => current === context ? "" : current); }
  }
  async function shareMessage() {
    if (!registrationUrl || !selectedAction || typeof navigator === "undefined" || !("share" in navigator)) return;
    const context = contextKey;
    try { await navigator.share({ title, text: message, url: registrationUrl }); }
    catch (cause) {
      if (currentContextKey.current !== context || isAbortError(cause)) return;
      setError(fr ? "Le partage a échoué. Vous pouvez copier le texte préparé." : "Sharing failed. You can copy the prepared text instead.");
    }
  }
  return <div className="space-y-4">
    <CmmCard className="space-y-3"><h2 className="font-bold">{fr ? "Préparer une invitation" : "Prepare an invitation"}</h2><p>{fr ? "Seules les collectes que vous pouvez gérer sont proposées. L’accès et l’inscription restent vérifiés par les routes Actions." : "Only collections you can manage are listed. Access and registration remain enforced by the Actions routes."}</p>
      <label>{fr ? "Collecte" : "Collection"}<select aria-label={fr ? "Collecte pour préparer une invitation" : "Collection for invitation preparation"} className="cmm-input mt-1 w-full" value={actionId} onChange={event => { requestId.current += 1; reportRequestId.current += 1; setSelectionVersion(value => value + 1); setInvitationResult(null); setReportResult(null); setCopiedContext(""); setPublicQrOpen(false); setErrorResult(null); setActionId(event.target.value); }}><option value="">{fr ? "Choisir" : "Choose"}</option>{manageableActions.map(item => <option key={item.id} value={item.id}>{item.title} — {item.action_date}</option>)}</select></label>
      {loading ? <p role="status">{fr ? "Chargement des informations autorisées…" : "Loading authorized details…"}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {action ? <>
        {action.accessMode === "invite_link" ? <PrivateActionAccessSection key={contextKey} accessMode="invite_link" actionId={actionId} onChange={() => undefined} locale={locale} showModeControl={false} onInvitationUrlChange={updateInvitationUrl} /> : action.accessMode === "internal" ? <p role="status">{fr ? "Inscription réservée aux membres actifs dans l’espace entreprise." : "Registration is limited to active members in the enterprise workspace."}</p> : action.accessMode === "public" ? <p role="status">{fr ? "Inscription publique via le parcours Actions canonique." : "Public registration through the canonical Actions flow."}</p> : <p role="alert">{fr ? "Mode d’accès inconnu : aucun partage n’est disponible." : "Unknown access mode: sharing is unavailable."}</p>}
        <label className="block">{fr ? "Texte réutilisable" : "Reusable message"}<textarea className="cmm-input mt-1 min-h-40 w-full" readOnly value={message} /></label>
        <div className="flex flex-wrap gap-2"><CmmButton type="button" disabled={!registrationUrl} onClick={() => void copyMessage()}>{copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier le texte et le lien" : "Copy text and link")}</CmmButton>{action.accessMode === "public" && registrationUrl ? <CmmButton type="button" tone="secondary" onClick={() => setPublicQrOpen(true)}>{fr ? "Afficher le QR code" : "Show QR code"}</CmmButton> : null}{typeof navigator !== "undefined" && "share" in navigator && registrationUrl ? <CmmButton type="button" tone="secondary" onClick={() => void shareMessage()}>{fr ? "Partager…" : "Share…"}</CmmButton> : null}</div>
        {action.accessMode === "public" && registrationUrl ? <QRCodeDialog isOpen={publicQrOpen} onClose={() => setPublicQrOpen(false)} value={registrationUrl} title={fr ? "Inscription à la collecte" : "Collection registration"} description={fr ? "Ce QR code ouvre le parcours public d’inscription Actions." : "This QR code opens the public Actions registration flow."} /> : null}
        {action.accessMode === "invite_link" ? <p className="text-sm">{fr ? "Le QR code du lien privé est disponible dans le panneau ci-dessus. Il ne confère aucun droit supplémentaire et le lien reste révocable/expirable." : "The private link QR code is available above. It grants no extra access and the link remains revocable and expiring."}</p> : null}
        <div className="border-t pt-3"><h3 className="font-semibold">{fr ? "Ressources pour les participants" : "Participant resources"}</h3><ul className="list-inside list-disc"><li><a className="underline" href="/learn/bonnes-pratiques">{fr ? "Bonnes pratiques" : "Good practices"}</a></li>{safety ? <li>{safety}</li> : null}{materials ? <li>{materials}</li> : null}</ul></div>
        {action.actionPhase === "post_action_complete" ? <div className="border-t pt-3 space-y-2"><h3 className="font-semibold">{fr ? "Support après collecte" : "Post-collection material"}</h3><p>{fr ? "Les résultats sont produits par Reports selon leur périmètre et les données réellement renseignées. Aucun chiffre ni certification n’est ajouté ici." : "Results come from Reports according to its scope and actually reported data. No figures or certification are added here."}</p>{action.accessMode !== "public" ? <CmmButton type="button" tone="secondary" onClick={onOpenReports}>{fr ? "Ouvrir les bilans autorisés" : "Open authorized reports"}</CmmButton> : <CmmButton type="button" tone="secondary" disabled={reportBusy} onClick={() => void generateReport()}>{reportBusy ? (fr ? "Préparation…" : "Preparing…") : (fr ? "Générer le rapport officiel" : "Generate official report")}</CmmButton>}{reportUrl ? <p><a className="underline" href={reportUrl}>{fr ? "Télécharger le rapport PDF" : "Download PDF report"}</a></p> : null}</div> : null}
      </> : null}
    </CmmCard>
  </div>;
}
