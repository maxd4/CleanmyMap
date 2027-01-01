import { formatPreviousHandleSuffix } from "@/lib/profiles";

/** Renders a current public label and its active previous-handle hint separately. */
export function IdentityName({
  label,
  previousHandle,
  className,
  suffixClassName,
}: {
  label: string;
  previousHandle?: string | null;
  className?: string;
  suffixClassName?: string;
}) {
  const suffix = formatPreviousHandleSuffix(previousHandle);
  return (
    <span className={className}>
      {label}
      {suffix ? <span className={suffixClassName ?? "ml-1 text-slate-500"}>{suffix}</span> : null}
    </span>
  );
}
