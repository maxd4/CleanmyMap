"use client";

import { CircleMarker, MapContainer, TileLayer, Tooltip } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import "leaflet/dist/leaflet.css";
import { logisticsSnapshot, parisDataSnapshot } from "@/lib/geo/cleanwalk-public-snapshots.mjs";
import { CMM_LEAFLET_MAP_OPTIONS } from "@/components/maps/leaflet-config";
import {
  isCleanwalkParisDataSnapshot,
  isCleanwalkParisDataSnapshotStale,
  isCleanwalkLogisticsSnapshot,
  isCleanwalkLogisticsSnapshotStale,
} from "@/lib/actions/cleanwalk-logistics-contract";

const snapshot = isCleanwalkLogisticsSnapshot(logisticsSnapshot) ? logisticsSnapshot : null;
const parisData = isCleanwalkParisDataSnapshot(parisDataSnapshot) ? parisDataSnapshot : null;

function displayDate(value: string | null | undefined) {
  if (!value) return "date non renseignée";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleDateString("fr-FR") : "date illisible";
}

function displayObservationAge(observedAt: string | null, capturedAt: string | undefined) {
  if (!observedAt || !capturedAt) return "date d’observation non renseignée";
  const ageDays = Math.floor((Date.parse(capturedAt) - Date.parse(observedAt)) / 86_400_000);
  return Number.isFinite(ageDays) && ageDays >= 0 ? `signalement daté d’il y a ${ageDays} jours` : "date d’observation non renseignée";
}

export function CleanwalkLogisticsMap() {
  if (!snapshot) return <p role="status" className="text-sm text-slate-700">Carte logistique temporairement indisponible.</p>;
  const stale = isCleanwalkLogisticsSnapshotStale(snapshot);
  const parisDataStale = isCleanwalkParisDataSnapshotStale(parisData);
  const parisRecords = parisData?.records ?? [];
  const infrastructure = parisRecords.filter((record) => record.recordKind === "infrastructure");
  const reports = parisRecords.filter((record) => record.recordKind === "report");
  const points = snapshot.facilities.map(({ latitude, longitude }) => [latitude, longitude] as [number, number]);
  const bounds = points.length > 1 ? points : undefined;

  return <section aria-labelledby="cleanwalk-logistics-title" className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
    <div>
      <h4 id="cleanwalk-logistics-title" className="text-base font-black text-sky-950">Lieux utiles à Paris</h4>
      <p className="mt-1 text-sm text-sky-900">Points de collecte et de tri. Vérifiez les horaires et les déchets acceptés avant de vous déplacer.</p>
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
            <br />{facility.source === "sinoe-dma" ? "Déchèterie" : `Lieu ADEME · ${facility.kind}`}
            {facility.address ? <><br />{facility.address}</> : null}
            {facility.acceptedWasteCodes.length ? <><br />Déchets acceptés: {facility.acceptedWasteCodes.join(", ")}</> : null}
            {facility.acceptedWasteOrigin ? <><br />Origine des déchets acceptés: {facility.acceptedWasteOrigin}</> : null}
            {facility.services.length ? <><br />Services proposés: {facility.services.join(", ")}</> : null}
            {facility.sourceYear ? <><br />Année des données: {facility.sourceYear}</> : null}
            <br />Source des données: {facility.attribution}
          </Tooltip>
          </CircleMarker>)}
        </MarkerClusterGroup>
        <MarkerClusterGroup chunkedLoading>
          {infrastructure.map((record) => {
            const [longitude, latitude] = record.geometry.coordinates;
            const source = parisData?.sources.find((entry) => entry.family === record.source);
            return <CircleMarker key={`${record.source}:${record.id}`} center={[latitude, longitude]} radius={4} pathOptions={{ color: "#047857", fillColor: "#6ee7b7", fillOpacity: 0.9, weight: 1 }}>
              <Tooltip direction="top" offset={[0, -6]}>
                <strong>{record.label}</strong><br />Paris Data · lieu de collecte
                {typeof record.attributes.address === "string" ? <><br />{record.attributes.address}</> : null}
                {typeof record.attributes.acceptedWaste === "string" ? <><br />Déchets acceptés: {record.attributes.acceptedWaste}</> : null}
                {typeof record.attributes.sourceStatus === "string" ? <><br />Statut indiqué: {record.attributes.sourceStatus}</> : null}
                {source ? <><br />{source.publisher} · {source.license}<br />Données mises à jour le {displayDate(source.catalogueModifiedAt)}<br /><a href={source.url} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">Détails Paris Data : {source.dataset}</a></> : null}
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
                <strong>Signalement de propreté : {record.label}</strong><br />Observation du {displayDate(record.observedAt)}
                <br />{displayObservationAge(record.observedAt, parisData?.generatedAt)}. Ces signalements peuvent dater d’environ trois mois; la situation a pu évoluer.
                {typeof record.attributes.address === "string" ? <><br />{record.attributes.address}</> : null}
                {source ? <><br />{source.publisher} · {source.license}<br />Données mises à jour le {displayDate(source.catalogueModifiedAt)}<br /><a href={source.url} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">Détails Paris Data : {source.dataset}</a></> : null}
              </Tooltip>
            </CircleMarker>;
          })}
        </MarkerClusterGroup>
      </MapContainer>
    </div>
    <p className="text-xs text-slate-700">Les lieux et équipements viennent d’ADEME/SINOE et de Paris Data. Les signalements « Dans Ma Rue » (rose) sont datés et distincts des actions CleanMyMap. {infrastructure.length.toLocaleString("fr-FR")} équipements Paris Data · {reports.length.toLocaleString("fr-FR")} signalements.</p>
    {bounds ? <p className="text-xs text-sky-900">{snapshot.facilities.length.toLocaleString("fr-FR")} lieux répertoriés · liste partielle</p> : <p className="text-xs text-sky-900">Aucun lieu logistique répertorié à Paris.</p>}
    <p role={stale ? "alert" : "status"} className={`text-xs ${stale ? "font-semibold text-amber-900" : "text-slate-700"}`}>
      {stale ? "Données de plus de 45 jours : les horaires ou services peuvent avoir changé." : "Données consultées le "}{!stale ? new Date(snapshot.retrievedAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : null}
    </p>
    <p className="text-xs text-slate-700">Données ADEME mises à jour le {new Date(snapshot.sources.ademeQfdmo.updatedAt).toLocaleDateString("fr-FR")} · SINOE le {new Date(snapshot.sources.sinoeDma.updatedAt).toLocaleDateString("fr-FR")}.</p>
    <p role={parisDataStale ? "alert" : "status"} className={`text-xs ${parisDataStale ? "font-semibold text-amber-900" : "text-slate-700"}`}>
      {parisDataStale ? "Signalements Paris Data indisponibles ou datés de plus de 45 jours; la situation a pu évoluer." : <>Signalements Paris Data observés du {displayDate(parisData?.sources.find((source) => source.family === "dmrWaste")?.observationWindow?.startDate)} au {displayDate(parisData?.sources.find((source) => source.family === "dmrWaste")?.observationWindow?.endDate)}.</>}
    </p>
    <p className="text-xs text-slate-700"><a href="https://quefairedemesdechets.ademe.fr/" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint" className="underline">Que faire de mes objets &amp; déchets - ADEME</a> · données reprises le {new Date(snapshot.retrievedAt).toLocaleDateString("fr-FR")} · attribution affichée pour chaque lieu (Licence Ouverte 2.0). <a href="https://data.ademe.fr/datasets/sinoe-%28r%29-annuaire-des-decheteries-dma" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint" className="underline">ADEME SINOE® Annuaire des déchèteries DMA</a> (Licence Ouverte). Vérifiez les conditions d’accueil directement auprès du lieu.</p>
  </section>;
}
