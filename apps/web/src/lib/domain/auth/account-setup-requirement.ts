export type AccountSetupRequirement = {
  requiresSetup: boolean;
  setupCompleted: boolean;
  createdAt: number | null;
  setupVersion: number | null;
  reason: "initial_setup" | "schema_update" | null;
};
