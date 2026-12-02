import { Baby, CircleUserRound, PersonStanding, UserRound } from "lucide-react";
import type { AttendanceDemographicCategory } from "@/lib/actions/participation/attendance-demographics";

const CATEGORY_PRESENTATION: Record<AttendanceDemographicCategory, { label: string; Icon: typeof Baby; className: string }> = {
  child: { label: "Enfant", Icon: Baby, className: "text-sky-700" },
  adult: { label: "Adulte", Icon: UserRound, className: "text-slate-600" },
  retired: { label: "Retraité", Icon: PersonStanding, className: "text-amber-700" },
};

export function AttendanceDemographicBadge({ category, forecastDefault = false }: { category: string | null | undefined; forecastDefault?: boolean }) {
  const presentation = category && category in CATEGORY_PRESENTATION
    ? CATEGORY_PRESENTATION[category as AttendanceDemographicCategory]
    : null;
  if (!presentation) return <span className="inline-flex items-center gap-1 text-xs text-slate-500"><CircleUserRound aria-hidden="true" size={16} className="text-slate-400" />Non renseigné</span>;
  const { Icon } = presentation;
  return <span className={`inline-flex items-center gap-1 text-xs ${presentation.className}`}><Icon aria-hidden="true" size={16} />{presentation.label}{forecastDefault ? " · prévision" : ""}</span>;
}

export function AttendanceDemographicCategoryButtons({
  entryLabel,
  category,
  disabled = false,
  onSelect,
}: {
  entryLabel: string;
  category: string | null | undefined;
  disabled?: boolean;
  onSelect: (category: AttendanceDemographicCategory) => void;
}) {
  return <div role="group" aria-label={`Catégorie démographique de ${entryLabel}`} className="flex flex-wrap gap-1">
    {(Object.keys(CATEGORY_PRESENTATION) as AttendanceDemographicCategory[]).map((value) => {
      const { label, Icon, className } = CATEGORY_PRESENTATION[value];
      return <button key={value} type="button" aria-label={`${label} · ${entryLabel}`} aria-pressed={category === value} disabled={disabled} onClick={() => onSelect(value)} className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2 text-xs font-medium disabled:opacity-50 ${category === value ? "border-emerald-600 bg-emerald-50 text-emerald-950" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
        <Icon aria-hidden="true" size={15} className={className} />{label}
      </button>;
    })}
  </div>;
}
