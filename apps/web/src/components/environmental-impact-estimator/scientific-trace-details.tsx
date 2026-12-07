import type { ReactNode } from "react";

type TraceValue = null | undefined | string | number | boolean | TraceValue[] | { readonly [key: string]: TraceValue };

function labelFor(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^./, (letter) => letter.toLocaleUpperCase("fr-FR"));
}

function renderValue(value: TraceValue, key: string, depth: number): ReactNode {
  if (value == null) return <span className="text-slate-500">Indisponible (NA)</span>;
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value)) return <a className="break-all text-rose-800 underline" href={value} target="_blank" rel="noreferrer">{value}</a>;
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-slate-500">—</span>;
    return <ul className="mt-1 list-disc space-y-1 pl-5">{value.map((item, index) => <li key={`${key}-${index}`}>{renderValue(item, `${key}-${index}`, depth + 1)}</li>)}</ul>;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return <span className="text-slate-500">—</span>;
  return <dl className={`grid gap-x-4 gap-y-2 ${depth === 0 ? "sm:grid-cols-2" : "grid-cols-1"}`}>
    {entries.map(([childKey, child]) => <div key={childKey} className="min-w-0 rounded-md bg-slate-50 p-2">
      <dt className="text-xs font-semibold text-slate-600">{labelFor(childKey)}</dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{renderValue(child as TraceValue, childKey, depth + 1)}</dd>
    </div>)}
  </dl>;
}

export function ScientificTraceDetails({ trace, isFrench = true }: { trace: unknown; isFrench?: boolean }) {
  if (!trace || typeof trace !== "object") return null;
  return <div className="mt-3 space-y-3">
    <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
      {renderValue(trace as TraceValue, "trace", 0)}
    </div>
    <details className="rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer font-semibold">{isFrench ? "Trace structurée complète" : "Complete structured trace"}</summary>
      <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-700">{JSON.stringify(trace, null, 2)}</pre>
    </details>
  </div>;
}
