import { useRef } from "react";
import { Navigation } from "lucide-react";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { CmmField, CmmInput } from "@/components/ui/cmm-field";
import { ActionFormDisclosureSummary } from "../action-form-disclosure-summary";
import { ActionAddressAutocomplete } from "../action-address-autocomplete";
import { OperationalRouteEditor } from "../operational-route-editor";
import type { FormState } from "../model";
import { hasValidationIssue, RequiredMark, type BaseSectionProps } from "./section-contract";
import { SectionHeading } from "./ui";
import { hasValidCoordinatePair, toOptionalNumber } from "../payload-numbers";
import { resolveTimeZoneAtCoordinates } from "@/lib/weather/open-meteo-client";
import { DEFAULT_ACTION_TIME_ZONE } from "@/lib/time/civil-date";
import { ActionSearchCountryField } from "./action-search-country-field";

export { hasValidCoordinatePair } from "../payload-numbers";

export function PlannedActionLocationSection({
  form,
  updateField,
  updateFields,
  countryCode,
  hasAttemptedSubmit,
  validationIssueFields,
}: BaseSectionProps) {
  const coordinateTimezoneResolutionVersion = useRef(0);
  const hasConfirmedCoordinates = hasValidCoordinatePair(form.latitude, form.longitude);
  const updateCoordinate = (field: "latitude" | "longitude", value: string) => {
    updateField(field, value);
    const latitude = toOptionalNumber(field === "latitude" ? value : form.latitude);
    const longitude = toOptionalNumber(field === "longitude" ? value : form.longitude);
    if (latitude === undefined || longitude === undefined) return;
    const resolutionVersion = ++coordinateTimezoneResolutionVersion.current;
    void resolveTimeZoneAtCoordinates(latitude, longitude)
      .then((actionTimezone) => {
        if (resolutionVersion === coordinateTimezoneResolutionVersion.current) {
          updateField("actionTimezone", actionTimezone ?? DEFAULT_ACTION_TIME_ZONE);
        }
      })
      .catch(() => {
        if (resolutionVersion === coordinateTimezoneResolutionVersion.current) {
          updateField("actionTimezone", DEFAULT_ACTION_TIME_ZONE);
        }
      });
  };

  return (
    <section aria-labelledby="before-action-location" className="space-y-3">
      <SectionHeading id="before-action-location" title="Localisation et parcours" />
      <div className="grid gap-3 lg:grid-cols-2">
        <MeetingLocationFields
          form={form}
          updateField={updateField}
          updateFields={updateFields}
          hasAttemptedSubmit={hasAttemptedSubmit}
          validationIssueFields={validationIssueFields}
          countryCode={countryCode}
        />
      </div>
      <RouteDestinationField
        form={form}
        updateField={updateField}
        updateFields={updateFields}
        hasAttemptedSubmit={hasAttemptedSubmit}
        validationIssueFields={validationIssueFields}
        countryCode={countryCode}
      />
      {form.operationalRoute ? (
        <CmmDisclosure summary={<ActionFormDisclosureSummary label="Parcours existant" detail="parcours calculé conservé" />} tone="emerald" size="sm">
          <p className="mb-3 text-sm text-emerald-950">Parcours calculé conservé.</p>
          <OperationalRouteEditor operationalRoute={form.operationalRoute} onChange={(operationalRoute) => updateField("operationalRoute", operationalRoute)} />
        </CmmDisclosure>
      ) : null}
      <CmmDisclosure summary={<ActionFormDisclosureSummary label="Options avancées" detail={hasConfirmedCoordinates ? "coordonnées renseignées" : "coordonnées facultatives"} />} tone="emerald" size="sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <CmmField id="before-latitude" label="Latitude">
            <CmmInput type="number" step="any" value={form.latitude} onChange={(event) => updateCoordinate("latitude", event.target.value)} placeholder="Latitude" />
          </CmmField>
          <CmmField id="before-longitude" label="Longitude">
            <CmmInput type="number" step="any" value={form.longitude} onChange={(event) => updateCoordinate("longitude", event.target.value)} placeholder="Longitude" />
          </CmmField>
        </div>
      </CmmDisclosure>
    </section>
  );
}

export function MeetingLocationFields({
  form,
  updateFields,
  countryCode,
  hasAttemptedSubmit,
  validationIssueFields,
  onCountryCodeChange,
}: BaseSectionProps) {
  const timezoneResolutionVersion = useRef(0);
  const missingDeparture = Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "departureLocationLabel"));
  const hasConfirmedCoordinates = hasValidCoordinatePair(form.latitude, form.longitude);
  const coordinates = hasConfirmedCoordinates ? { latitude: toOptionalNumber(form.latitude)!, longitude: toOptionalNumber(form.longitude)! } : null;
  const updateDepartureLocation = (value: string, coordinates?: FormState["midRouteCoordinates"]) => {
    const resolutionVersion = ++timezoneResolutionVersion.current;
    updateFields?.({
      departureLocationLabel: value,
      locationLabel: value,
      latitude: coordinates ? String(coordinates.latitude) : "",
      longitude: coordinates ? String(coordinates.longitude) : "",
      ...(coordinates ? { actionTimezone: "" } : {}),
    });
    if (coordinates) {
      void resolveTimeZoneAtCoordinates(coordinates.latitude, coordinates.longitude)
        .then((actionTimezone) => {
          if (resolutionVersion !== timezoneResolutionVersion.current) return;
          updateFields?.({ actionTimezone: actionTimezone ?? DEFAULT_ACTION_TIME_ZONE });
        })
        .catch(() => {
          if (resolutionVersion === timezoneResolutionVersion.current) {
            updateFields?.({ actionTimezone: DEFAULT_ACTION_TIME_ZONE });
          }
        });
    }
  };

  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <ActionAddressAutocomplete
          id="before-departure-location"
          label={<span>Lieu d’action et point de rendez-vous<RequiredMark /></span>}
          helperText="Adresse du lieu d’action."
          placeholder="Adresse, lieu ou entrée principale"
          value={form.departureLocationLabel}
          required
          coordinates={coordinates}
          onChange={updateDepartureLocation}
          countryCode={countryCode}
          appearance="neutral"
          ariaInvalid={missingDeparture}
          ariaDescribedBy={missingDeparture ? "before-departure-location-error" : undefined}
        />
        {onCountryCodeChange ? <ActionSearchCountryField countryCode={countryCode} onChange={onCountryCodeChange} /> : null}
      </div>
      {missingDeparture ? <span id="before-departure-location-error" className="block text-xs font-medium text-rose-700">Indiquez le point de rendez-vous avant d’enregistrer.</span> : null}
    </div>
  );
}

export function RouteDestinationField({
  form,
  updateFields,
  countryCode,
  hasAttemptedSubmit,
  validationIssueFields,
}: BaseSectionProps) {
  if (form.routeTopology !== "point_to_point") {
    return (
      <p className="flex items-start gap-2 rounded-2xl border border-sky-200/70 bg-sky-50/70 px-4 py-3 text-xs leading-5 text-sky-900/75 md:col-span-2">
        <Navigation size={15} className="mt-0.5 shrink-0 text-sky-700" aria-hidden="true" />
        <span><strong>Boucle :</strong> le lieu d’action reste le point de rendez-vous ; aucune arrivée distincte n’est ajoutée.</span>
      </p>
    );
  }

  const missingArrival = Boolean(hasAttemptedSubmit && hasValidationIssue(validationIssueFields, "arrivalLocationLabel"));
  return (
    <div className="space-y-2 md:col-span-2">
      <ActionAddressAutocomplete
        id="before-arrival-location"
        label={<span>Arrivée<RequiredMark /></span>}
        placeholder="Ex. Place de la République"
        value={form.arrivalLocationLabel}
        coordinates={form.arrivalCoordinates}
        onChange={(value, coordinates) => updateFields?.({ arrivalLocationLabel: value, arrivalCoordinates: coordinates ?? null })}
        countryCode={countryCode}
        helperText="Adresse exacte de l’arrivée"
        appearance="neutral"
        ariaInvalid={missingArrival}
        ariaDescribedBy={missingArrival ? "before-arrival-location-error" : undefined}
      />
      {missingArrival ? <span id="before-arrival-location-error" className="block px-1 text-xs font-medium text-rose-700">Indiquez l’arrivée pour un parcours départ → arrivée.</span> : null}
    </div>
  );
}
