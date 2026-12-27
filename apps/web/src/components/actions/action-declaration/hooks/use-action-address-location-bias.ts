import { useState } from "react";
import type { GeoAddressBias } from "@/lib/geo/address-suggestions";

export function useActionAddressLocationBias(qaPreview: boolean) {
  const [locationBias, setLocationBias] = useState<GeoAddressBias | undefined>();
  const [locationError, setLocationError] = useState<string | null>(null);

  function requestLocationBias() {
    if (qaPreview) {
      setLocationError("La géolocalisation est désactivée dans l’aperçu QA.");
      return;
    }
    setLocationError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("La géolocalisation n’est pas disponible sur cet appareil.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // Reduced precision prioritizes nearby suggestions and stays in component memory.
        setLocationBias({
          latitude: Math.round(position.coords.latitude * 1000) / 1000,
          longitude: Math.round(position.coords.longitude * 1000) / 1000,
        });
        setLocationError(null);
      },
      () => setLocationError("Position indisponible ou accès refusé. La recherche reste disponible."),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  }

  return { locationBias, locationError, requestLocationBias };
}
