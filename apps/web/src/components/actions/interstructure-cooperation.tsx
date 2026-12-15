"use client";
import { useState } from "react";
import { BadgeEmblem } from "@/components/gamification/badge-emblem";
import { interstructureRecognitionText } from "@/lib/environmental-impact-estimator/environmental-goal-recognition";

export function InterstructureCooperation({ actionId, fr }: { actionId: string; fr: boolean }) {
  const [state, setState] = useState<"idle" | "loading" | "earned" | "none" | "error">("idle");
  const text = interstructureRecognitionText(fr ? "fr" : "en");
  async function load() {
    setState("loading");
    try {
      const response = await fetch(`/api/gamification/interstructure-cooperation/${encodeURIComponent(actionId)}`, { cache: "no-store" });
      if (!response.ok) throw Error();
      const data: unknown = await response.json();
      if (!data || typeof data !== "object" || !("recognition" in data)) throw Error();
      setState(data.recognition === "interstructure_cooperation" ? "earned" : "none");
    } catch { setState("error"); }
  }
  return <details onToggle={event => { if (event.currentTarget.open && state !== "loading") void load(); }}>
    <summary>{fr ? "Reconnaissance collective" : "Collective recognition"}</summary>
    {state === "loading" && <p role="status">{fr ? "Chargement…" : "Loading…"}</p>}
    {state === "earned" && <div><BadgeEmblem missionId="interstructure_cooperation" label={text.title} acquired compact />
      <strong>{text.title}</strong><p>{text.description}</p>
      <p>{fr ? "Provenance · structures contributives de l’action validée · sans XP" : "Source · contributing structures of the validated action · no XP"}</p></div>}
    {state === "none" && <p>{fr ? "Aucune reconnaissance admissible publiée." : "No eligible recognition published."}</p>}
    {state === "error" && <p role="status">{fr ? "Reconnaissance publique indisponible." : "Public recognition unavailable."}</p>}
  </details>;
}
