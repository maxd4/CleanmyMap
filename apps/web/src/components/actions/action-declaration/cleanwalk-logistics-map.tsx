"use client";

import { CircleMarker, MapContainer, TileLayer, Tooltip } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import "leaflet/dist/leaflet.css";
import snapshotJson from "../../../../data/geospatial/cleanwalk-logistics-paris.snapshot.json";
import parisDataJson from "../../../../data/geospatial/cleanwalk-paris-data.snapshot.json";
import { CMM_LEAFLET_MAP_OPTIONS } from "@/components/maps/leaflet-config";
import {
  isCleanwalkParisDataSnapshot,
  isCleanwalkParisDataSnapshotStale,
  isCleanwalkLogisticsSnapshot,
  isCleanwalkLogisticsSnapshotStale,
} from "@/lib/actions/cleanwalk-logistics-contract";

const snapshot = isCleanwalkLogisticsSnapshot(snapshotJson) ? snapshotJson : null;
const parisData = isCleanwalkParisDataSnapshot(parisDataJson) ? parisDataJson : null;

function displayDate(value: string | null | undefined) {
  if (!value) return "date inconnue";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleDateString("fr-FR") : "date invalide";
}

function displayObservationAge(observedAt: string | null, capturedAt: string | undefined) {
  if (!observedAt || !capturedAt) return "âge inconnu à la capture";
  const ageDays = Math.floor((Date.parse(capturedAt) - Date.parse(observedAt)) / 86_400_000);
  return Number.isFinite(ageDays) && ageDays >= 0 ? `${ageDays} jours entre observation et capture` : "âge inconnu à la capture";
}

export function CleanwalkLogisticsMap() {
  if (!snapshot) return <p role="status" className="text-sm text-slate-700">La carte logistique ADEME/SINOE est indisponible : le snapshot local ne satisfait pas son contrat.</p>;
  const stale = isCleanwalkLogisticsSnapshotStale(snapshot);
  const parisDataStale = isCleanwalkParisDataSnapshotStale(parisData);
  const parisRecords = parisData?.records ?? [];
  const infrastructure = parisRecords.filter((record) => record.recordKind === "infrastructure");
  const reports = parisRecords.filter((record) => record.recordKind === "report");
  const points = snapshot.facilities.map(({ latitude, longitude }) => [latitude, longitude] as [number, number]);
  const bounds = points.length > 1 ? points : undefined;

  return <section aria-labelledby="cleanwalk-logistics-title" className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
    <div>
      <h4 id="cleanwalk-logistics-title" className="text-base font-black text-sky-950">Points logistiques référencés à Paris</h4>
      <p className="mt-1 text-sm text-sky-900">Infrastructures et solutions de tri issues de snapshots ADEME et SINOE. Leur présence ne confirme ni ouverture, ni horaires, ni acceptation actuelle.</p>
    </div>
    <div className="h-72 overflow-hidden rounded-xl border border-sky-200 bg-white">
      <MapContainer {...CMM_LEAFLET_MAP_OPTIONS} center={[48.8566, 2.3522]} bounds={bounds} zoom={11} className="h-full w-full" scrollWheelZoom>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png" maxZoom={18} />
        <MarkerClusterGroup chunkedLoading>
          {snapshot.facilities.map((facility) => <CircleMarker
          key={`${facility.source}:${facility.id}`}
          center={[facility.latitude, facility.longitude]}
          radius={facility.source === "sinoe-dma" ? 6 : 4}
          pathOptions={{ color: facility.source === "sinoe-dma" ? "#1d4ed8" : "#047857", fillColor: facility.source === "sinoe-dma" ? "#60a5fa" : "#34d399", fillOpacity: 0.9, weight: 1 }}
        >
          <Tooltip direction="top" offset={[0, -6]}>
            <strong>{facility.name}</strong>
            <br />{facility.source === "sinoe-dma" ? "SINOE · déchèterie" : `ADEME · ${facility.kind}`}
            {facility.address ? <><br />{facility.address}</> : null}
            {facility.acceptedWasteCodes.length ? <><br />{facility.source === "sinoe-dma" ? "Codes déchets SINOE" : "Catégories de tri ADEME"}: {facility.acceptedWasteCodes.join(", ")}</> : null}
            {facility.acceptedWasteOrigin ? <><br />Origine des déchets acceptés (SINOE): {facility.acceptedWasteOrigin}</> : null}
            {facility.services.length ? <><br />Services ADEME: {facility.services.join(", ")}</> : null}
            {facility.sourceYear ? <><br />Année de l’enquête SINOE: {facility.sourceYear}</> : null}
            <br />Source: {facility.attribution}
          </Tooltip>
          </CircleMarker>)}
        </MarkerClusterGroup>
        <MarkerClusterGroup chunkedLoading>
          {infrastructure.map((record) => {
            const [longitude, latitude] = record.geometry.coordinates;
            const source = parisData?.sources.find((entry) => entry.family === record.source);
            return <CircleMarker key={`${record.source}:${record.id}`} center={[latitude, longitude]} radius={4} pathOptions={{ color: "#047857", fillColor: "#6ee7b7", fillOpacity: 0.9, weight: 1 }}>
              <Tooltip direction="top" offset={[0, -6]}>
                <strong>{record.label}</strong><br />Paris Data · infrastructure de collecte
                {typeof record.attributes.address === "string" ? <><br />{record.attributes.address}</> : null}
                {typeof record.attributes.acceptedWaste === "string" ? <><br />Flux décrit par le jeu : {record.attributes.acceptedWaste}</> : null}
                {typeof record.attributes.sourceStatus === "string" ? <><br />Statut source : {record.attributes.sourceStatus}</> : null}
                {source ? <><br />{source.publisher} · {source.license}<br />Jeu modifié le {displayDate(source.catalogueModifiedAt)} · capture {displayDate(parisData?.generatedAt)}<br /><a href={source.url} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">Fiche Paris Data : {source.dataset}</a></> : null}
              </Tooltip>
            </CircleMarker>;
          })}
        </MarkerClusterGroup>
        <MarkerClusterGroup chunkedLoading>
          {reports.map((record) => {
            const [longitude, latitude] = record.geometry.coordinates;
            const source = parisData?.sources.find((entry) => entry.family === record.source);
            return <CircleMarker key={`${record.source}:${record.id}`} center={[latitude, longitude]} radius={4} pathOptions={{ color: "#9f1239", fillColor: "#fb7185", fillOpacity: 0.85, weight: 1 }}>
              <Tooltip direction="top" offset={[0, -6]}>
                <strong>Signalement de propreté : {record.label}</strong><br />Observation déclarée : {displayDate(record.observedAt)}
                <br />Âge à la capture : {displayObservationAge(record.observedAt, parisData?.generatedAt)}. Publication Paris Data avec environ trois mois de décalage. Ce signalement historique ne confirme pas l’anomalie actuelle ni sa résolution.
                {typeof record.attributes.address === "string" ? <><br />{record.attributes.address}</> : null}
                {source ? <><br />{source.publisher} · {source.license}<br />Jeu modifié le {displayDate(source.catalogueModifiedAt)} · capture {displayDate(parisData?.generatedAt)}<br /><a href={source.url} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">Fiche Paris Data : {source.dataset}</a></> : null}
              </Tooltip>
            </CircleMarker>;
          })}
        </MarkerClusterGroup>
      </MapContainer>
    </div>
    <p className="text-xs text-slate-700">Légende : ADEME/SINOE (bleu/vert) et équipements Paris Data (vert) = infrastructures ; signalements « Dans Ma Rue » (rose) = déclarations datées, indépendantes des infrastructures et des actions CleanMyMap. {infrastructure.length.toLocaleString("fr-FR")} équipements Paris Data · {reports.length.toLocaleString("fr-FR")} signalements filtrés.</p>
    {bounds ? <p className="text-xs text-sky-900">{snapshot.facilities.length.toLocaleString("fr-FR")} lieux référencés · couverture non exhaustive</p> : <p className="text-xs text-sky-900">Aucun lieu exploitable dans le snapshot local.</p>}
    <p role={stale ? "alert" : "status"} className={`text-xs ${stale ? "font-semibold text-amber-900" : "text-slate-700"}`}>
      {stale ? "Snapshot périmé selon le seuil de 45 jours; les informations peuvent avoir changé." : "Capture des sources : "}{!stale ? new Date(snapshot.retrievedAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : null}
    </p>
    <p className="text-xs text-slate-700">Métadonnées sources mises à jour : QFDMO {new Date(snapshot.sources.ademeQfdmo.updatedAt).toLocaleDateString("fr-FR")} · SINOE {new Date(snapshot.sources.sinoeDma.updatedAt).toLocaleDateString("fr-FR")}.</p>
    <p role={parisDataStale ? "alert" : "status"} className={`text-xs ${parisDataStale ? "font-semibold text-amber-900" : "text-slate-700"}`}>
      {parisDataStale ? "Snapshot Paris Data indisponible ou âgé de plus de 45 jours; les données peuvent avoir changé." : <>Paris Data capturé le {displayDate(parisData?.generatedAt)}. Les signalements couvrent les observations du {displayDate(parisData?.sources.find((source) => source.family === "dmrWaste")?.observationWindow?.startDate)} au {displayDate(parisData?.sources.find((source) => source.family === "dmrWaste")?.observationWindow?.endDate)}.</>}
    </p>
    <p className="text-xs text-slate-700"><a href="https://quefairedemesdechets.ademe.fr/" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint" className="underline">Que faire de mes objets &amp; déchets - ADEME</a> · réutilisation actualisée le {new Date(snapshot.retrievedAt).toLocaleDateString("fr-FR")} · paternité affichée par point (Licence Ouverte 2.0). <a href="https://data.ademe.fr/datasets/sinoe-%28r%29-annuaire-des-decheteries-dma" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint" className="underline">ADEME SINOE® Annuaire des déchèteries DMA</a> (Licence Ouverte). Les catégories ADEME et codes SINOE sont présentés tels que fournis; ils ne constituent pas une confirmation de disponibilité.</p>
  </section>;
}
