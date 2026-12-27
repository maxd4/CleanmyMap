import {
  deriveEventDurationMinutes,
  deriveOrganizationMinutes,
  formatBusinessDurationMinutes,
} from "@/lib/actions/time-contract";
import type { FormState } from "../model";
import { Field, inputCls, compactInputCls } from "./action-step-identity.ui";
import { Clock } from "lucide-react";
import { ActionDurationSlider } from "../before/planned-action-schedule-fields";
import { toOptionalNumber } from "../payload-numbers";
import { DeclaredActivitySummaryFields } from "./declared-activity-summary-fields";

type UpdateField = <K extends keyof FormState>(
  key: K,
  value: FormState[K],
) => void;

function TimezoneField({ value, onChange, compact = false }: { value: string; onChange: (value: string) => void; compact?: boolean }) {
  return (
    <fieldset className="min-w-0 space-y-1">
      <legend className="text-xs font-semibold text-emerald-950">Options avancées</legend>
      <label htmlFor="action-timezone" className="block space-y-1">
        <span className="block text-xs font-semibold text-emerald-950">Fuseau horaire (IANA)</span>
        <input
          id="action-timezone"
          type="text"
          autoComplete="off"
          aria-label="Fuseau horaire de l’action"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Europe/Paris"
          className={compact ? compactInputCls : inputCls}
        />
      </label>
    </fieldset>
  );
}

export function ActionTimeSection({
  form,
  updateField,
  variant,
}: {
  form: FormState;
  updateField: UpdateField;
  variant: "duration" | "time" | "full";
}) {
  const event = deriveEventDurationMinutes(form.eventStartTime, form.eventEndTime);
  const organization = deriveOrganizationMinutes({
    actionDurationMinutes: toOptionalNumber(form.durationMinutes),
    eventDurationMinutes: event.eventDurationMinutes,
  });

  if (variant === "duration") {
    return (
      <div className="space-y-2">
        <ActionDurationSlider id="action-duration-minutes" value={form.durationMinutes} onChange={(value) => updateField("durationMinutes", value)} />
        <DeclaredActivitySummaryFields form={form} updateField={updateField} />
      </div>
    );
  }

  if (variant === "time") {
    return (
      <div className="space-y-2">
        <div className="grid gap-2 md:grid-cols-2">
          <label htmlFor="action-event-start" className="space-y-1">
            <span className="block text-xs font-semibold text-emerald-950">
              Rendez-vous · début
            </span>
            <input
              id="action-event-start"
              type="time"
              className={compactInputCls}
              value={form.eventStartTime}
              onChange={(event) => updateField("eventStartTime", event.target.value)}
            />
          </label>
          <label htmlFor="action-event-end" className="space-y-1">
            <span className="block text-xs font-semibold text-emerald-950">
              Fin du créneau
            </span>
            <input
              id="action-event-end"
              type="time"
              className={compactInputCls}
              value={form.eventEndTime}
              onChange={(event) => updateField("eventEndTime", event.target.value)}
            />
          </label>
        </div>
        <TimezoneField value={form.actionTimezone} onChange={(value) => updateField("actionTimezone", value)} compact />
        <TimeStatus event={event} organization={organization} compact />
      </div>
    );
  }

  return (
    <div>
      <div className="mt-3 max-w-xl">
        <ActionDurationSlider id="action-duration-minutes" value={form.durationMinutes} onChange={(value) => updateField("durationMinutes", value)} />
      </div>
      <DeclaredActivitySummaryFields form={form} updateField={updateField} />
      <div className="mt-3 grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
        <Field icon={Clock}>
          <input
            type="time"
            aria-label="Début de l’événement"
            value={form.eventStartTime}
            onChange={(event) => updateField("eventStartTime", event.target.value)}
            className={inputCls}
          />
        </Field>
        <Field icon={Clock}>
          <input
            type="time"
            aria-label="Fin de l’événement"
            value={form.eventEndTime}
            onChange={(event) => updateField("eventEndTime", event.target.value)}
            className={inputCls}
          />
        </Field>
      </div>
      <div className="mt-3 max-w-xl">
        <TimezoneField value={form.actionTimezone} onChange={(value) => updateField("actionTimezone", value)} />
      </div>
      <TimeStatus event={event} organization={organization} />
    </div>
  );
}

function TimeStatus({
  event,
  organization,
  compact = false,
}: {
  event: ReturnType<typeof deriveEventDurationMinutes>;
  organization: ReturnType<typeof deriveOrganizationMinutes>;
  compact?: boolean;
}) {
  if (event.status === "incomplete") {
    return null;
  }

  if (compact) {
    return (
      <p
        className={`text-xs ${event.status === "inconsistent" || event.status === "invalid" ? "font-medium text-rose-700" : "text-emerald-950"}`}
      >
        {event.status === "available"
          ? `Créneau global : ${formatBusinessDurationMinutes(event.eventDurationMinutes)}${organization.status === "available" ? ` · Organisation : ${formatBusinessDurationMinutes(organization.organizationMinutes)}` : organization.status === "inconsistent" ? " · Incohérence avec la durée d’action." : ""}`
          : event.status === "inconsistent"
            ? "Incohérence : la fin est antérieure au début."
            : "Les horaires doivent respecter le format HH:MM."}
      </p>
    );
  }

  return event.status === "available" ? (
    <p className="mt-1 text-xs text-emerald-950">
      Total : {formatBusinessDurationMinutes(event.eventDurationMinutes)}
      {organization.status === "available"
        ? ` · Organisation : ${formatBusinessDurationMinutes(organization.organizationMinutes)}`
        : organization.status === "inconsistent"
          ? " · Incohérence : créneau inférieur au temps d’action."
          : ""}
    </p>
  ) : event.status === "inconsistent" ? (
    <p className="mt-1 text-xs font-medium text-rose-700">
      Incohérence : la fin est antérieure au début le même jour.
    </p>
  ) : (
    <p className="mt-1 text-xs font-medium text-rose-700">
      Les horaires doivent respecter le format HH:MM.
    </p>
  );
}
