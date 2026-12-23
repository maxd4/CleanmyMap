export type GitHubRepositoryStats = {
  fullName: string;
  htmlUrl: string;
  isPrivate: boolean;
  defaultBranch: string | null;
  workflowRunsCount30d: number | null;
  dependabotOpenAlertsCount: number | null;
  codeScanningWarningCount: number | null;
  actionsQuotaLabel: string | null;
  actionsNotes: string[];
  source: "api" | "fallback";
};
