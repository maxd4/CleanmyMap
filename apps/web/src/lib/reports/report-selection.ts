import { z } from "zod";
import { ORGANIZER_TYPE_VALUES } from "@/lib/actions/organizer-type";
import type { ActionDataContract } from "@/lib/actions/data-contract";

export const REPORT_SELECTION_VERSION = "report-selection-v1" as const;

export const reportSelectionSchema = z.object({
  version: z.literal(REPORT_SELECTION_VERSION),
  who: z.object({
    confirmedRegistrationsOnly: z.boolean(),
    organizerTypes: z.array(z.enum(ORGANIZER_TYPE_VALUES)).max(ORGANIZER_TYPE_VALUES.length),
  }).strict(),
  where: z.object({
    departmentCodes: z.array(z.string().trim().min(1).max(3)).max(120),
  }).strict(),
}).strict();

export type ReportSelection = z.infer<typeof reportSelectionSchema>;

export const DEFAULT_REPORT_SELECTION: ReportSelection = {
  version: REPORT_SELECTION_VERSION,
  who: { confirmedRegistrationsOnly: false, organizerTypes: [] },
  where: { departmentCodes: [] },
};

export function normalizeReportSelection(value: unknown): ReportSelection {
  return value === undefined ? DEFAULT_REPORT_SELECTION : reportSelectionSchema.parse(value);
}

export function buildReportDepartmentOptions(contracts: readonly ActionDataContract[]) {
  const grouped = new Map<string, { code: string; name: string; count: number }>();
  for (const contract of contracts) {
    const code = contract.location?.departmentCode?.trim() ?? "";
    const name = contract.location?.departmentName?.trim() ?? "";
    if (!code || !name) continue;
    const current = grouped.get(code);
    grouped.set(code, { code, name: current?.name ?? name, count: (current?.count ?? 0) + 1 });
  }
  return [...grouped.values()].sort((left, right) => left.code.localeCompare(right.code, "fr", { numeric: true }) || left.name.localeCompare(right.name, "fr"));
}

export function filterContractsByReportSelection(
  contracts: readonly ActionDataContract[],
  selection: ReportSelection,
  confirmedRegistrationActionIds: ReadonlySet<string>,
): ActionDataContract[] {
  const organizerTypes = new Set(selection.who.organizerTypes);
  const departmentCodes = new Set(selection.where.departmentCodes);
  return contracts.filter((contract) => {
    if (selection.who.confirmedRegistrationsOnly && !confirmedRegistrationActionIds.has(contract.id)) return false;
    if (organizerTypes.size > 0 && (!contract.metadata.organizerType || !organizerTypes.has(contract.metadata.organizerType))) return false;
    if (departmentCodes.size > 0 && (!contract.location.departmentCode || !departmentCodes.has(contract.location.departmentCode))) return false;
    return true;
  });
}
