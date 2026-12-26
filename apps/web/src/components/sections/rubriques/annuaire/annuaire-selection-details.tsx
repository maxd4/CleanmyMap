import { PublicEntityDetails } from "./public-entity-details";
import {
  AnnuaireIncidentRelationsPanel,
  AnnuaireOutsideAndUnknownPanels,
} from "./annuaire-geo-network-panels";
import { CmmButton } from "@/components/ui/cmm-button";
import type { AnnuaireExplorationModel } from "./use-annuaire-exploration-model";

export function AnnuaireSelectionDetails({
  model,
  fr,
  selectedActorId,
  onSelectedActorIdChange,
  locate,
  onOpenInstitution,
}: {
  model: AnnuaireExplorationModel;
  fr: boolean;
  selectedActorId: string | null;
  onSelectedActorIdChange: (id: string | null) => void;
  locate: (id: string) => void;
  onOpenInstitution?: (id: string) => void;
}) {
  const {
    selectedEntity,
    canonicalDetails,
    institutionalId,
    incidentRelations,
    geoEntities,
    selectedRelationId,
    setSelectedRelationId,
    setNeighbourDepth,
    mapScope,
    setMapScope,
  } = model;

  return (
    <>
      {selectedEntity ? (
        <div className="flex flex-wrap gap-2">
          {institutionalId && onOpenInstitution ? (
            <CmmButton
              type="button"
              tone="secondary"
              onClick={() => onOpenInstitution(institutionalId)}
            >
              {fr
                ? "Voir dans les services publics"
                : "View in public services"}
            </CmmButton>
          ) : null}
          {selectedEntity.coords &&
          selectedEntity.locationGroup === "outside_paris" &&
          mapScope === "paris" ? (
            <CmmButton
              type="button"
              tone="secondary"
              onClick={() => setMapScope("national")}
            >
              {fr
                ? "Localiser sur la carte nationale"
                : "Locate on national map"}
            </CmmButton>
          ) : null}
        </div>
      ) : null}
      {canonicalDetails ? (
        <aside
          aria-label={
            fr ? "Fiche détaillée de la structure" : "Detailed entity profile"
          }
          className="space-y-3 rounded-2xl border border-[var(--cmm-surface-border)] p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold cmm-text-primary">
              {canonicalDetails.identity.name}
            </h3>
            <button
              type="button"
              className="underline cmm-text-info"
              onClick={() => {
                onSelectedActorIdChange(null);
                setSelectedRelationId(null);
                setNeighbourDepth(0);
              }}
            >
              {fr ? "Fermer" : "Close"}
            </button>
          </div>
          <PublicEntityDetails
            projection={canonicalDetails}
            fr={fr}
            selectedRelationId={selectedRelationId}
            onOpen={(ref) => {
              if (ref.institutionId) onOpenInstitution?.(ref.institutionId);
              else if (ref.networkActorId) locate(ref.networkActorId);
              else if (ref.annuaireEntryId) locate(ref.annuaireEntryId);
            }}
          />
        </aside>
      ) : (
        <AnnuaireIncidentRelationsPanel
          fr={fr}
          selectedEntity={selectedEntity}
          incidentRelations={incidentRelations}
          onSelectEntity={locate}
        />
      )}
      <AnnuaireOutsideAndUnknownPanels
        fr={fr}
        entities={geoEntities}
        selectedId={selectedEntity?.id ?? selectedActorId}
        onSelectEntity={onSelectedActorIdChange}
      />
    </>
  );
}
