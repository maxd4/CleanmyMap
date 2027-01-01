"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { List } from "lucide-react";
import type { ActionMapItem } from"@/lib/actions/types";
import {
 mapItemDrawing,
 mapItemLocationLabel,
 mapItemObservedAt,
 mapItemType,
} from"@/lib/actions/data-contract";
import { getGeometryPresentation } from "@/lib/actions/geometry/geometry-presentation";
import { ACTION_COLOR_REASON_LABELS, classifyPollutionColor, resolveActionColorReason } from"@/components/actions/map-marker-categories";
import { useActionPollutionScoreReferences } from"./map/scores/action-pollution-score-references-context";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { CurrentPlaceStateMode } from "@/lib/actions/pollution/current-place-state";
import type { PollutionScoreDisplayMethod } from "./map/scores/pollution-score-scope";
import { ACTION_CONTEXT_PRESENTATIONS } from "@/lib/actions/action-context";

function formatDate(value: string | null): string {
 if (!value) return "Date inconnue";
 const parsed = new Date(value);
 if (Number.isNaN(parsed.getTime())) {
 return value;
 }
 return new Intl.DateTimeFormat("fr-FR", { dateStyle:"medium" }).format(
 parsed,
 );
}

type ActionsMapTableProps = {
  items: ActionMapItem[];
  compact?: boolean;
  selectedActionId?: string | null;
  onSelectAction?: (actionId: string) => void;
  scoreScope?: PollutionScoreScope;
  displayMode?: CurrentPlaceStateMode;
  scoreMethod?: PollutionScoreDisplayMethod;
  headerAction?: ReactNode;
  description?: string;
  dataLoading?: boolean;
  dataUnavailable?: boolean;
};

const ACTIONS_BATCH_SIZE = 4;

function observedAtTimestamp(value: string | null): number | null {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function compareObservedAt(left: ActionMapItem, right: ActionMapItem): number {
  const leftTimestamp = observedAtTimestamp(mapItemObservedAt(left));
  const rightTimestamp = observedAtTimestamp(mapItemObservedAt(right));
  if (leftTimestamp === null && rightTimestamp !== null) return 1;
  if (leftTimestamp !== null && rightTimestamp === null) return -1;
  if (leftTimestamp !== null && rightTimestamp !== null && leftTimestamp !== rightTimestamp) {
    return rightTimestamp - leftTimestamp;
  }
  return left.id.localeCompare(right.id);
}

const POLLUTION_CATEGORY_LABELS = {
  blue: "Premier seuil",
  orange: "Moyen",
  red: "Fort",
  violet: "Critique",
  black: "Extrême",
  green: "Lieu propre",
  unavailable: "Indisponible",
} as const;

function ActionsMapTableRow({
  item,
  selectedActionId,
  selectedRowRef,
  references,
  referencesLoading,
  scoreScope,
  displayMode,
  scoreMethod,
  onSelectAction,
}: {
  item: ActionMapItem;
  selectedActionId: string | null;
  selectedRowRef: React.RefObject<HTMLTableRowElement | null>;
  references: Parameters<typeof classifyPollutionColor>[1];
  referencesLoading: boolean;
  scoreScope: PollutionScoreScope;
  displayMode: CurrentPlaceStateMode;
  scoreMethod?: PollutionScoreDisplayMethod;
  onSelectAction?: (actionId: string) => void;
}) {
  const drawing = mapItemDrawing(item);
  const geometry = getGeometryPresentation(item);
  const resolutionOptions = { scoreScope, displayMode, scoreMethod, referencesLoading };
  const pollutionCategory = classifyPollutionColor(item, references, resolutionOptions);
  const colorReason = resolveActionColorReason(item, references, resolutionOptions);
  const contextPresentation = ACTION_CONTEXT_PRESENTATIONS[item.contract?.metadata.actionContext ?? "unknown"];
  return (
    <tr key={item.id} ref={selectedActionId === item.id ? selectedRowRef : null} className={["text-slate-700 transition-colors", selectedActionId === item.id ? "bg-sky-100 ring-1 ring-inset ring-sky-300/22" : "hover:bg-sky-100/70"].join(" ")}>
      <td className="cmm-data-table__nowrap">{formatDate(mapItemObservedAt(item))}</td>
            <td className="font-medium">{mapItemLocationLabel(item)}</td>
            <td><span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 cmm-text-caption font-bold text-slate-700" aria-label={`Contexte ${contextPresentation.label}`}>{contextPresentation.glyph}<span>{contextPresentation.label}</span></span></td>
            <td><span className="rounded-full bg-slate-100 px-2 py-0.5 cmm-text-caption font-bold uppercase tracking-wide text-slate-700">{mapItemType(item) === "clean_place" ? "lieu" : mapItemType(item) === "spot" ? "spot" : "action"}</span></td>
            <td>{drawing ? <span className={`cmm-text-caption font-semibold px-2 py-0.5 rounded-full border ${geometry.reality === "observed" || geometry.reality === "declared" ? "text-emerald-700 bg-emerald-50 border-emerald-100" : "text-amber-800 bg-amber-50 border-amber-100"}`}>{geometry.label}</span> : <span className="cmm-text-caption text-slate-500">Point discret</span>}</td>
            <td><span className="cmm-text-small font-medium text-slate-700">{colorReason ? ACTION_COLOR_REASON_LABELS[colorReason] : POLLUTION_CATEGORY_LABELS[pollutionCategory]}</span></td>
            <td className="cmm-data-table__end"><div className="flex justify-end gap-1"><span className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 cmm-text-caption font-bold text-emerald-800">{item.impact_level ?? "Indisponible"}</span><span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 cmm-text-caption font-bold text-slate-700">{item.quality_grade ?? "Non évalué"}</span></div></td>
            <td className="cmm-data-table__end">{onSelectAction ? <button type="button" onClick={() => onSelectAction(item.id)} className="rounded-xl border border-sky-200/80 bg-sky-100 px-3 py-2 cmm-text-small font-semibold text-slate-950 transition hover:border-sky-300 hover:bg-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" aria-label={`Ouvrir le détail de ${mapItemLocationLabel(item)}`}>Ouvrir</button> : null}</td>
    </tr>
  );
}

function ActionsMapTableBody({
  items,
  selectedActionId,
  selectedRowRef,
  references,
  referencesLoading,
  scoreScope,
  displayMode,
  scoreMethod,
  onSelectAction,
}: {
  items: ActionMapItem[];
  selectedActionId: string | null;
  selectedRowRef: React.RefObject<HTMLTableRowElement | null>;
  references: Parameters<typeof classifyPollutionColor>[1];
  referencesLoading: boolean;
  scoreScope: PollutionScoreScope;
  displayMode: CurrentPlaceStateMode;
  scoreMethod?: PollutionScoreDisplayMethod;
  onSelectAction?: (actionId: string) => void;
}) {
  return <tbody>{items.map((item) => <ActionsMapTableRow key={item.id} item={item} selectedActionId={selectedActionId} selectedRowRef={selectedRowRef} references={references} referencesLoading={referencesLoading} scoreScope={scoreScope} displayMode={displayMode} scoreMethod={scoreMethod} onSelectAction={onSelectAction} />)}</tbody>;
}

function HiddenActionsJournal({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="cmm-surface-muted rounded-xl px-4 py-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div><p className="cmm-text-small font-semibold text-slate-950">Historique replié</p><p className="mt-1 cmm-text-small text-slate-700">Ouvrez les quatre éléments les plus récents.</p></div>
        <CmmButton type="button" tone="secondary" onClick={onOpen} className="gap-2"><List size={16} aria-hidden="true" />Ouvrir le journal</CmmButton>
      </div>
    </div>
  );
}

function ActionsMapTableFooter({
  visibleCount,
  totalCount,
  hasMore,
  isSelectionPinned,
  onShowMore,
  onHide,
}: {
  visibleCount: number;
  totalCount: number;
  hasMore: boolean;
  isSelectionPinned: boolean;
  onShowMore: () => void;
  onHide: () => void;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="cmm-text-caption text-slate-700">{visibleCount} action{visibleCount > 1 ? "s" : ""} sur {totalCount}</p>
      <div className="flex flex-wrap gap-2">
        {hasMore ? <button type="button" onClick={onShowMore} className="rounded-2xl border border-sky-200/80 bg-sky-100 px-4 py-2 cmm-text-small font-semibold text-slate-950 transition hover:border-sky-300 hover:bg-sky-200">Afficher plus</button> : null}
        {isSelectionPinned ? <span className="inline-flex items-center rounded-2xl border border-sky-200/80 bg-white px-4 py-2 cmm-text-small font-semibold text-slate-700">Sélection active</span> : <button type="button" onClick={onHide} className="rounded-2xl border border-sky-200/80 bg-sky-100 px-4 py-2 cmm-text-small font-semibold text-slate-950 transition hover:border-sky-300 hover:bg-sky-200">Masquer le journal</button>}
      </div>
    </div>
  );
}

type ActionsMapTableContentProps = {
  orderedItems: ActionMapItem[];
  visibleItems: ActionMapItem[];
  compact: boolean;
  hasData: boolean;
  isVisible: boolean;
  isSelectionPinned: boolean;
  hasMore: boolean;
  dataLoading: boolean;
  dataUnavailable: boolean;
  selectedActionId: string | null;
  selectedRowRef: React.RefObject<HTMLTableRowElement | null>;
  references: Parameters<typeof classifyPollutionColor>[1];
  referencesLoading: boolean;
  scoreScope: PollutionScoreScope;
  displayMode: CurrentPlaceStateMode;
  scoreMethod?: PollutionScoreDisplayMethod;
  onSelectAction?: (actionId: string) => void;
  onOpen: () => void;
  onShowMore: () => void;
  onHide: () => void;
};

function ActionsMapTableContent(props: ActionsMapTableContentProps) {
  if (!props.hasData) {
    return (
      <p role="status" className="cmm-text-small text-[var(--text-secondary)]">
        {props.dataUnavailable ? "Journal indisponible." : props.dataLoading ? "Chargement du journal…" : "Aucun élément dans cette vue."}
      </p>
    );
  }

  if (!props.isVisible) return <HiddenActionsJournal onOpen={props.onOpen} />;

  return (
    <>
      <div className={props.compact ? "cmm-data-table-wrap max-h-[30rem] overflow-auto" : "cmm-data-table-wrap"}>
        <table className="cmm-data-table cmm-text-small" data-density={props.compact ? "compact" : undefined}>
          <caption className="sr-only">Journal des actions filtrées. Utilise le bouton d&apos;action de chaque ligne pour ouvrir la carte sur cette action.</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Lieu</th>
              <th scope="col">Contexte</th>
              <th scope="col">Type</th>
              <th scope="col">Tracé</th>
              <th scope="col">Lecture</th>
              <th scope="col" className="cmm-data-table__end">Impact / Qualité</th>
              <th scope="col" className="cmm-data-table__end">Action</th>
            </tr>
          </thead>
          <ActionsMapTableBody items={props.visibleItems} selectedActionId={props.selectedActionId} selectedRowRef={props.selectedRowRef} references={props.references} referencesLoading={props.referencesLoading} scoreScope={props.scoreScope} displayMode={props.displayMode} scoreMethod={props.scoreMethod} onSelectAction={props.onSelectAction} />
        </table>
      </div>
      <ActionsMapTableFooter
        visibleCount={props.visibleItems.length}
        totalCount={props.orderedItems.length}
        hasMore={props.hasMore}
        isSelectionPinned={props.isSelectionPinned}
        onShowMore={props.onShowMore}
        onHide={props.onHide}
      />
    </>
  );
}

export function ActionsMapTable({
  items,
  compact = false,
  selectedActionId = null,
  onSelectAction,
  scoreScope = "global",
  displayMode = "observed",
  scoreMethod,
  headerAction,
  description,
  dataLoading = false,
  dataUnavailable = false,
}: ActionsMapTableProps) {
  const [isManuallyVisible, setIsManuallyVisible] = useState(false);
  const [visibleCount, setVisibleCount] = useState(ACTIONS_BATCH_SIZE);
  const selectedRowRef = useRef<HTMLTableRowElement | null>(null);
  const { references, isLoading: referencesPending } = useActionPollutionScoreReferences();
  const referencesLoading = referencesPending && !references;

 const orderedItems = useMemo(
    () => [...items].sort(compareObservedAt),
 [items],
 );

  const selectedIndex = selectedActionId
    ? orderedItems.findIndex((item) => item.id === selectedActionId)
    : -1;
  const isSelectionPinned = selectedActionId !== null;
  const isVisible = isManuallyVisible || isSelectionPinned;
  const effectiveVisibleCount =
    selectedIndex >= 0 ? Math.max(visibleCount, selectedIndex + 1) : visibleCount;
  const visibleItems = orderedItems.slice(0, effectiveVisibleCount);
  const hasMore = effectiveVisibleCount < orderedItems.length;

  useEffect(() => {
    if (!isVisible || !selectedActionId) {
      return;
    }

    selectedRowRef.current?.scrollIntoView({
      block: "center",
      behavior:
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
    });
  }, [effectiveVisibleCount, isVisible, selectedActionId]);

  const hasData = items.length > 0 && !dataLoading && !dataUnavailable;

  return (
    <CmmCard as="section" ariaLabel="Journal des actions" size={compact ? "sm" : "md"} className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="actions-map-table-title" className="text-lg font-semibold text-[var(--text-primary)]">Journal des actions</h2>
          {description ? <p className="cmm-text-small text-[var(--text-secondary)]">{description}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!dataLoading && !dataUnavailable ? <span className="cmm-surface-muted rounded-full px-2.5 py-1 cmm-text-caption font-medium" aria-label={`${items.length} points dans le journal`}>{items.length} points</span> : null}
          {headerAction}
        </div>
      </div>
      <ActionsMapTableContent
        orderedItems={orderedItems}
        visibleItems={visibleItems}
        compact={compact}
        hasData={hasData}
        isVisible={isVisible}
        isSelectionPinned={isSelectionPinned}
        hasMore={hasMore}
        dataLoading={dataLoading}
        dataUnavailable={dataUnavailable}
        selectedActionId={selectedActionId}
        selectedRowRef={selectedRowRef}
        references={references}
        referencesLoading={referencesLoading}
        scoreScope={scoreScope}
        displayMode={displayMode}
        scoreMethod={scoreMethod}
        onSelectAction={onSelectAction}
        onOpen={() => { setIsManuallyVisible(true); setVisibleCount(ACTIONS_BATCH_SIZE); }}
        onShowMore={() => setVisibleCount((current) => Math.min(current + ACTIONS_BATCH_SIZE, orderedItems.length))}
        onHide={() => { setIsManuallyVisible(false); setVisibleCount(ACTIONS_BATCH_SIZE); }}
      />
 </CmmCard>
 );
}
