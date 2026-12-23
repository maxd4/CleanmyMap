import type { AccountSetupRequirement } from "./account-setup-requirement";
import type { UserLocationPreferences } from "@/lib/user-location-preference";
import type { AppProfile, AppRoleLabel, DisplayNameMode } from "@/lib/profiles";
import type { AgeBand } from "@/lib/minor-consent";

export type AccountCompletionGateState = {
  requirement: AccountSetupRequirement;
  role: AppRoleLabel;
  currentProfile: AppProfile;
  clerkReachable: boolean;
  initialHandle?: string | null;
  initialDisplayNameMode?: DisplayNameMode;
  initialAgeBand?: AgeBand;
  initialArrondissement: number | null;
  initialLocationType: "residence" | "work" | null;
  initialResidence?: UserLocationPreferences["residence"];
  initialWork?: UserLocationPreferences["work"];
};
