"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDownToLine, ArrowUpToLine, ChevronsDown, ChevronsUp } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import type { NavigationBlockId, NavigationSpace } from "@/lib/navigation";
import { MethodologyRouteFoundation } from "./methodologie-route-foundations";

export type MethodologyContentRegistry = Partial<Record<string, ReactNode>>;
type Locale = "fr" | "en";
type OpenRoutes = Record<string, boolean>;

export function setMethodologySpaceOpen(previous: OpenRoutes, space: NavigationSpace, open: boolean): OpenRoutes {
  return { ...previous, ...Object.fromEntries(space.items.map((item) => [item.routeId, open])) };
}

function MethodologyCommands({ space, locale, count, onExpand, onCollapse, onTop, onBottom }: {
  space: NavigationSpace; locale: Locale; count: number;
  onExpand: () => void; onCollapse: () => void; onTop: () => void; onBottom: () => void;
}) {
  const fr = locale === "fr";
  return (
    <div className="methodology-page__commands sticky z-30" role="group" aria-label={fr ? "Commandes de l’onglet actif" : "Active tab controls"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="cmm-text-small font-semibold cmm-text-primary">{space.label[locale]}</p>
        <p className="cmm-text-caption cmm-text-secondary" aria-live="polite">{count}/{space.items.length} {fr ? "rubriques ouvertes" : "sections open"}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <CmmButton tone="secondary" size="sm" onClick={onExpand} className="min-h-11 justify-center"><ChevronsDown size={16} aria-hidden="true" />{fr ? "Tout ouvrir" : "Open all"}</CmmButton>
        <CmmButton tone="secondary" size="sm" onClick={onCollapse} className="min-h-11 justify-center"><ChevronsUp size={16} aria-hidden="true" />{fr ? "Tout fermer" : "Close all"}</CmmButton>
        <CmmButton tone="secondary" size="sm" onClick={onTop} className="min-h-11 justify-center"><ArrowUpToLine size={16} aria-hidden="true" />{fr ? "Aller en haut" : "Go to top"}</CmmButton>
        <CmmButton tone="secondary" size="sm" onClick={onBottom} className="min-h-11 justify-center"><ArrowDownToLine size={16} aria-hidden="true" />{fr ? "Aller en bas" : "Go to bottom"}</CmmButton>
      </div>
    </div>
  );
}

function decodeHash(): string | null {
  try { return decodeURIComponent(window.location.hash.slice(1)) || null; }
  catch { return null; }
}

export function MethodologyNavigationDocumentation({ spaces, locale, contentByRouteId }: {
  spaces: NavigationSpace[];
  locale: Locale;
  contentByRouteId: MethodologyContentRegistry;
}) {
  const [activeId, setActiveId] = useState<NavigationBlockId>("visualize");
  const [openRoutes, setOpenRoutes] = useState<OpenRoutes>({});
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const active = spaces.find((space) => space.id === activeId) ?? spaces[0];
  const fr = locale === "fr";

  useEffect(() => {
    function revealHash() {
      const id = decodeHash();
      const target = id ? document.getElementById(id) : null;
      if (!id || !target || !rootRef.current?.contains(target)) return;
      const route = target.closest<HTMLElement>("[data-methodology-route-id]");
      const spaceId = target.closest<HTMLElement>("[data-methodology-space-id]")?.dataset.methodologySpaceId;
      const space = spaces.find((item) => item.id === spaceId);
      if (!space) return;
      setActiveId(space.id);
      const routeId = route?.dataset.methodologyRouteId;
      if (routeId) setOpenRoutes((previous) => ({ ...previous, [routeId]: true }));
      setPendingAnchor(id);
    }
    revealHash();
    window.addEventListener("hashchange", revealHash);
    return () => window.removeEventListener("hashchange", revealHash);
  }, [spaces]);

  useEffect(() => {
    function updateCookieState() {
      const visible = Boolean(document.querySelector("[data-cmm-cookie-consent-banner]"));
      if (rootRef.current) rootRef.current.dataset.cookieConsentVisible = String(visible);
    }
    const mutationObserver = new MutationObserver(updateCookieState);
    mutationObserver.observe(document.body, { childList: true, subtree: true });
    updateCookieState();
    return () => {
      mutationObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!pendingAnchor) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(pendingAnchor);
      if (target && rootRef.current?.contains(target)) {
        // Existing nested disclosures may contain the linked heading.
        let parent = target.parentElement;
        while (parent && parent !== rootRef.current) {
          if (parent instanceof HTMLDetailsElement) parent.open = true;
          parent = parent.parentElement;
        }
        target.scrollIntoView({ block: "start", behavior: "auto" });
      }
      setPendingAnchor(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingAnchor, active?.id]);

  if (!active) return null;

  function selectTab(id: NavigationBlockId) {
    setActiveId(id);
    setPendingAnchor(null);
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "ArrowRight") next = (index + 1) % spaces.length;
    else if (event.key === "ArrowLeft") next = (index + spaces.length - 1) % spaces.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = spaces.length - 1;
    else return;
    event.preventDefault();
    const id = spaces[next].id;
    selectTab(id);
    document.getElementById(`methodology-tab-${id}`)?.focus();
  }

  return (
    <div ref={rootRef} data-testid="methodology-navigation-documentation" data-methodology-display-mode="exhaustif" className="methodology-page__navigation space-y-4">
      <div ref={topRef} className="scroll-mt-28 space-y-3">
        <div role="tablist" aria-label={fr ? "Familles méthodologiques" : "Methodology families"} className={tabStripClassName("family", "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5")}>
          {spaces.map((space, index) => (
            <button type="button" role="tab" key={space.id}
              id={`methodology-tab-${space.id}`} aria-controls={`methodology-panel-${space.id}`}
              aria-selected={active.id === space.id} tabIndex={active.id === space.id ? 0 : -1}
              onClick={() => selectTab(space.id)} onKeyDown={(event) => handleTabKey(event, index)}
              className={tabItemClassName("family", active.id === space.id)}>
              <span className="min-w-0 break-words">{space.label[locale]}</span>
            </button>
          ))}
        </div>
        <p className="cmm-text-small cmm-text-secondary">{fr ? "Ouvrez une rubrique pour consulter ses données, ses méthodes, ses sources et ses limites." : "Open a section to explore its data, methods, sources and limitations."}</p>
      </div>
      {spaces.map((space) => (
        <section key={space.id} id={`methodology-panel-${space.id}`} role="tabpanel" aria-labelledby={`methodology-tab-${space.id}`} hidden={active.id !== space.id} data-methodology-space-id={space.id} className="methodology-page__space space-y-4 rounded-2xl p-4 sm:p-6 lg:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold cmm-text-primary">{space.label[locale]}</h2>
            <p className="cmm-text-small cmm-text-secondary">{space.items.length} {fr ? "rubriques" : "sections"}</p>
          </div>
          <div className="space-y-3">
            {space.items.map((item) => {
              const content = contentByRouteId[item.routeId];
              return (
                <div key={item.routeId} id={`methodology-route-${item.routeId}`} data-methodology-route-id={item.routeId} data-methodology-content="present">
                  <CmmDisclosure summary={item.label[locale]} open={Boolean(openRoutes[item.routeId])}
                    onToggle={(open) => setOpenRoutes((previous) => Boolean(previous[item.routeId]) === open ? previous : { ...previous, [item.routeId]: open })}
                    tone="rose" size="lg" className="methodology-page__disclosure">
                    {(!content || item.routeId === "new") ? <MethodologyRouteFoundation item={item} locale={locale} /> : null}
                    {content}
                  </CmmDisclosure>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <div ref={bottomRef} aria-hidden="true" className="methodology-page__bottom-anchor" />
      <MethodologyCommands space={active} locale={locale} count={active.items.filter((item) => openRoutes[item.routeId]).length}
        onExpand={() => setOpenRoutes((previous) => setMethodologySpaceOpen(previous, active, true))}
        onCollapse={() => setOpenRoutes((previous) => setMethodologySpaceOpen(previous, active, false))}
        onTop={() => topRef.current?.scrollIntoView({ block: "start", behavior: "auto" })}
        onBottom={() => bottomRef.current?.scrollIntoView({ block: "end", behavior: "auto" })} />
    </div>
  );
}
