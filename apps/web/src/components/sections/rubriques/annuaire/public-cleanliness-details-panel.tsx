import { PublicEntityDetails } from "./public-entity-details";
import { PublicStructureContextPanel } from "./public-structure-context-panel";
import { getInstitutionStructureContext } from "@/lib/partners/public-structure-context";
import { getPublicInstitutionalContributions } from "@/lib/partners/public-cleanliness-needs";
import { getPublicInstitutionalPeople } from "@/lib/partners/public-cleanliness-people";
import { projectPublicEntity } from "@/lib/partners/public-entity-projection";
import { PARIS_CLEANWALK_ACTORS } from "@/lib/partners/paris-cleanwalk-network";
import { PARIS_PUBLIC_CLEANLINESS_DATASET, type PublicCleanlinessOrganizationNode, type PublicCleanlinessOrganizationRelation } from "@/lib/partners/public-cleanliness-organization";
import { cn } from "@/lib/utils";
import type { OpenPublicEntity } from "./public-entity-evidence";

type Dataset = NonNullable<ReturnType<typeof import("@/lib/partners/public-cleanliness-organization").getPublicCleanlinessCityDataset>>;
type Copy = {
  selected: string; relationsTitle: string; sources: string; legalEmployer: string; unit: string;
  territory: string; assignmentUnknown: string; contact: string; status: string; relationSource: string;
  verified: string; proof: string; sourceUpdated: string;
  evidenceLabels: Record<string, string>;
  explore: string;
  noResults: string;
};

export function PublicCleanlinessDetailsPanel({
  fr, text, selected, dataset, selectedContact, canonicalDetails, selectedRelations,
  institutionalPeople, documentedContributions, linkedActorId, selectedRelationId,
  sources, nodeById, displayName, displayDescription, kindLabel, statusLabel,
  relationKindLabel, relationStatusLabel, onOpenNetworkActor, onSelectRelated, detailsRef,
}: {
  fr: boolean;
  text: Copy;
  selected: PublicCleanlinessOrganizationNode | null;
  dataset: Dataset | undefined;
  selectedContact: { url: string; label: string } | null;
  canonicalDetails: NonNullable<ReturnType<typeof projectPublicEntity>> | null;
  selectedRelations: PublicCleanlinessOrganizationRelation[];
  institutionalPeople: ReturnType<typeof getPublicInstitutionalPeople>;
  documentedContributions: ReturnType<typeof getPublicInstitutionalContributions>;
  linkedActorId: string | null | undefined;
  selectedRelationId: string | null | undefined;
  sources: Dataset["sources"];
  nodeById: Map<string, PublicCleanlinessOrganizationNode>;
  displayName: (node: PublicCleanlinessOrganizationNode) => string;
  displayDescription: (node: PublicCleanlinessOrganizationNode) => string;
  kindLabel: (kind: PublicCleanlinessOrganizationNode["kind"]) => string;
  statusLabel: (status: PublicCleanlinessOrganizationNode["assignment"]) => string;
  relationKindLabel: (kind: PublicCleanlinessOrganizationRelation["kind"]) => string;
  relationStatusLabel: (status: PublicCleanlinessOrganizationRelation["status"]) => string;
  onOpenNetworkActor?: (actorId: string) => void;
  onSelectRelated: (id: string) => void;
  detailsRef: Ref<HTMLElement>;
}) {
  const sourceById = new Map(sources.map(source => [source.id, source]));
  const selectedSource = (id: string) => sourceById.get(id);
  const openProjectionLink: OpenPublicEntity = (ref) => {
    if (ref.institutionId) onSelectRelated(ref.institutionId);
    else if (ref.networkActorId) onOpenNetworkActor?.(ref.networkActorId);
  };

  return (
    <aside ref={detailsRef} tabIndex={-1} aria-live="polite" aria-label={text.selected} className="rounded-2xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] p-4">
      {selected ? <>
        <p className="text-xs font-black uppercase tracking-widest cmm-text-info">{text.selected} · {kindLabel(selected.kind)}</p>
        <h3 className="mt-2 text-xl font-black cmm-text-primary">{displayName(selected)}</h3>
        <p className="mt-3 text-sm leading-6 cmm-text-primary">{displayDescription(selected)}</p>
        {linkedActorId && onOpenNetworkActor ? (
          <button
            type="button"
            onClick={() => onOpenNetworkActor(linkedActorId)}
            className="mt-3 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-left text-sm font-semibold cmm-text-primary hover:bg-violet-500/20 focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            {fr ? "Voir dans le réseau des acteurs" : "View in the actor network"}
          </button>
        ) : null}
        {canonicalDetails ? <PublicEntityDetails projection={canonicalDetails} fr={fr} selectedRelationId={selectedRelationId} onOpen={openProjectionLink} /> : <>
          <p data-assignment={selected.assignment} className={cn("mt-3 inline-flex rounded-full border px-3 py-1 text-xs font-bold", STATUS_STYLE[selected.assignment])}>{text.status}: {statusLabel(selected.assignment)}</p>
          {selected.territoryIds.length ? <p className="mt-2 text-xs cmm-text-secondary">{text.territory}: {selected.territoryIds.map(id => id.replace(`${dataset?.city}:`, `${dataset?.city} `)).join(", ")}</p> : <p className="mt-2 text-xs cmm-text-secondary">{text.assignmentUnknown}</p>}
          {selected.legalEmployerId ? <p className="mt-2 text-xs cmm-text-secondary">{text.legalEmployer}: {nodeById.get(selected.legalEmployerId) ? displayName(nodeById.get(selected.legalEmployerId)!) : selected.legalEmployerId}</p> : null}
          {selected.unitId ? <p className="mt-2 text-xs cmm-text-secondary">{text.unit}: {nodeById.get(selected.unitId) ? displayName(nodeById.get(selected.unitId)!) : selected.unitId}</p> : null}
          {selectedContact ? <p className="mt-2 text-xs cmm-text-secondary">{text.contact}: <a href={selectedContact.url} target="_blank" rel="noopener noreferrer" className="cmm-text-info underline underline-offset-2" aria-describedby="cmm-new-tab-hint">{selectedContact.label}</a></p> : null}
          {institutionalPeople.length ? (
            <section className="mt-4">
              <h4 className="text-xs font-black uppercase tracking-wider cmm-text-primary">
                {fr ? "Personnes et affectations documentées" : "Documented people and assignments"}
              </h4>
              <ul className="mt-2 space-y-2">
                {institutionalPeople.map(({ person, assignments }) => (
                  <li key={person.id} className="rounded-xl border border-[var(--cmm-surface-border)] p-3 text-xs cmm-text-primary">
                    <button
                      type="button"
                      onClick={() => onSelectRelated(person.id)}
                      className="font-bold cmm-text-info underline"
                    >
                      {displayName(person)}
                    </button>
                    <ul className="mt-1 space-y-1">
                      {assignments.map(({ role, relation, status }) => (
                        <li key={relation.id}>
                          {displayName(role)} · {relationStatusLabel(status)}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {selectedRelations.length ? <section className="mt-4"><h4 className="text-xs font-black uppercase tracking-wider cmm-text-primary">{text.relationsTitle}</h4><ul className="mt-2 space-y-3">{selectedRelations.map(edge => {
            const related = nodeById.get(edge.from === selected.id ? edge.to : edge.from);
            const relationSources = edge.sourceIds.map(selectedSource).filter((source): source is NonNullable<typeof source> => Boolean(source));
            return <li key={edge.id} className="rounded-xl border border-[var(--cmm-surface-border)] p-3 text-xs cmm-text-primary">
              <p>{relationKindLabel(edge.kind)} · <span className={cn("inline-flex rounded-full border px-2 py-0.5", STATUS_STYLE[edge.status])}>{relationStatusLabel(edge.status)}</span></p>
              {edge.validFrom || edge.validUntil ? <p className="mt-1 cmm-text-secondary">{fr ? "Période publiée" : "Published period"}: {edge.validFrom ?? "?"} → {edge.validUntil ?? "?"}</p> : null}
              {related ? <button type="button" onClick={() => onSelectRelated(related.id)} className="mt-2 text-left font-bold cmm-text-info underline underline-offset-2">{text.explore}: {displayName(related)}</button> : null}
              <div className="mt-2">
                <span className="font-bold cmm-text-primary">{text.relationSource}:</span>
                <ul className="mt-1 space-y-1">
                  {relationSources.map((source) => (
                    <li key={source.id}>
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="cmm-text-info underline underline-offset-2"
                        aria-describedby="cmm-new-tab-hint"
                      >
                        {source.label}
                      </a>
                      <span className="cmm-text-secondary">
                        {" "}· {text.verified} {source.verifiedAt}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </li>;
          })}</ul></section> : null}
          {documentedContributions.length ? (
            <section className="mt-4 text-xs cmm-text-primary">
              <h4 className="font-black uppercase tracking-wider cmm-text-primary">
                {fr ? "Contributions publiques documentées" : "Documented public contributions"}
              </h4>
              <p className="mt-1 cmm-text-secondary">
                {fr
                  ? "Relations reprises du réseau public, pas un partenariat CleanMyMap ni un engagement actuel."
                  : "Relations from the public network; not a CleanMyMap partnership or current commitment."}
              </p>
              <ul className="mt-2 space-y-2">
                {documentedContributions.map((item) => (
                  <li key={item.id} className="rounded-xl border border-[var(--cmm-surface-border)] p-3">
                    <p className="font-semibold cmm-text-primary">{item.title}</p>
                    <button
                      type="button"
                      onClick={() => onSelectRelated(item.otherId)}
                      className="cmm-text-info underline"
                    >
                      {item.otherName}
                    </button>
                    <p className="mt-1">{item.summary}</p>
                    <p>
                      <a
                        href={item.source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="cmm-text-info underline"
                        aria-describedby="cmm-new-tab-hint"
                      >
                        {item.source.label}
                      </a>{" "}· {item.source.verifiedAt}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {dataset ? <PublicStructureContextPanel key={selected.id} context={dataset === PARIS_PUBLIC_CLEANLINESS_DATASET ? projectPublicEntity({ institutionId: selected.id })?.structureContext ?? null : getInstitutionStructureContext(dataset, selected, PARIS_CLEANWALK_ACTORS)} fr={fr} /> : null}
          <div className="mt-4">
            <h4 className="text-xs font-black uppercase tracking-wider cmm-text-primary">{text.sources}</h4>
            <ul className="mt-2 space-y-2">
              {selected.sourceIds
                .map(selectedSource)
                .filter((source): source is NonNullable<typeof source> => Boolean(source))
                .map((source) => (
                  <li key={source.id}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold cmm-text-info underline underline-offset-2"
                      aria-describedby="cmm-new-tab-hint"
                    >
                      {source.label}
                    </a>
                    <p className="mt-0.5 text-xs cmm-text-secondary">
                      {source.sourceContentDate
                        ? `${text.sourceUpdated} ${source.sourceContentDate} · `
                        : ""}
                      {text.verified} {source.verifiedAt} · {text.proof}: {text.evidenceLabels[source.evidence]}
                    </p>
                  </li>
                ))}
            </ul>
          </div>
        </>}
      </> : <p role="status" className="text-sm cmm-text-primary">{text.noResults}</p>}
    </aside>
  );
}

const STATUS_STYLE = {
  confirmed: "border-emerald-500/30 bg-emerald-500/10 cmm-text-success",
  historical: "border-amber-500/30 bg-amber-500/10 cmm-text-warning",
  unknown: "border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] cmm-text-secondary",
} as const;
import type { Ref } from "react";
