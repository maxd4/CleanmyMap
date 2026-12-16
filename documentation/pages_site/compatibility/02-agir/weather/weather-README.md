# Météo — `COMPATIBILITY_REDIRECT`

## Fiche de compatibilité

- **Route historique** : `/sections/weather`
- **Cible actuelle** : `/actions/new?panel=meteo`
- **Statut** : `COMPATIBILITY_REDIRECT`, hors registry CURRENT et hors navigation
- **Famille** : Agir
- **Accès runtime** : `public-visible` ; redirection vers le panneau météo public de `/actions/new`
- **Palette runtime** : agir / emerald
- **Exception page-family** : `weather-operations`

## Sources principales

```txt
apps/web/src/app/(app)/sections/[sectionId]/page.tsx (redirection)
apps/web/src/components/sections/rubriques/weather/weather-section.tsx
apps/web/src/components/sections/rubriques/weather/weather-location-picker.tsx
apps/web/src/components/sections/rubriques/weather/use-weather-data.ts
apps/web/src/components/sections/rubriques/weather/weather-section.preparation.tsx
apps/web/src/components/sections/rubriques/weather/weather-section.preparation-controls.tsx
```

## Objectif utilisateur

Préparer une action de terrain avec la météo réelle du lieu choisi.

La page sert à :

1. choisir une commune, une ville ou un lieu précis ;
2. consulter les prévisions horaires sur 7 jours ;
3. repérer un créneau favorable selon les données ;
4. adapter la durée et le kit ;
5. vérifier les repères de prudence avant le départ.

Les données météo affichées sont des observations et des prévisions fournies
par le service météo. Les niveaux, durées et listes d’équipement sont des
calculs et des repères indicatifs internes destinés à aider la préparation.
Ils ne constituent ni une prescription officielle, ni une règle réglementaire
ou médicale : l’utilisateur décide selon le terrain, l’équipe et les
conditions réelles.

La météo courante reste distincte du jour prévisionnel sélectionné. Les
fenêtres et recommandations visibles utilisent uniquement les heures locales
le fuseau IANA validé de l’action correspondant à ce jour et à ce lieu vérifié ; une localisation
non géocodée ou une date hors horizon conserve un état explicite sans météo de
fallback.

Les niveaux, durées et listes d’équipement sont dérivés par `evaluateWeatherRisk` et les helpers de préparation ; ils ne déduisent ni le relief, ni l'état du sol, ni l'accessibilité ou un niveau d'effort réel. Une date hors horizon Open-Meteo conserve l'état `Prévision indisponible`, et une saisie sans géocodage vérifié affiche `Localisation à préciser` sans prévision sur les coordonnées nationales par défaut.

## Contrat runtime

- `ActionCreationShell` rend `WeatherSection` dans le panneau `meteo`.
- `/sections/weather` et `/sections/guide` redirigent vers `/actions/new?panel=meteo`.
- La page est visible sans compte.
- L'état `access refused` n'est pas un état normal de cette surface.
- Les données météo proviennent d'Open-Meteo et d'une résolution locale puis distante des lieux.
- La localisation initiale peut venir de la préférence utilisateur, d'un choix manuel stocké ou de la géolocalisation si elle est autorisée.
- Les suggestions de lieu utilisent un debounce de 220 ms et le cache SWR partagé de la surface ; une recherche devenue obsolète est annulée et sa réponse ne peut pas remplacer la recherche courante. Une indisponibilité distante conserve uniquement un fallback local réellement disponible, sinon l'état d'erreur reste explicite.

## Structure UI

- hero centré ;
- lieu sélectionné ;
- sélecteur de lieu ;
- carte de repères indicatifs ;
- prévisions horaires ;
- créneaux favorables selon les données ;
- préparation et logistique ;
- conseils de prudence et de sécurité.

## États à documenter

```txt
loading
empty
error
ready
```

## Statut documentaire

```txt
Le moteur météo reste en place et est réutilisé par l’étape `Préparation` du
workflow canonique `/actions/new`. `/sections/weather` est son point d’entrée
d’orchestration ; il ne crée ni second moteur météo ni second modèle d’action.
La checklist de matériel est validable et l’indisponibilité météo reste un
état dégradé explicite, sans donnée inventée.
Les anciennes URLs sont conservées comme redirections de compatibilité.
```

## Références

- [Objectifs non pertinents](./weather-objectifs-non-pertinents.md)
