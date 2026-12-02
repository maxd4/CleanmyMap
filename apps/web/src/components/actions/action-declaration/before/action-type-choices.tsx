import Link from "next/link";
import type { FormState } from "../model";

export type ActionTypeChoice = "cleanwalk" | "plogging";

export function getActionTypeFormUpdates(choice: ActionTypeChoice): Partial<FormState> {
  return {
    plannedObjective: "nettoyage",
    plogging: choice === "plogging",
  };
}

type Props = {
  plannedObjective: FormState["plannedObjective"];
  plogging: boolean;
  onChange: (choice: ActionTypeChoice) => void;
};

export function ActionTypeChoices({ plannedObjective, plogging, onChange }: Props) {
  const selected = plannedObjective === "nettoyage" ? (plogging ? "plogging" : "cleanwalk") : null;
  return (
    <fieldset className="space-y-2 md:col-span-2">
      <legend className="cmm-field-label">Type d’action</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold text-emerald-950 transition focus-within:ring-2 focus-within:ring-emerald-600 ${selected === "cleanwalk" ? "border-emerald-600 bg-emerald-50" : "border-slate-300 bg-white hover:border-emerald-500"}`}>
          <input type="radio" name="action-type-choice" value="cleanwalk" checked={selected === "cleanwalk"} onChange={() => onChange("cleanwalk")} className="accent-emerald-700" />
          Cleanwalk
        </label>
        <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold text-emerald-950 transition focus-within:ring-2 focus-within:ring-emerald-600 ${selected === "plogging" ? "border-emerald-600 bg-emerald-50" : "border-slate-300 bg-white hover:border-emerald-500"}`}>
          <input type="radio" name="action-type-choice" value="plogging" checked={selected === "plogging"} onChange={() => onChange("plogging")} className="accent-emerald-700" />
          Plogging
        </label>
        <Link href="/signalement" className="flex min-h-11 items-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-950 transition hover:border-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
          Lieu propre <span className="ml-auto text-xs font-medium text-slate-600">Formulaire dédié →</span>
        </Link>
      </div>
    </fieldset>
  );
}
