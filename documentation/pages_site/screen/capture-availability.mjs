export function resolveCaptureViewAvailability(record, view, local = {}) {
  const missing = [];
  const params = { ...record.fixture?.dynamicParams, ...(local.params ?? {}) };
  for (const [name, value] of Object.entries(params)) if ((value ?? null) === null || String(value).trim() === "") missing.push(`path:${name}`);
  for (const requirement of record.fixture?.businessRequirements ?? []) if (local.businessFixtures?.[requirement] !== true) missing.push(`business:${requirement}`);
  for (const requirement of view.fixture?.businessRequirements ?? view.businessRequirements ?? []) if (local.businessFixtures?.[requirement] !== true) missing.push(`business:${requirement}`);
  for (const key of Object.keys(view.fixture?.queryParams ?? {})) {
    const value = local.params?.[key];
    if ((typeof value !== "string" && typeof value !== "number") || String(value).trim() === "") missing.push(`query:${key}`);
  }
  return { status: missing.length ? "required-before-capture" : "ready-for-authorized-view", missing };
}
