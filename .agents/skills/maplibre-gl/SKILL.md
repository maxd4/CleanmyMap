---
name: maplibre-gl
description: "Use when building, migrating, or debugging MapLibre GL JS v6 or Leaflet maps, GeoJSON coordinates, tile sources, clustering, style layers, and route rendering."
category: external-reference
risk: low
source: https://github.com/maplibre/maplibre-agent-skills
tags: "[maps, maplibre, leaflet, geojson, tiles]"
---

# MapLibre GL JS v6 & Leaflet

> Provenance : adapté de `https://github.com/maplibre/maplibre-agent-skills` (`maplibre-v6-migration`, `maplibre-source-wiring`) pour CleanMyMap (`maplibre-gl 6.19.0`, `leaflet 1.9.4`, `react-leaflet 5.0.0`).

## Pièges MapLibre GL JS v6 (éviter les défauts v5)

- **ESM uniquement** : pas de `require()` ni d'import par défaut ; utiliser des imports nommés (`import { Map } from "maplibre-gl"`).
- **Worker bundler** : configurer `setWorkerUrl()` si le bundler ne résout pas le worker automatiquement.
- **Types d'événements** : `MapDataEvent` est scindé en `MapSourceDataEvent` et `MapStyleDataEvent`.
- **Images manquantes** : utiliser `setMissingStyleImageResolver` au lieu des anciens hacks `styleimagemissing`.
- **APIs internes** : ne pas dépendre de `map.transform` (supprimé en v6).

## Diagnostic source muette (aucune erreur console)

1. **`url` TileJSON vs `tiles`** : ne pas mélanger un endpoint TileJSON et un gabarit `{z}/{x}/{y}` manuel.
2. **`source-layer`** : le nom doit correspondre exactement au schéma des tuiles vectorielles (sensible à la casse).
3. **Ordre des couches** : insérer les couches données **sous** les labels (`beforeId`) pour ne pas masquer les noms de rues.
4. **Identifiants pour `setFeatureState`** : vérifier `promoteId` si les tuiles n'exposent pas d'ID entier top-level.
5. **Tuiles raster/vectorielles** : vérifier CORS, `glyphs`, `sprite`, et `tileSize` (256 vs 512).

## Rappels Leaflet & coordonnées CleanMyMap

- **Ordre des coordonnées** : Leaflet attend `[lat, lng]`, GeoJSON / MapLibre attendent `[lng, lat]`. Toujours vérifier la frontière.
- **Cycle de vie** : détruire proprement l'instance de carte au démontage, éviter le double init React 19 Strict Mode, et garder un conteneur à hauteur explicite.
- **Clustering et densité** : limiter le clustering (`react-leaflet-cluster`) aux collections suffisantes ; ne jamais présenter un point isolé comme une distribution ou carte de densité.
- **Droits et attribution** : conserver les attributions de fond de carte ; ne jamais embarquer de carte/tuile externe dans un export sans droits vérifiés (`cleanmymap-reports`).
