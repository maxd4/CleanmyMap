import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const trackingServicePath = new URL(
  "../../../../../apps/mobile/features/tracking/tracking-service.ts",
  import.meta.url,
);
const trackingServiceDataPath = new URL(
  "../../../../../apps/mobile/features/tracking/tracking-service-data.ts",
  import.meta.url,
);

it("returns the mission row finalized by the completion UPDATE", () => {
  const source = readFileSync(trackingServicePath, "utf8");
  const dataSource = readFileSync(trackingServiceDataPath, "utf8");

  expect(source).toMatch(/await flushBuffer\([^)]*\)[\s\S]+?updateMissionTerminalStatus\([\s\S]+?"completed"/i);
  expect(dataSource).toMatch(/\.from\(['"]missions['"]\)[\s\S]+?\.update\(\{ status, ended_at:/i);
  expect(dataSource).toMatch(/\.select\(\)[\s\S]+?\.single<Mission>\(\)/i);
  expect(source).not.toMatch(/compute_mission_distance|client\.rpc\(/i);
  expect(source).toMatch(/await clearStoredMissionId\([^)]*\)[\s\S]+?return missionResult;/i);
  expect(source).not.toMatch(/distance_m|duration_s|computeDistance|haversine/i);
});
