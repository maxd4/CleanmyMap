import { describe, expect, it } from "vitest";
import { buildActionDataContract, type ActionDataContract } from "@/lib/actions/data-contract";
import { buildReportDepartmentOptions, DEFAULT_REPORT_SELECTION, filterContractsByReportSelection, normalizeReportSelection } from "./report-selection";

function contract(
  id: string,
  values: {
    location?: ActionDataContract["location"];
    metadata?: Pick<ActionDataContract["metadata"], "organizerType">;
  } = {},
): ActionDataContract {
  const location = values.location ?? { label: "Paris", latitude: null, longitude: null, departmentCode: "75", departmentName: "Paris" };
  const base = buildActionDataContract({
    id,
    type: "action",
    status: "approved",
    source: "public.actions",
    observedAt: "2026-01-02",
    createdAt: null,
    locationLabel: location.label,
    latitude: location.latitude,
    longitude: location.longitude,
    departmentCode: location.departmentCode,
    departmentName: location.departmentName,
    organizerType: values.metadata?.organizerType ?? "association",
  });
  return { ...base, location };
}

describe("report selection", () => {
  it("keeps legacy requests at the unfiltered default", () => {
    expect(normalizeReportSelection(undefined)).toEqual(DEFAULT_REPORT_SELECTION);
  });

  it("combines confirmed registration, organizer type and supported department filters", () => {
    const contracts = [
      contract("registered", { location: { label: "Paris", latitude: null, longitude: null, departmentCode: "75", departmentName: "Paris" } }),
      contract("organizer-only", { location: { label: "Paris", latitude: null, longitude: null, departmentCode: "75", departmentName: "Paris" }, metadata: { organizerType: "association" } }),
      contract("wrong-organizer", { location: { label: "Paris", latitude: null, longitude: null, departmentCode: "75", departmentName: "Paris" }, metadata: { organizerType: "company" } }),
      contract("overseas", { location: { label: "Pointe-à-Pitre", latitude: null, longitude: null, departmentCode: "971", departmentName: "Guadeloupe" } }),
    ];
    const selection = normalizeReportSelection({ version: "report-selection-v1", who: { confirmedRegistrationsOnly: true, organizerTypes: ["association"] }, where: { departmentCodes: ["75", "971"] } });
    expect(filterContractsByReportSelection(contracts, selection, new Set(["registered", "wrong-organizer"])).map(({ id }) => id)).toEqual(["registered"]);
    expect(buildReportDepartmentOptions(contracts).map(({ code }) => code)).toEqual(["75", "971"]);
  });

  it("rejects an unsupported organizer type or malformed selection", () => {
    expect(() => normalizeReportSelection({ version: "report-selection-v1", who: { confirmedRegistrationsOnly: false, organizerTypes: ["creator"] }, where: { departmentCodes: [] } })).toThrow();
  });
});
