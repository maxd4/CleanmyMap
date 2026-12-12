export type PersonalAiLedgerRow = {
  id: string;
  status: "ACTIVE" | "EXCLUDED";
  period_start_utc: string | null;
  period_end_utc: string | null;
  declaration: unknown;
  snapshot: unknown;
  methodology_version: string;
  factor_version: string;
  source_identity_hash?: string | null;
  cost_amount?: number | string | null;
  cost_currency?: string | null;
  quick_scenario?: Record<string, unknown> | null;
};

export type PersonalAiMonthAggregate = {
  monthUtc: string;
  declarations: number;
  incompleteDeclarations: number;
  unknownTokenDeclarations: number;
  unknownCostDeclarations: number;
  activityOnlyDeclarations: number;
  logicalTokens: number | null;
  requests: number | null;
  costs: Record<string, number>;
  energyByBoundary: Record<string, number>;
  operationalCo2eByMethodFactor: Record<string, number>;
  totalWaterLitersByMethodFactor: Record<string, number>;
  excludedDeclarations: number;
  unattributedCrossMonthDeclarations: number;
};

const monthKey = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;

function finite(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function addKnown(current: number | null, next: number | null): number | null {
  return next === null ? current : (current ?? 0) + next;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function aggregatePersonalAiMonths(rows: readonly PersonalAiLedgerRow[]): PersonalAiMonthAggregate[] {
  const byMonth = new Map<string, PersonalAiMonthAggregate>();
  const seen = new Set<string>();
  const month = (key: string) => {
    let value = byMonth.get(key);
    if (!value) {
      value = { monthUtc: key, declarations: 0, incompleteDeclarations: 0, unknownTokenDeclarations: 0, unknownCostDeclarations: 0, activityOnlyDeclarations: 0,
        logicalTokens: null, requests: null, costs: {}, energyByBoundary: {}, operationalCo2eByMethodFactor: {},
        totalWaterLitersByMethodFactor: {}, excludedDeclarations: 0,
        unattributedCrossMonthDeclarations: 0 };
      byMonth.set(key, value);
    }
    return value;
  };

  for (const row of rows) {
    const identity = row.source_identity_hash ? `source:${row.source_identity_hash}` : `row:${row.id}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    if (row.status !== "ACTIVE") {
      const start = row.period_start_utc ? new Date(row.period_start_utc) : null;
      if (start && Number.isFinite(start.getTime())) month(monthKey(start)).excludedDeclarations += 1;
      continue;
    }
    if (!row.period_start_utc || !row.period_end_utc) continue;
    const start = new Date(row.period_start_utc);
    const end = new Date(row.period_end_utc);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) continue;
    const startMonth = monthKey(start);
    const endProbe = new Date(end.getTime() - 1);
    const endMonth = monthKey(endProbe);
    if (startMonth !== endMonth) {
      const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
      const lastMonth = new Date(Date.UTC(endProbe.getUTCFullYear(), endProbe.getUTCMonth(), 1));
      for (let count = 0; cursor <= lastMonth && count < 1200; count += 1) {
        month(monthKey(cursor)).unattributedCrossMonthDeclarations += 1;
        cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      }
      continue;
    }
    const aggregate = month(startMonth);
    aggregate.declarations += 1;
    const declaration = record(row.declaration);
    const tokens = record(declaration.tokens);
    // logicalTotal is normalized once; cache and reasoning subtotals are never added again.
    const tokenTotal = finite(tokens.logicalTotal ?? tokens.aggregateTotal);
    aggregate.logicalTokens = addKnown(aggregate.logicalTokens, tokenTotal);
    if (tokenTotal === null) aggregate.unknownTokenDeclarations += 1;
    const requestCount = finite(declaration.requestCount);
    aggregate.requests = addKnown(aggregate.requests, requestCount);
    if (tokenTotal === null && (row.quick_scenario !== null && row.quick_scenario !== undefined || record(declaration.quickScenario).sourceKind === "SELF_REPORTED_CHAT_USAGE")) {
      aggregate.activityOnlyDeclarations += 1;
    }
    const physicalTotals = record(record(row.snapshot).physicalTotals);
    const hasUnknown = tokenTotal === null || requestCount === null || physicalTotals.operationalKgCo2e == null;
    if (hasUnknown) aggregate.incompleteDeclarations += 1;
    const methodFactorKey = `${row.methodology_version}/${row.factor_version}`;
    const operational = finite(physicalTotals.operationalKgCo2e);
    if (operational !== null) aggregate.operationalCo2eByMethodFactor[methodFactorKey] = (aggregate.operationalCo2eByMethodFactor[methodFactorKey] ?? 0) + operational;
    const water = finite(physicalTotals.totalWaterLiters);
    if (water !== null) aggregate.totalWaterLitersByMethodFactor[methodFactorKey] = (aggregate.totalWaterLitersByMethodFactor[methodFactorKey] ?? 0) + water;
    const amount = finite(row.cost_amount);
    if (amount !== null && row.cost_currency && /^[A-Z]{3}$/.test(row.cost_currency)) {
      aggregate.costs[row.cost_currency] = (aggregate.costs[row.cost_currency] ?? 0) + amount;
    } else aggregate.unknownCostDeclarations += 1;
    const energyRecord = record(declaration.energy);
    const energy = finite(energyRecord.kwh);
    const boundary = energyRecord.boundary;
    if (energy !== null && typeof boundary === "string") {
      aggregate.energyByBoundary[boundary] = (aggregate.energyByBoundary[boundary] ?? 0) + energy;
    }
  }
  return [...byMonth.values()].sort((a, b) => a.monthUtc.localeCompare(b.monthUtc));
}

export function evaluatePersonalAiBudget(params: {
  target: number | null;
  used: number | null;
  alertEnabled: boolean;
  alertPercent: number;
}): { state: "ABSENT" | "KNOWN" | "UNKNOWN_USAGE"; remaining: number | null; thresholdReached: boolean; exceeded: boolean } {
  if (params.target === null) return { state: "ABSENT", remaining: null, thresholdReached: false, exceeded: false };
  if (!Number.isFinite(params.target) || params.target < 0) throw new RangeError("Invalid budget target");
  if (params.used === null || !Number.isFinite(params.used) || params.used < 0) {
    return { state: "UNKNOWN_USAGE", remaining: null, thresholdReached: false, exceeded: false };
  }
  const exceeded = params.used > params.target;
  const thresholdReached = params.alertEnabled && (params.target === 0 ? exceeded : params.used / params.target * 100 >= params.alertPercent);
  return { state: "KNOWN", remaining: Math.max(0, params.target - params.used), thresholdReached, exceeded };
}

export function resolvePersonalAiBudgetUsage(params: {
  aggregate: PersonalAiMonthAggregate | undefined;
  complete: boolean;
  loading: boolean;
  error: boolean;
  metric: "TOKENS" | "COST";
  currency?: string;
}): number | null {
  if (!params.complete || params.loading || params.error || (params.aggregate?.unattributedCrossMonthDeclarations ?? 0) > 0) return null;
  if (params.metric === "TOKENS") {
    if ((params.aggregate?.unknownTokenDeclarations ?? 0) > 0) return null;
    return params.aggregate?.logicalTokens ?? 0;
  }
  if ((params.aggregate?.unknownCostDeclarations ?? 0) > 0) return null;
  return params.aggregate?.costs[params.currency ?? ""] ?? 0;
}
