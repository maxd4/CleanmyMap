"use client";
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";

type Tab = { id: string; label: string; content: ReactNode };
/** Controlled by this strip; panels remain mounted so changing method cannot erase input. */
export function PersonalAiMethodTabStrip({ tabs, label, activateOnQuickEdit }: { tabs: readonly Tab[]; label: string; activateOnQuickEdit?: string }) {
  const baseId = useId();
  const [selected, setSelected] = useState(tabs[0]?.id ?? "");
  useEffect(() => {
    if (!activateOnQuickEdit) return;
    const activate = () => setSelected(activateOnQuickEdit);
    window.addEventListener("personal-ai-edit-chat-scenario", activate);
    return () => window.removeEventListener("personal-ai-edit-chat-scenario", activate);
  }, [activateOnQuickEdit]);
  const active = tabs.some(tab => tab.id === selected) ? selected : tabs[0]?.id;
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index + tabs.length - 1) % tabs.length
      : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
    if (next === null) return;
    const tab = tabs[next];
    if (!tab) return;
    event.preventDefault(); setSelected(tab.id);
    document.getElementById(`${baseId}-tab-${tab.id}`)?.focus();
  }
  return <div className="space-y-3 min-w-0">
    <div role="tablist" aria-label={label} className={tabStripClassName("family", tabs.length > 2 ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "grid-cols-2")}>
      {tabs.map((tab, index) => <button key={tab.id} id={`${baseId}-tab-${tab.id}`} type="button" role="tab" aria-selected={active === tab.id} aria-controls={`${baseId}-panel-${tab.id}`} tabIndex={active === tab.id ? 0 : -1} className={tabItemClassName("family", active === tab.id)} onClick={() => setSelected(tab.id)} onKeyDown={event => keyboard(event, index)}>{tab.label}</button>)}
    </div>
    {tabs.map(tab => <div key={tab.id} id={`${baseId}-panel-${tab.id}`} role="tabpanel" aria-labelledby={`${baseId}-tab-${tab.id}`} hidden={active !== tab.id} tabIndex={0} className="min-w-0 focus-visible:outline focus-visible:outline-2">{tab.content}</div>)}
  </div>;
}
