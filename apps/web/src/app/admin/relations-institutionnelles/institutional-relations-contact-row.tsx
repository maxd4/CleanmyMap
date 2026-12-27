import type { InstitutionalContactsListResult } from "@/lib/partners/institutional-relations/relationship-store";
import { projectPublicEntity } from "@/lib/partners/public-entity-projection";
import { PublicEntityDetails } from "@/components/sections/rubriques/annuaire/public-entity-details";

type Contact = InstitutionalContactsListResult["contacts"][number];

type Props = {
  contact: Contact;
  busyId: string | null;
  onReviewFact: (factId: string, reviewStatus: "verified" | "withdrawn") => void;
};

function indicatorLabel(value: boolean, incomplete: boolean) {
  if (value) return "Établi";
  return incomplete ? "Indéterminé : données incomplètes" : "Non établi";
}

function PublicIdentity({ contact }: { contact: Contact }) {
  if (!contact.institutionalNodeId) {
    return <span className="text-slate-400">Prospect privé uniquement</span>;
  }
  const projection = projectPublicEntity({ institutionId: contact.institutionalNodeId });
  if (!projection) return <span className="text-slate-400">Prospect privé uniquement</span>;
  return (
    <div>
      <div className="font-medium">{projection.identity.name}</div>
      <details className="mt-2">
        <summary className="cursor-pointer">Consulter la fiche publique complète</summary>
        <PublicEntityDetails projection={projection} fr />
      </details>
    </div>
  );
}

function ContactIndicators({ contact }: { contact: Contact }) {
  return (
    <td className="px-4 py-3 text-xs">
      <ul className="space-y-1">
        <li>Contact direct : {indicatorLabel(contact.distinctions.directContact, contact.distinctionsIncomplete)}</li>
        <li>Soutien explicite : {indicatorLabel(contact.distinctions.explicitSupport, contact.distinctionsIncomplete)}</li>
        <li>Contribution effective : {indicatorLabel(contact.distinctions.effectiveContribution, contact.distinctionsIncomplete)}</li>
      </ul>
      {contact.distinctionsIncomplete ? <span className="mt-1 inline-block text-xs text-amber-700">Lecture incomplète</span> : null}
    </td>
  );
}

function FactReviewButtons({
  fact,
  busyId,
  onReviewFact,
}: Pick<Props, "busyId" | "onReviewFact"> & { fact: Contact["facts"][number] }) {
  if (fact.reviewStatus !== "pending" && fact.reviewStatus !== "verified") return null;
  return (
    <div className="mt-1 flex gap-2">
      {fact.reviewStatus === "pending" ? (
        <button type="button" disabled={busyId === fact.id} onClick={() => onReviewFact(fact.id, "verified")} className="rounded bg-emerald-600 px-2 py-0.5 text-white hover:bg-emerald-700 disabled:opacity-50">Vérifier</button>
      ) : null}
      <button type="button" disabled={busyId === fact.id} onClick={() => onReviewFact(fact.id, "withdrawn")} className="rounded bg-rose-600 px-2 py-0.5 text-white hover:bg-rose-700 disabled:opacity-50">Retirer</button>
    </div>
  );
}

function ContactFacts({ contact, busyId, onReviewFact }: Props) {
  return (
    <td className="px-4 py-3 text-xs">
      <ul className="space-y-2">
        {contact.facts.map((fact) => (
          <li key={fact.id} className="rounded border border-slate-200 p-2">
            <div className="font-medium">{fact.summary}</div>
            <div className="text-slate-500">{fact.kind} · {fact.origin} · {fact.reviewStatus}</div>
            <div className="text-slate-500">Preuve : {fact.evidenceRef}{fact.occurredAt ? ` (${fact.occurredAt})` : ""}</div>
            <FactReviewButtons fact={fact} busyId={busyId} onReviewFact={onReviewFact} />
          </li>
        ))}
      </ul>
    </td>
  );
}

export function InstitutionalRelationsContactRow(props: Props) {
  const { contact, busyId, onReviewFact } = props;
  return (
    <tr className="align-top">
      <td className="px-4 py-3">
        <div className="font-medium text-slate-900">{contact.displayName}</div>
        {contact.roleLabel ? <div className="text-xs text-slate-500">{contact.roleLabel}</div> : null}
        <div className="mt-1 text-xs text-slate-500">Statut : {contact.revalidationStatus}</div>
      </td>
      <td className="px-4 py-3 text-xs text-slate-700"><PublicIdentity contact={contact} /></td>
      <ContactIndicators contact={contact} />
      <ContactFacts contact={contact} busyId={busyId} onReviewFact={onReviewFact} />
    </tr>
  );
}
