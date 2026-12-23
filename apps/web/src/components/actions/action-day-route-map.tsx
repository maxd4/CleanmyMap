"use client";

import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { CMM_LEAFLET_MAP_OPTIONS } from "@/components/maps/leaflet-config";
import type { ActionDayBriefing } from "@/lib/actions/day-briefing-http";

type GroupRoute = ActionDayBriefing["action"]["route"]["groups"][number];

function FitGroupRoutes({ groups }: { groups: GroupRoute[] }) {
  const map = useMap();
  useEffect(() => {
    const points = groups.flatMap((group) => group.coordinates);
    if (points.length >= 2) map.fitBounds(points, { padding: [20, 20], maxZoom: 16, animate: false });
  }, [groups, map]);
  return null;
}

const GROUP_COLORS = ["#047857", "#2563eb", "#7c3aed", "#c2410c", "#be123c", "#0e7490"];

export function ActionDayRouteMap({ groups }: { groups: GroupRoute[] }) {
  if (groups.length === 0) return null;
  return (
    <section aria-label="Parcours opérationnels par groupe" className="space-y-2">
      <div className="h-64 overflow-hidden rounded-2xl border border-emerald-200 bg-slate-100 print:hidden">
        <MapContainer {...CMM_LEAFLET_MAP_OPTIONS} center={groups[0]!.coordinates[0]!} zoom={13} className="h-full w-full" scrollWheelZoom>
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png" maxZoom={18} />
          <FitGroupRoutes groups={groups} />
          {groups.map((group, index) => <Polyline key={group.routeId} positions={group.coordinates} pathOptions={{ color: GROUP_COLORS[index % GROUP_COLORS.length], weight: 5, opacity: 0.9 }} />)}
          {groups.map((group, index) => group.meetingPoint ? <CircleMarker key={`${group.routeId}-meeting-point`} center={group.meetingPoint.coordinates} radius={8} pathOptions={{ color: "#78350f", fillColor: GROUP_COLORS[index % GROUP_COLORS.length], fillOpacity: 1, weight: 3 }}>
            <Tooltip direction="top" offset={[0, -8]} permanent>{`Rendez-vous · groupe ${group.groupIndex}`}</Tooltip>
          </CircleMarker> : null)}
        </MapContainer>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2" aria-label="Détail des tracés prévus">
        {groups.map((group, index) => {
          const first = group.coordinates[0];
          const last = group.coordinates.at(-1);
          return <li key={group.routeId} className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800">
            <span className="font-bold" style={{ color: GROUP_COLORS[index % GROUP_COLORS.length] }}>Groupe {group.groupIndex}</span>
            {first && last ? <span className="block text-xs text-slate-600">Départ {first[0].toFixed(5)}, {first[1].toFixed(5)} · arrivée {last[0].toFixed(5)}, {last[1].toFixed(5)}</span> : null}
            {group.meetingPoint ? <span className="block text-xs font-semibold text-amber-900">Rendez-vous intermédiaire {group.meetingPoint.coordinates[0].toFixed(5)}, {group.meetingPoint.coordinates[1].toFixed(5)}</span> : null}
            <span className="block text-xs text-slate-600">Tracé planifié · à vérifier sur place</span>
          </li>;
        })}
      </ul>
    </section>
  );
}
