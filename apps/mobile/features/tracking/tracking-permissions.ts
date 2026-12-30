import Constants from "expo-constants";
import * as Location from "expo-location";
import { showGpsPermissionRationale } from "./gps-permission-rationale";
import type { ServiceResult } from "./mission";

export const EXPO_GO_TRACKING_WARNING = "Le GPS en arrière-plan ne fonctionne pas dans Expo Go. Utilise un development build (npx expo run:android ou npx expo run:ios).";

export function backgroundLocationOptions() {
  return {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 5 * 60 * 1000,
    distanceInterval: 50,
    deferredUpdatesInterval: 5 * 60 * 1000,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: "CleanMyMap — Mission en cours",
      notificationBody: "Suivi GPS actif. Vous pouvez éteindre l’écran.",
      notificationColor: "#10b981",
    },
  };
}

export function getBackgroundTrackingWarning(): string | null {
  const appOwnership = (Constants as { appOwnership?: string }).appOwnership;
  const executionEnvironment = (Constants as { executionEnvironment?: string }).executionEnvironment;

  if (appOwnership === "expo" || executionEnvironment === "storeClient") {
    return EXPO_GO_TRACKING_WARNING;
  }

  return null;
}

async function requestPermissions(): Promise<ServiceResult> {
  const trackingWarning = getBackgroundTrackingWarning();
  if (trackingWarning) {
    return { ok: false, error: trackingWarning };
  }

  try {
    const rationaleAccepted = await showGpsPermissionRationale();
    if (!rationaleAccepted) {
      return {
        ok: false,
        error: "Information GPS requise avant de demander les permissions système.",
      };
    }
    const { status: fg } = await Location.requestForegroundPermissionsAsync();
    if (fg !== "granted") {
      return { ok: false, error: "Permission GPS premier plan refusée." };
    }

    const { status: bg } = await Location.requestBackgroundPermissionsAsync();
    if (bg !== "granted") {
      return {
        ok: false,
        error: "Permission GPS arrière-plan refusée. Le suivi s'arrêtera si l'écran est éteint.",
      };
    }

    return { ok: true, data: undefined };
  } catch (error) {
    return {
      ok: false,
      error: `Impossible de vérifier les permissions GPS : ${error instanceof Error ? error.message : "erreur inconnue."}`,
    };
  }
}

export async function requestTrackingPermissions(): Promise<ServiceResult> {
  return requestPermissions();
}
