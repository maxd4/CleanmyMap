"use client";

import { useState } from "react";
import { CmmBadge } from "@/components/ui/cmm-badge";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import type { QuestDisplayMode, QuestSummaryDTO } from "@/lib/gamification/quest/quest-types";

type Props = { displayMode?: QuestDisplayMode; locale?: "fr" | "en" };
type Action =
  | { action: "grant_item" | "revoke_item"; itemCode: string }
  | { action: "grant_all" | "reset_all" }
  | { action: "set_keys"; keysBalance: number };

const QUEST_URL = "/api/gamification/quest";
const SELF_TEST_URL = "/api/admin/quest/self-test";

function errorMessage(status?: number, locale: "fr" | "en" = "fr") {
  if (status === 401) return locale === "en" ? "Sign in again to continue." : "Reconnectez-vous pour continuer.";
  if (status === 403) return locale === "en" ? "This action is unavailable for this account." : "Cette action n’est pas disponible pour ce compte.";
  if (status === 503) return locale === "en" ? "The self-test service is temporarily unavailable." : "Le service de test est temporairement indisponible.";
  return locale === "en" ? "The request could not be completed. Please try again." : "La demande n’a pas abouti. Réessayez.";
}

async function readQuest(response: Response): Promise<QuestSummaryDTO> {
  const body: unknown = await response.json();
  if (!response.ok || !body || typeof body !== "object" || !("quest" in body)) {
    throw Object.assign(new Error("Request failed"), { status: response.status });
  }
  return (body as { quest: QuestSummaryDTO }).quest;
}

type PanelControlsProps = {
  quest: QuestSummaryDTO | null;
  selectedItem: string;
  keysInput: string;
  busy: boolean;
  confirmReset: boolean;
  message: string;
  locale: "fr" | "en";
  onSelectItem: (value: string) => void;
  onKeysInput: (value: string) => void;
  onAction: (action: Action) => void;
  onConfirmReset: (value: boolean) => void;
  onLoad: () => void;
};

function QuestSummary({ quest, locale }: { quest: QuestSummaryDTO; locale: "fr" | "en" }) {
  const en = locale === "en";
  return <div className="flex flex-wrap gap-2" aria-live="polite">
    <CmmBadge tone="violet">{quest.discoveredCount} / {quest.totalItems}</CmmBadge>
    <CmmBadge tone="amber">{en ? "Keys" : "Clés"} : {quest.keysBalance}</CmmBadge>
    <CmmBadge tone={quest.introPending ? "amber" : "emerald"}>Introduction : {quest.introPending ? (en ? "pending" : "en attente") : (en ? "seen" : "vue")}</CmmBadge>
    <CmmBadge tone={quest.phaseTwoUnlocked ? "emerald" : "slate"}>Phase II : {quest.phaseTwoUnlocked ? (en ? "open" : "ouverte") : (en ? "closed" : "fermée")}</CmmBadge>
  </div>;
}

function ItemControls({ quest, selectedItem, busy, locale, onSelectItem, onAction }: Pick<PanelControlsProps, "quest" | "selectedItem" | "busy" | "locale" | "onSelectItem" | "onAction">) {
  const en = locale === "en";
  return <div className="flex flex-wrap items-end gap-3">
    <label className="grid gap-1 text-sm">{en ? "Quest item" : "Élément de quête"}
      <select aria-label={en ? "Quest item" : "Élément de quête"} value={selectedItem} disabled={busy || !quest} onChange={(event) => onSelectItem(event.target.value)} className="min-h-10 rounded-md border px-3">
        {quest?.slots.map((slot, index) => <option key={slot.itemCode} value={slot.itemCode}>{en ? `Item ${index + 1}` : `Élément ${index + 1}`}</option>)}
      </select>
    </label>
    <CmmButton type="button" disabled={busy || !selectedItem} onClick={() => onAction({ action: "grant_item", itemCode: selectedItem })}>{en ? "Grant" : "Accorder"}</CmmButton>
    <CmmButton type="button" tone="secondary" disabled={busy || !selectedItem} onClick={() => onAction({ action: "revoke_item", itemCode: selectedItem })}>{en ? "Remove" : "Retirer"}</CmmButton>
    <CmmButton type="button" tone="important" disabled={busy || !quest} onClick={() => onAction({ action: "grant_all" })}>{en ? "Unlock all (Phase II)" : "Tout débloquer (Phase II)"}</CmmButton>
  </div>;
}

function KeysControl({ quest, keysInput, busy, locale, onKeysInput, onAction }: Pick<PanelControlsProps, "quest" | "keysInput" | "busy" | "locale" | "onKeysInput" | "onAction">) {
  const en = locale === "en";
  const validKeys = /^(?:0|[1-9]\d{0,2})$/.test(keysInput);
  return <div className="flex flex-wrap items-end gap-3">
    <label className="grid gap-1 text-sm">{en ? "Set keys (0–999)" : "Définir les clés (0–999)"}
      <input aria-label={en ? "Key balance" : "Solde de clés"} type="number" min="0" max="999" step="1" value={keysInput} disabled={busy || !quest} onChange={(event) => onKeysInput(event.target.value)} className="min-h-10 w-28 rounded-md border px-3" />
    </label>
    <CmmButton type="button" disabled={busy || !quest || !validKeys} onClick={() => onAction({ action: "set_keys", keysBalance: Number(keysInput) })}>{en ? "Set keys" : "Définir les clés"}</CmmButton>
  </div>;
}

function ResetControl({ quest, busy, confirmReset, locale, onAction, onConfirmReset }: Pick<PanelControlsProps, "quest" | "busy" | "confirmReset" | "locale" | "onAction" | "onConfirmReset">) {
  const en = locale === "en";
  return <div className="flex flex-wrap items-center gap-2">
    {confirmReset ? <>
      <span className="text-sm" role="alert">{en ? "Reset all quest test progress?" : "Réinitialiser tout l’état de test de quête ?"}</span>
      <CmmButton type="button" tone="critical" disabled={busy} onClick={() => onAction({ action: "reset_all" })}>{en ? "Confirm reset" : "Confirmer la réinitialisation"}</CmmButton>
      <CmmButton type="button" tone="secondary" disabled={busy} onClick={() => onConfirmReset(false)}>{en ? "Cancel" : "Annuler"}</CmmButton>
    </> : <CmmButton type="button" tone="critical" disabled={busy || !quest} onClick={() => onConfirmReset(true)}>{en ? "Reset all" : "Tout réinitialiser"}</CmmButton>}
  </div>;
}

function PanelControls(props: PanelControlsProps) {
  const { quest, busy, message, locale, onLoad } = props;
  const en = locale === "en";
  return <div id="quest-selftest-controls" className="space-y-3">
    {quest ? <QuestSummary quest={quest} locale={locale} /> : null}
    <ItemControls {...props} />
    <KeysControl {...props} />
    <div className="flex flex-wrap items-center gap-2">
      <ResetControl {...props} />
      {!quest && !busy ? <CmmButton type="button" tone="secondary" onClick={onLoad}>{en ? "Retry load" : "Recharger l’état"}</CmmButton> : null}
    </div>
    <p role="status" aria-live="polite" className="min-h-5 text-sm cmm-text-secondary">{busy ? (en ? "Working…" : "Traitement…") : message}</p>
  </div>;
}

export function QuestSelfTestPanel({ displayMode = "sobre", locale = "fr" }: Props) {
  const en = locale === "en";
  const compact = displayMode === "minimaliste";
  const [open, setOpen] = useState(false);
  const [quest, setQuest] = useState<QuestSummaryDTO | null>(null);
  const [selectedItem, setSelectedItem] = useState("");
  const [keysInput, setKeysInput] = useState("0");
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [message, setMessage] = useState("");

  async function loadQuest() {
    setBusy(true);
    setMessage("");
    try {
      const next = await readQuest(await fetch(QUEST_URL, { method: "GET", cache: "no-store" }));
      setQuest(next);
      setSelectedItem((current) => current || next.slots[0]?.itemCode || "");
      setKeysInput(String(next.keysBalance));
      setMessage(en ? "Quest state loaded." : "État de quête chargé.");
    } catch (error) {
      setMessage(errorMessage((error as { status?: number }).status, locale));
    } finally {
      setBusy(false);
    }
  }

  async function runAction(action: Action) {
    setBusy(true);
    setMessage("");
    setConfirmReset(false);
    try {
      const response = await fetch(SELF_TEST_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      const next = await readQuest(response);
      setQuest(next);
      setKeysInput(String(next.keysBalance));
      setMessage(en ? "Quest state updated." : "État de quête mis à jour.");
    } catch (error) {
      setMessage(errorMessage((error as { status?: number }).status, locale));
    } finally {
      setBusy(false);
    }
  }

  function togglePanel() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && !quest && !busy) void loadQuest();
  }

  return <CmmCard as="section" tone="violet" className="space-y-3" ariaLabel={en ? "Private quest self-test" : "Test privé de quête"}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="font-bold">{en ? "Quest self-test" : "Test privé de quête"}</h2>
        {!compact ? <p className="text-sm cmm-text-secondary">{en ? "Owner-only controls for the current test account." : "Commandes réservées au compte propriétaire pour l’état de test courant."}</p> : null}
      </div>
      <CmmButton type="button" tone="secondary" ariaExpanded={open} ariaControls="quest-selftest-controls" onClick={togglePanel}>{open ? (en ? "Close" : "Fermer") : (en ? "Open test tools" : "Ouvrir les outils de test")}</CmmButton>
    </div>
    {open ? <PanelControls quest={quest} selectedItem={selectedItem} keysInput={keysInput} busy={busy} confirmReset={confirmReset} message={message} locale={locale} onSelectItem={setSelectedItem} onKeysInput={setKeysInput} onAction={(action) => void runAction(action)} onConfirmReset={setConfirmReset} onLoad={() => void loadQuest()} /> : null}
  </CmmCard>;
}
