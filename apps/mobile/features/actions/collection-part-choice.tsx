import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { loadMobileCollectionView, saveMobileCollectionDecision, type MobileCollectionDecision, type MobileCollectionView } from "./collection-distribution";

export function MobileCollectionPartChoice({ actionId }: { actionId: string }) {
  const [view, setView] = useState<MobileCollectionView | null>(null);
  const [decision, setDecision] = useState<MobileCollectionDecision>("collective");
  const [organization, setOrganization] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [request, setRequest] = useState<string | null>(null);
  function accept(next: MobileCollectionView) {
    setView(next); setDecision(next.decision); setOrganization(next.organizationId ?? ""); setRequest(null);
  }
  async function load() {
    setBusy(true); setError("");
    try { accept(await loadMobileCollectionView(actionId)); }
    catch { setError("Attribution indisponible."); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!view) return;
    setBusy(true); setError("");
    try {
      const { randomUUID } = await import("expo-crypto");
      const requestId = request ?? randomUUID();
      setRequest(requestId);
      accept(await saveMobileCollectionDecision(actionId, { requestId, sourceRevision: view.sourceRevision,
      expectedRevision: view.expectedRevision, decision, organizationId: decision === "organization" ? organization : null })); }
    catch { setError("Choix non confirmé. Rechargez la participation si elle a changé."); }
    finally { setBusy(false); }
  }
  function chooseDecision(value: MobileCollectionDecision) { setRequest(null); setDecision(value); }
  function chooseOrganization(value: string) { setRequest(null); setOrganization(value); }
  const button = (label: string, selected: boolean, action: () => void) => <TouchableOpacity key={label}
    accessibilityRole="button" accessibilityState={{ selected, disabled: busy }} disabled={busy}
    onPress={action} style={{ padding: 8, borderWidth: 1, borderColor: selected ? "#059669" : "#cbd5e1", borderRadius: 8 }}>
    <Text>{label}</Text></TouchableOpacity>;
  return <View style={{ gap: 8, paddingVertical: 8 }}>
    <Text accessibilityRole="header">Attribution de ma part</Text>
    {!view ? button("Consulter ma part", false, () => { void load(); }) : <>
      <Text>Déchets {view.wasteKg === null ? "NA" : `${view.wasteKg} kg`} ({qualification(view.wasteKind)}) · Mégots {view.butts ?? "NA"} ({qualification(view.buttsKind)})</Text>
      {([["collective", "Maintenir dans le collectif"], ["personal", "Récupérer pour mon compte"], ["organization", "Apporter à une structure"]] as const)
        .map(([value, label]) => button(label, decision === value, () => chooseDecision(value)))}
      {decision === "organization" && view.options.map(option => button(option.name ?? option.id, organization === option.id,
        () => chooseOrganization(option.id)))}
      {(decision !== "organization" || organization) && button("Confirmer mon choix", false, () => { void save(); })}
    </>}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
  </View>;
}
function qualification(kind: "individual" | "quote_part" | null) { return kind === "individual" ? "mesure individuelle" : kind === "quote_part" ? "quote-part estimée" : "NA"; }
