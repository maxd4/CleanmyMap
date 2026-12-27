import type { KeyboardEvent, RefObject } from "react";
import { cn } from "@/lib/utils";
import type { OrganizerType, OrganizerReferenceStatus } from "@/lib/actions/organizer-type";

export type OrganizerComboboxFieldProps = {
  id: string;
  listboxId: string;
  inputRef: RefObject<HTMLInputElement | null>;
  organizerType: OrganizerType | "";
  organizerId: string | null;
  value: string;
  required: boolean;
  invalid: boolean;
  describedBy?: string;
  spontaneous: boolean;
  open: boolean;
  activeOptionId?: string;
  onValueChange: (name: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  compact: boolean;
  label?: string;
  appearance?: "default" | "neutral";
  organizerReferenceStatus?: OrganizerReferenceStatus | null;
};

export function OrganizerComboboxField({
  id, listboxId, inputRef, organizerType, organizerId, value, required, invalid,
  describedBy, spontaneous, open, activeOptionId, onValueChange, onFocus, onBlur,
  onKeyDown, compact, label, appearance = "default", organizerReferenceStatus,
}: OrganizerComboboxFieldProps) {
  const labelClass = compact ? "sr-only" : "block text-xs font-semibold text-emerald-900/75";
  const placeholder = compact
    ? (!organizerType ? "ORGANISATEUR · Choisissez d’abord un type" : spontaneous ? "ORGANISATEUR · Nom ou pseudo du référent" : "ORGANISATEUR · Rechercher ou saisir une structure")
    : (!organizerType ? "Choisissez d’abord un type" : spontaneous ? "Nom ou pseudo du référent" : "Rechercher ou saisir une structure");
  const baseClass = appearance === "neutral"
    ? "bg-white text-slate-950 placeholder:text-slate-500 focus:border-emerald-600 focus:ring-emerald-500/20"
    : "bg-[#F3FBF6] text-emerald-950 placeholder:text-emerald-950 focus:border-emerald-400 focus:ring-emerald-500/15";
  const stateClass = invalid ? "border-rose-400 ring-2 ring-rose-400/20" : appearance === "neutral" ? "border-slate-300" : "border-emerald-200/70";
  return <>
    <label htmlFor={id} className={labelClass}>
      {label ?? "Organisateur"}{required ? appearance === "neutral" ? <span className="cmm-field-required"> (requis)</span> : <span aria-hidden="true"> *</span> : null}
    </label>
    <input
      ref={inputRef} id={id} role="combobox" aria-autocomplete="list" aria-controls={listboxId}
      aria-expanded={open} aria-activedescendant={activeOptionId} aria-invalid={invalid}
      aria-describedby={describedBy} required={required} disabled={!organizerType}
      value={value} placeholder={placeholder} onChange={(event) => onValueChange(event.target.value)}
      onFocus={onFocus} onBlur={onBlur} onKeyDown={onKeyDown}
      className={cn("min-h-11 w-full rounded-xl border px-3 text-sm font-medium outline-none transition placeholder:opacity-100 focus:ring-2", baseClass, stateClass)}
    />
    {value.trim() ? <OrganizerReferenceStatus organizerId={organizerId} status={organizerReferenceStatus} /> : null}
  </>;
}

function OrganizerReferenceStatus({ organizerId, status }: { organizerId: string | null; status?: OrganizerReferenceStatus | null }) {
  const message = organizerId || status === "referenced"
    ? "Référencé · structure de l’annuaire"
    : status === "declared_unreferenced"
      ? "Déclaré, non référencé · conservé avec cette action"
      : "Saisie en cours · choisissez une suggestion ou confirmez la valeur déclarée.";
  return <p role="status" className="text-xs text-emerald-900">{message}</p>;
}
