import { PublicCleanlinessOrgChart } from "./public-cleanliness-org-chart";
import { PublicCleanlinessListTree } from "./public-cleanliness-list-tree";
import { cn } from "@/lib/utils";
import type { PublicCleanlinessFilters, PublicCleanlinessOrganizationNode, PublicCleanlinessOrganizationRelation } from "@/lib/partners/public-cleanliness-organization";

type Text = {
  tree: string; zoom: string; zoomOut: string; zoomReset: string; zoomIn: string;
  expand: string; collapse: string; standalone: string; levels: string; noResults: string;
  levelNext: string; noLevelChildren: string; explore: string;
  assignment: { confirmed: string; historical: string; unknown: string };
};

export function PublicCleanlinessTreePanel({
  fr, text, needRoute, highlightNeed, viewMode, zoom, administrativeRoots,
  standaloneRoots, standaloneRootIds, selectedPath, selected, filters, childrenById,
  nodeById, relations, includedIds, collapsed, isSearching, displayName, kindLabel,
  statusLabel, highlightedIds, onHighlightToggle, onViewModeChange, onZoomChange,
  onSelectTreeNode, onToggleCollapse, onSelectRelation,
}: {
  fr: boolean;
  text: Text;
  needRoute: boolean;
  highlightNeed: boolean;
  viewMode: "chart" | "list";
  zoom: number;
  administrativeRoots: PublicCleanlinessOrganizationNode[];
  standaloneRoots: PublicCleanlinessOrganizationNode[];
  standaloneRootIds: Set<string>;
  selectedPath: PublicCleanlinessOrganizationNode[];
  selected: PublicCleanlinessOrganizationNode | null;
  filters: PublicCleanlinessFilters;
  childrenById: Map<string, string[]>;
  nodeById: Map<string, PublicCleanlinessOrganizationNode>;
  relations: readonly PublicCleanlinessOrganizationRelation[];
  includedIds: Set<string>;
  collapsed: Record<string, boolean>;
  isSearching: boolean;
  displayName: (node: PublicCleanlinessOrganizationNode) => string;
  kindLabel: (kind: PublicCleanlinessOrganizationNode["kind"]) => string;
  statusLabel: (status: PublicCleanlinessOrganizationNode["assignment"]) => string;
  highlightedIds?: Set<string>;
  onHighlightToggle: () => void;
  onViewModeChange: (mode: "chart" | "list") => void;
  onZoomChange: (zoom: number) => void;
  onSelectTreeNode: (id: string) => void;
  onToggleCollapse: (id: string, value: boolean) => void;
  onSelectRelation: (id: string) => void;
}) {
  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-[var(--cmm-surface-border)] p-3 md:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-black cmm-text-primary">{text.tree}</h3>
          {needRoute ? <button type="button" aria-pressed={highlightNeed} className="rounded-lg border px-2 py-1 text-xs cmm-text-primary" onClick={onHighlightToggle}>{fr ? "Mettre en évidence les interlocuteurs du besoin" : "Highlight contacts for this need"}</button> : null}
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label={fr ? "Mode d'affichage de l'organigramme" : "Organization chart view mode"} className="flex items-center gap-1 rounded-xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] p-1">
              <button
                type="button"
                aria-pressed={viewMode === "chart"}
                onClick={() => onViewModeChange("chart")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold",
                  viewMode === "chart" ? "bg-violet-500/20 cmm-text-primary" : "cmm-text-secondary",
                )}
              >
                {fr ? "Organigramme" : "Org chart"}
              </button>
              <button type="button" aria-pressed={viewMode === "list"} onClick={() => onViewModeChange("list")} className={cn("rounded-lg px-3 py-1.5 text-xs font-semibold", viewMode === "list" ? "bg-violet-500/20 cmm-text-primary" : "cmm-text-secondary")}>{fr ? "Liste" : "List"}</button>
            </div>
            <div role="group" aria-label={text.zoom} className="flex items-center gap-2">
              <button type="button" aria-label={text.zoomOut} onClick={() => onZoomChange(Math.max(viewMode === "chart" ? 0.2 : 0.7, Math.round((zoom - 0.1) * 10) / 10))} className="rounded-lg border border-[var(--cmm-surface-border)] px-3 py-2 text-sm cmm-text-primary">−</button>
              <button type="button" aria-label={text.zoomReset} onClick={() => onZoomChange(1)} className="min-w-16 rounded-lg border border-[var(--cmm-surface-border)] px-3 py-2 text-xs font-bold cmm-text-primary">{Math.round(zoom * 100)}%</button>
              <button type="button" aria-label={text.zoomIn} onClick={() => onZoomChange(Math.min(viewMode === "chart" ? 60 : 1.4, Math.round((zoom + 0.1) * 10) / 10))} className="rounded-lg border border-[var(--cmm-surface-border)] px-3 py-2 text-sm cmm-text-primary">+</button>
            </div>
          </div>
        </div>
        {administrativeRoots.length ? <div className="space-y-3">
          {viewMode === "chart" ? <PublicCleanlinessOrgChart
            fr={fr} administrativeRoots={administrativeRoots} childrenById={childrenById}
            nodeById={nodeById} relations={relations} includedIds={includedIds}
            selectedId={selected?.id ?? null} collapsed={collapsed} isSearching={isSearching}
            zoom={zoom} treeLabel={text.tree} expandLabel={text.expand} collapseLabel={text.collapse}
            fitLabel={fr ? "Cadrer" : "Fit"}
            legendLabels={{ confirmed: text.assignment.confirmed, historical: text.assignment.historical, unknown: text.assignment.unknown, nonHierarchyNote: fr ? "Les autres relations ne constituent pas des rattachements" : "Other links are not reporting lines" }}
            displayName={displayName} kindLabel={kindLabel} statusLabel={statusLabel}
            statusStyle={STATUS_STYLE} onSelect={onSelectTreeNode}
            onToggleCollapse={onToggleCollapse} onResetView={() => onZoomChange(1)}
            onZoomChange={onZoomChange} highlightedIds={highlightedIds} onSelectRelation={onSelectRelation}
          /> : <div className="max-h-[38rem] overflow-auto">
            <div className="min-w-0" style={{ fontSize: `${zoom}rem` }}>
              <PublicCleanlinessListTree
                roots={administrativeRoots}
                nodeById={nodeById}
                childrenById={childrenById}
                includedIds={includedIds}
                collapsed={collapsed}
                isSearching={isSearching}
                selected={selected}
                displayName={displayName}
                kindLabel={kindLabel}
                statusLabel={statusLabel}
                expandLabel={text.expand}
                collapseLabel={text.collapse}
                onSelect={onSelectTreeNode}
                onToggleCollapse={onToggleCollapse}
              />
            </div>
          </div>}
          {viewMode === "list" && standaloneRoots.length ? <details className="rounded-xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] p-2" open={Boolean(filters.query.trim()) || Boolean(selectedPath[0] && standaloneRootIds.has(selectedPath[0].id))}>
            <summary className="cursor-pointer text-sm font-semibold cmm-text-info">{text.standalone} ({standaloneRoots.length})</summary>
            <PublicCleanlinessListTree
              roots={standaloneRoots}
              nodeById={nodeById}
              childrenById={childrenById}
              includedIds={includedIds}
              collapsed={collapsed}
              isSearching={isSearching}
              selected={selected}
              displayName={displayName}
              kindLabel={kindLabel}
              statusLabel={statusLabel}
              expandLabel={text.expand}
              collapseLabel={text.collapse}
              onSelect={onSelectTreeNode}
              onToggleCollapse={onToggleCollapse}
            />
          </details> : null}
        </div> : <p role="status" className="p-5 text-sm cmm-text-primary">{text.noResults}</p>}
      </div>
      <section aria-label={text.levels} className="rounded-2xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] p-4">
        <h3 className="text-sm font-black cmm-text-primary">{text.levels}</h3>
        {selectedPath.length ? (
          <nav aria-label={text.levels} className="mt-3 flex flex-wrap items-center gap-2">
            {selectedPath.map((node, index) => (
              <span key={node.id} className="flex items-center gap-2">
                {index > 0 ? <span aria-hidden="true" className="cmm-text-secondary">›</span> : null}
                <button
                  type="button"
                  aria-current={index === selectedPath.length - 1 ? "location" : undefined}
                  onClick={() => onSelectTreeNode(node.id)}
                  className="rounded-lg border border-[var(--cmm-surface-border)] px-3 py-2 text-left text-xs font-bold cmm-text-primary hover:bg-violet-500/10"
                >
                  {displayName(node)}
                </button>
              </span>
            ))}
          </nav>
        ) : <p className="mt-3 text-xs cmm-text-secondary">{text.noResults}</p>}
        <h4 className="mt-4 text-xs font-bold uppercase tracking-wide cmm-text-secondary">{text.levelNext}</h4>
        {selected ? <NextLevelChoices selected={selected} text={text} nodeById={nodeById} childrenById={childrenById} includedIds={includedIds} displayName={displayName} statusLabel={statusLabel} onSelect={onSelectTreeNode} /> : null}
      </section>
    </>
  );
}

function NextLevelChoices({ selected, text, nodeById, childrenById, includedIds, displayName, statusLabel, onSelect }: {
  selected: PublicCleanlinessOrganizationNode;
  text: Text;
  nodeById: Map<string, PublicCleanlinessOrganizationNode>;
  childrenById: Map<string, string[]>;
  includedIds: Set<string>;
  displayName: (node: PublicCleanlinessOrganizationNode) => string;
  statusLabel: (status: PublicCleanlinessOrganizationNode["assignment"]) => string;
  onSelect: (id: string) => void;
}) {
  const nextLevelNodes = (childrenById.get(selected.id) ?? []).filter(id => includedIds.has(id)).map(id => nodeById.get(id)).filter((node): node is PublicCleanlinessOrganizationNode => Boolean(node));
  return nextLevelNodes.length ? (
    <ul className="mt-2 flex flex-wrap gap-2">
      {nextLevelNodes.map((node) => (
        <li key={node.id}>
          <button
            type="button"
            onClick={() => onSelect(node.id)}
            className="rounded-xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background)] px-3 py-2 text-left text-xs font-semibold cmm-text-primary hover:border-violet-500/40"
          >
            {text.explore}: {displayName(node)}
            <span className={cn("ml-1 inline-block rounded-full border px-2 py-0.5", STATUS_STYLE[node.assignment])}>
              {statusLabel(node.assignment)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  ) : <p className="mt-2 text-xs cmm-text-secondary">{text.noLevelChildren}</p>;
}

const STATUS_STYLE = {
  confirmed: "border-emerald-500/30 bg-emerald-500/10 cmm-text-success",
  historical: "border-amber-500/30 bg-amber-500/10 cmm-text-warning",
  unknown: "border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] cmm-text-secondary",
} as const;
