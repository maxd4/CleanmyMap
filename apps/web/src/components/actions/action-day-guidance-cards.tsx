import { Package, ShieldCheck } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import type { ActionDayBriefing } from "@/lib/actions/day-briefing-http";

type Action = ActionDayBriefing["action"];

function SafetyGuidanceCard({ action }: { action: Action }) {
  return (
    <CmmCard tone="emerald" variant="outlined" size="md">
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-lg font-black text-emerald-950"><ShieldCheck size={18} />Consignes</h3>
        {action.safetyInstructions ? <p className="whitespace-pre-line cmm-text-body cmm-text-primary">{action.safetyInstructions}</p> : <p className="cmm-text-body cmm-text-primary">Aucune consigne particulière renseignée.</p>}
        {action.participantMessage ? <p className="rounded-xl bg-emerald-50 px-3 py-2 cmm-text-body cmm-text-primary">{action.participantMessage}</p> : null}
        {action.accessibilityStatus !== "not_evaluated" || action.accessibility ? <p className="cmm-text-caption text-emerald-700">Accessibilité : {action.accessibility || action.accessibilityStatus}</p> : null}
      </div>
    </CmmCard>
  );
}

function InclusiveParticipationCard({ action }: { action: Action }) {
  return (
    <CmmCard tone="violet" variant="outlined" size="md">
      <div className="space-y-3">
        <h3 className="text-lg font-black text-violet-950">Participation inclusive</h3>
        {action.acceptedBuddyLabel ? <p className="cmm-text-body cmm-text-primary"><strong>Binôme accepté :</strong> {action.acceptedBuddyLabel}</p> : null}
        {action.accessibilityPausePlan ? <p className="cmm-text-body cmm-text-primary"><strong>Pauses :</strong> {action.accessibilityPausePlan}</p> : null}
        {action.accessibilityEarlyDeparturePlan ? <p className="cmm-text-body cmm-text-primary"><strong>Sortie anticipée :</strong> {action.accessibilityEarlyDeparturePlan}</p> : null}
        {action.accessibilityAlternativeMissions.length > 0 ? <div><p className="font-semibold">Missions alternatives prévues</p><ul className="list-disc pl-5">{action.accessibilityAlternativeMissions.map((mission) => <li key={mission}>{mission}</li>)}</ul></div> : null}
        {action.accessibilityConditionsSource || action.accessibilityConditionsVerifiedAt ? (
          <p className="cmm-text-caption text-violet-800">
            Conditions renseignées depuis {action.accessibilityConditionsSource || "source non précisée"}
            {action.accessibilityConditionsVerifiedAt
              ? ` · vérifiées le ${action.accessibilityConditionsVerifiedAt}`
              : " · date inconnue"}
            . Vérification à reconduire si le tracé ou les conditions ont changé.
          </p>
        ) : null}
        {action.accessibilityAlternativeRoute ? (
          <div className="rounded-xl bg-violet-50 p-3 text-sm">
            <p className="font-semibold">Itinéraire alternatif sélectionné · version {action.accessibilityAlternativeRoute.versionId}</p>
            <p>
              {action.accessibilityAlternativeRoute.routeCount} parcours · sélectionné le{" "}
              {new Date(action.accessibilityAlternativeRoute.appliedAt).toLocaleDateString("fr-FR")}
            </p>
            {!action.accessibilityAlternativeRoute.isCurrentVersion ? <p className="font-semibold text-amber-800">Cette sélection ne correspond plus à la version active ; sa validité doit être revue.</p> : null}
            <p className="text-xs">Le tracé est une référence planifiée et ne garantit pas l’accessibilité actuelle.</p>
          </div>
        ) : <p className="cmm-text-caption text-violet-800">Aucun itinéraire alternatif sélectionné.</p>}
      </div>
    </CmmCard>
  );
}

function EquipmentGuidanceCard({ action }: { action: Action }) {
  const hasEquipmentDetails = Boolean(
    action.recommendedMaterials ||
    action.materialsProvided ||
    action.equipmentProvided.length > 0 ||
    action.equipmentNotProvided?.length ||
    action.refreshmentsProvided.length > 0,
  );

  return (
    <CmmCard tone="emerald" variant="outlined" size="md">
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-lg font-black text-emerald-950"><Package size={18} />Matériel et convivialité</h3>
        {action.recommendedMaterials ? <p className="cmm-text-body cmm-text-primary"><strong>À prévoir :</strong> {action.recommendedMaterials}</p> : null}
        {action.materialsProvided ? <p className="cmm-text-body cmm-text-primary"><strong>Fourni :</strong> {action.materialsProvided}</p> : null}
        {action.equipmentProvided.length > 0 ? <p className="cmm-text-body cmm-text-primary"><strong>Équipements déclarés :</strong> {action.equipmentProvided.join(" · ")}</p> : null}
        {action.equipmentNotProvided?.length ? <p className="cmm-text-body cmm-text-primary"><strong>Équipements non fournis :</strong> {action.equipmentNotProvided.join(" · ")}</p> : null}
        {action.refreshmentsProvided.length > 0 ? <p className="cmm-text-body cmm-text-primary"><strong>Convivialité :</strong> {action.refreshmentsProvided.join(" · ")}</p> : null}
        {!hasEquipmentDetails ? <p className="cmm-text-body cmm-text-primary">Aucun matériel complémentaire renseigné.</p> : null}
      </div>
    </CmmCard>
  );
}

export function ActionDayGuidanceCards({ action }: { action: Action }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SafetyGuidanceCard action={action} />
      <InclusiveParticipationCard action={action} />
      <EquipmentGuidanceCard action={action} />
    </div>
  );
}
