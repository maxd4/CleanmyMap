export function FounderSignature({
  label,
  text = "Maxence Deroome, alias IMU",
}: {
  label: string;
  text?: string;
}) {
  return (
    <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center font-semibold tracking-wide text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <span className="sr-only">{label}: </span>
      <span>{text}</span>
    </p>
  );
}
