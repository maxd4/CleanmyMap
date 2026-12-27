import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { PublicCleanlinessOrganizationNode } from "@/lib/partners/public-cleanliness-organization";

export function PublicCleanlinessListTree({ roots, nodeById, childrenById, includedIds, collapsed, isSearching, selected, displayName, kindLabel, statusLabel, expandLabel, collapseLabel, onSelect, onToggleCollapse }: {
  roots: PublicCleanlinessOrganizationNode[];
  nodeById: Map<string, PublicCleanlinessOrganizationNode>;
  childrenById: Map<string, string[]>;
  includedIds: Set<string>;
  collapsed: Record<string, boolean>;
  isSearching: boolean;
  selected: PublicCleanlinessOrganizationNode | null;
  displayName: (node: PublicCleanlinessOrganizationNode) => string;
  kindLabel: (kind: PublicCleanlinessOrganizationNode["kind"]) => string;
  statusLabel: (status: PublicCleanlinessOrganizationNode["assignment"]) => string;
  expandLabel: string;
  collapseLabel: string;
  onSelect: (id: string) => void;
  onToggleCollapse: (id: string, value: boolean) => void;
}) {
  const renderNode = (node: PublicCleanlinessOrganizationNode, depth: number): ReactNode => {
    const children = (childrenById.get(node.id) ?? []).filter(id => includedIds.has(id)).map(id => nodeById.get(id)).filter((value): value is PublicCleanlinessOrganizationNode => Boolean(value));
    const isCollapsed = !isSearching && (collapsed[node.id] ?? false);
    return <li key={node.id}>
      <div className="flex items-start gap-2" style={{ marginInlineStart: `${Math.min(depth, 4) * 0.5}rem` }}>
        {children.length > 0 && !isSearching ? (
          <button
            type="button"
            aria-label={`${isCollapsed ? expandLabel : collapseLabel} ${displayName(node)}`}
            aria-expanded={!isCollapsed}
            aria-controls={`org-children-${node.id}`}
            onClick={() => onToggleCollapse(node.id, !isCollapsed)}
            className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--cmm-surface-border)] cmm-text-primary hover:bg-violet-500/10"
          >
            {isCollapsed ? "+" : "−"}
          </button>
        ) : (
          <span className="mt-1 inline-block h-8 w-8 shrink-0" aria-hidden="true" />
        )}
        <button
          type="button"
          aria-current={selected?.id === node.id ? "true" : undefined}
          data-assignment={node.assignment}
          onClick={() => onSelect(node.id)}
          className={cn(
            "min-w-0 flex-1 rounded-xl border px-3 py-2 text-left transition",
            selected?.id === node.id
              ? "border-violet-500 bg-violet-500/10"
              : "border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] hover:border-violet-500/40",
          )}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-bold cmm-text-primary">{displayName(node)}</span>
            <span className="rounded-full border border-[var(--cmm-surface-border)] px-2 py-0.5 text-xs cmm-text-secondary">
              {kindLabel(node.kind)}
            </span>
            <span className={cn("rounded-full border px-2 py-0.5 text-xs", STATUS_STYLE[node.assignment])}>
              {statusLabel(node.assignment)}
            </span>
          </span>
        </button>
      </div>
      {children.length > 0 && !isCollapsed ? <ul id={`org-children-${node.id}`} className="mt-2 list-none space-y-2">{children.map(child => renderNode(child, depth + 1))}</ul> : null}
    </li>;
  };
  return <ul className="list-none space-y-2">{roots.map(root => renderNode(root, 0))}</ul>;
}

const STATUS_STYLE = {
  confirmed: "border-emerald-500/30 bg-emerald-500/10 cmm-text-success",
  historical: "border-amber-500/30 bg-amber-500/10 cmm-text-warning",
  unknown: "border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] cmm-text-secondary",
} as const;
