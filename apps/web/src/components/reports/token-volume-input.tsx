"use client";

import { useEffect, useRef, useState } from "react";
import { formatTokenVolume, parseTokenVolume, readableTokenUnit, type TokenVolumeUnit } from "./token-volume";

const labels = {
  fr: { unit: "Unité", tokens: "Tokens", thousands: "Milliers", millions: "Millions", billions: "Milliards", percent: "%", actual: "tokens réels", invalid: "Valeur invalide : saisissez un nombre décimal qui donne un nombre entier de tokens dans cette unité.", unknown: "NA tokens", denominator: "% des tokens de référence" },
  en: { unit: "Unit", tokens: "Tokens", thousands: "Thousands", millions: "Millions", billions: "Billions", percent: "%", actual: "actual tokens", invalid: "Invalid value: enter a decimal that converts to a whole token count in this unit.", unknown: "NA tokens", denominator: "% of reference tokens" },
} as const;

export function TokenVolumeInput({ label, value, onChange, locale = "fr", allowPercent = false, referenceTotal = null, denominatorLabel, sourceKey, initialUnit, initialAmount, onPercentChange, onUnitChange }: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  locale?: "fr" | "en";
  allowPercent?: boolean;
  referenceTotal?: number | null;
  denominatorLabel?: string;
  sourceKey?: string | number | null;
  initialUnit?: TokenVolumeUnit;
  initialAmount?: string;
  onPercentChange?: (value: number | null) => void;
  onUnitChange?: (unit: TokenVolumeUnit) => void;
}) {
  const fr = locale === "fr";
  const t = labels[fr ? "fr" : "en"];
  const validValue = Number.isSafeInteger(value) && value !== null ? value : null;
  const [unit, setUnit] = useState<TokenVolumeUnit>(() => initialUnit ?? readableTokenUnit(validValue));
  const [amount, setAmount] = useState(() => initialAmount ?? formatTokenVolume(validValue, readableTokenUnit(validValue)));
  const [invalid, setInvalid] = useState(false);
  const lastReported = useRef<number | null>(value);
  const priorSource = useRef(sourceKey);
  const onChangeRef = useRef(onChange);
  const onPercentChangeRef = useRef(onPercentChange);

  useEffect(() => { onChangeRef.current = onChange; onPercentChangeRef.current = onPercentChange; }, [onChange, onPercentChange]);

  useEffect(() => {
    const sourceChanged = !Object.is(priorSource.current, sourceKey);
    priorSource.current = sourceKey;
    if (!sourceChanged && Object.is(value, lastReported.current)) return;
    lastReported.current = value;
    if (sourceChanged || unit !== "PERCENT") {
      const nextUnit = initialUnit ?? readableTokenUnit(validValue);
      setUnit(nextUnit);
      const nextAmount = nextUnit === "PERCENT" ? (initialAmount ?? "") : formatTokenVolume(validValue, nextUnit);
      setAmount(nextAmount);
    }
  }, [value, sourceKey, unit, validValue, initialAmount, initialUnit]);

  useEffect(() => {
    if (unit !== "PERCENT") return;
    if (referenceTotal === null || !amount.trim()) {
      lastReported.current = null;
      onChangeRef.current(null);
      return;
    }
    try {
      const next = parseTokenVolume(amount, "PERCENT", referenceTotal);
      lastReported.current = next;
      onChangeRef.current(next);
      onPercentChangeRef.current?.(Number(amount.trim().replace(",", ".")));
    } catch { onChangeRef.current(Number.NaN); onPercentChangeRef.current?.(Number.NaN); }
  }, [referenceTotal, sourceKey, unit, amount]);

  function changeUnit(next: TokenVolumeUnit) {
    if ((next === "PERCENT" && !allowPercent) || next === unit) return;
    onUnitChange?.(next);
    if (next === "PERCENT") {
      setUnit(next); setAmount(""); setInvalid(false); lastReported.current = null; onChange(null); onPercentChange?.(null);
      return;
    }
    const nextAmount = formatTokenVolume(validValue, next);
    setUnit(next); setAmount(nextAmount); setInvalid(false);
    try {
      const converted = parseTokenVolume(nextAmount, next, null);
      lastReported.current = converted; onChange(converted);
    } catch { lastReported.current = Number.NaN; setInvalid(true); onChange(Number.NaN); }
  }

  function changeAmount(nextAmount: string) {
    setAmount(nextAmount);
    try {
      const next = parseTokenVolume(nextAmount, unit, referenceTotal);
      lastReported.current = next; setInvalid(false); onChange(next);
      if (unit === "PERCENT") onPercentChange?.(nextAmount.trim() ? Number(nextAmount.trim().replace(",", ".")) : null);
    } catch {
      lastReported.current = Number.NaN; setInvalid(true); onChange(Number.NaN);
      if (unit === "PERCENT") onPercentChange?.(Number.NaN);
    }
  }

  const actual = value === null && !amount.trim() && unit !== "PERCENT" ? (fr ? "En attente" : "Awaiting input")
    : Number.isSafeInteger(validValue) && validValue !== null
    ? new Intl.NumberFormat(fr ? "fr-FR" : "en-US").format(validValue)
    : t.unknown;
  const unitOptions: Array<[TokenVolumeUnit, string]> = [
    ["TOKENS", t.tokens], ["THOUSANDS", t.thousands], ["MILLIONS", t.millions], ["BILLIONS", t.billions],
    ...(allowPercent ? [["PERCENT", t.percent] as [TokenVolumeUnit, string]] : []),
  ];
  return <label data-token-volume="true" className="grid min-w-0 gap-1 text-sm text-slate-800 dark:text-slate-100">
    <span>{label}</span>
    <span className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
      <input type="text" inputMode="decimal" value={amount} aria-invalid={invalid} onChange={(event) => changeAmount(event.target.value)} className="min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" />
      <select aria-label={`${label} — ${t.unit}`} value={unit} onChange={(event) => changeUnit(event.target.value as TokenVolumeUnit)} className="min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-slate-950">
        {unitOptions.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select>
    </span>
    <span aria-live="polite" className="text-xs text-slate-500">{unit === "PERCENT" ? `${denominatorLabel ?? t.denominator}: ` : ""}{actual} · {t.actual}</span>
    {invalid && <span role="alert" className="text-xs font-medium text-red-800">{t.invalid}</span>}
  </label>;
}
