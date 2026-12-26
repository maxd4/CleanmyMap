"use client";

import { CalendarDays, MapPin } from "lucide-react";
import { ReportsAdvancedFiltersPanel } from "./reports-advanced-filters-panel";
import {
  DETAIL_LEVEL_OPTIONS,
  REPORT_MODULE_DEFINITIONS,
  REPORT_PDF_THEME_OPTIONS,
  detailLevelDescription,
  periodLabel,
  type DetailLevelId,
  type ModuleState,
  type ReportAdvancedFilters,
  type ReportPdfTheme,
  type SelectedPeriodId,
} from "./reports-web-document.shared";
import type { ReportActionChoice } from "@/lib/reports/report-action-choices";
import { ORGANIZER_TYPE_OPTIONS } from "@/lib/actions/organizer-type";
import type { ReportSelection } from "@/lib/reports/report-selection";

export function ReportsSelectionControls(props: {
  mode: "action" | "period";
  onModeChange: (mode: "action" | "period") => void;
  actionId: string;
  onActionChange: (actionId: string) => void;
  actions: ReportActionChoice[];
  actionAvailability: "available" | "unavailable";
  periodAvailability: "available" | "unavailable";
}) {
  const actionOptionLabel = (action: ReportActionChoice) => `${action.actionDate} · ${action.label} · ${action.actionId.slice(0, 8)}`;
  const selectedAction = props.actions.find((action) => action.actionId === props.actionId);
  return (
    <fieldset className="space-y-3">
      <legend className="block text-sm font-black cmm-text-primary">Type de bilan</legend>
      <div role="radiogroup" aria-label="Type de bilan" className="grid gap-2 sm:grid-cols-2">
        <label className={`flex min-h-12 items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${props.mode === "action" ? "border-red-300 bg-red-50" : "border-slate-200 bg-white"}`}>
          <input type="radio" name="report-selection-mode" value="action" checked={props.mode === "action"} disabled={props.actionAvailability !== "available"} onChange={() => props.onModeChange("action")} />
          <span>Bilan d’une action</span>
        </label>
        <label className={`flex min-h-12 items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${props.mode === "period" ? "border-red-300 bg-red-50" : "border-slate-200 bg-white"}`}>
          <input type="radio" name="report-selection-mode" value="period" checked={props.mode === "period"} disabled={props.periodAvailability !== "available"} onChange={() => props.onModeChange("period")} />
          <span>Bilan d’une période</span>
        </label>
      </div>
      {props.actionAvailability !== "available" ? <p role="status" className="text-xs leading-5 text-amber-800">La preuve des participations personnelles est indisponible; le choix d’une action est désactivé.</p> : null}
      {props.periodAvailability !== "available" ? <p role="status" className="text-xs leading-5 text-amber-800">La sélection complète des actions n’est pas disponible; les bilans d’action et de période sont désactivés pour éviter un compte partiel.</p> : null}
      {props.mode === "action" && props.actionAvailability === "available" ? (
        <div className="space-y-2">
          <label htmlFor="reports-action-choice" className="block text-xs font-semibold cmm-text-secondary">Rechercher et sélectionner une action</label>
          <input key={props.actionId} id="reports-action-choice" type="search" list="reports-action-choices" defaultValue={selectedAction ? actionOptionLabel(selectedAction) : ""} onChange={(event) => {
            const value = event.target.value;
            const match = props.actions.find((action) => actionOptionLabel(action) === value);
            if (match) props.onActionChange(match.actionId);
            else if (!value) props.onActionChange("");
          }} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" />
          <datalist id="reports-action-choices">
            {props.actions.map((action) => <option key={action.actionId} value={actionOptionLabel(action)}>{action.participated ? "Participation confirmée" : "Autre action admissible"}</option>)}
          </datalist>
        </div>
      ) : null}
    </fieldset>
  );
}

export function ReportsWhoWhereControls(props: {
  selection: ReportSelection;
  onSelectionChange: (selection: ReportSelection) => void;
  registrationsAvailability: "available" | "unavailable";
  departments: Array<{ code: string; name: string; count: number }>;
  selectedAssociation: string;
  associations: ScopeOptions["associations"];
  onAssociationChange: (value: string) => void;
}) {
  const updateSelection = (update: Partial<ReportSelection["who"]> | { departmentCodes: string[] }) => {
    if ("departmentCodes" in update) {
      props.onSelectionChange({ ...props.selection, where: { departmentCodes: update.departmentCodes } });
    } else {
      props.onSelectionChange({ ...props.selection, who: { ...props.selection.who, ...update } });
    }
  };
  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-black cmm-text-primary">Qui ?</legend>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={props.selection.who.confirmedRegistrationsOnly} disabled={props.registrationsAvailability !== "available"} onChange={(event) => updateSelection({ confirmedRegistrationsOnly: event.target.checked })} />
          <span>Mes actions <span className="font-normal cmm-text-secondary">(inscriptions confirmées)</span></span>
        </label>
        {props.registrationsAvailability !== "available" ? <p role="status" className="text-xs text-amber-800">Les inscriptions confirmées ne sont pas disponibles; « Mes actions » est désactivé.</p> : null}
        <label className="block text-xs font-semibold cmm-text-secondary" htmlFor="reports-who-association">Structure (nom déclaré)</label>
        <select id="reports-who-association" value={props.selectedAssociation} onChange={(event) => props.onAssociationChange(event.target.value)} className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
          <option value="global">Toutes les structures</option>
          {props.associations.map((association) => <option key={association.value} value={`association:${association.value}`}>{association.label}</option>)}
        </select>
        <p className="text-xs leading-5 cmm-text-secondary">Le nom provient de la déclaration de l’action; il n’atteste pas une vérification de la structure.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {ORGANIZER_TYPE_OPTIONS.map((option) => (
            <label key={option.value} className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" checked={props.selection.who.organizerTypes.includes(option.value)} onChange={(event) => {
                const next = new Set(props.selection.who.organizerTypes);
                if (event.target.checked) next.add(option.value); else next.delete(option.value);
                updateSelection({ organizerTypes: ORGANIZER_TYPE_OPTIONS.filter(({ value }) => next.has(value)).map(({ value }) => value) });
              }} />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-black cmm-text-primary">Où ?</legend>
        <label htmlFor="reports-department-search" className="block text-xs font-semibold cmm-text-secondary">Rechercher un département par nom ou code</label>
        <input id="reports-department-search" type="search" list="reports-department-options" onChange={(event) => {
          const value = event.target.value;
          const match = props.departments.find(({ code, name }) => `${code} · ${name}` === value);
          if (match && !props.selection.where.departmentCodes.includes(match.code)) {
            updateSelection({ departmentCodes: [...props.selection.where.departmentCodes, match.code].sort((a, b) => a.localeCompare(b, "fr", { numeric: true })) });
          }
        }} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" />
        <datalist id="reports-department-options">{props.departments.map(({ code, name, count }) => <option key={code} value={`${code} · ${name}`}>{count} action(s)</option>)}</datalist>
        {props.departments.length === 0 ? <p role="status" className="text-xs text-amber-800">Aucun code département fiable n’est disponible pour les actions admissibles.</p> : (
          <div className="flex flex-wrap gap-2" aria-label="Départements sélectionnés">
            {props.selection.where.departmentCodes.map((code) => {
              const department = props.departments.find((item) => item.code === code);
              return <button key={code} type="button" className="min-h-9 rounded-full border border-slate-300 px-3 text-sm" aria-label={`Retirer ${department ? `${department.code} · ${department.name}` : code}`} onClick={() => updateSelection({ departmentCodes: props.selection.where.departmentCodes.filter((item) => item !== code) })}>{department ? `${department.code} · ${department.name}` : code} ×</button>;
            })}
          </div>
        )}
        <p className="text-xs leading-5 cmm-text-secondary">Seuls les départements présents dans les données admissibles sont proposés; le contrat ne permet pas de résoudre de façon fiable les pays, régions ou communes.</p>
      </fieldset>
    </div>
  );
}

type ScopeChoice = { value: string; label: string };
export type ScopeOptions = {
  accounts: ScopeChoice[];
  associations: ScopeChoice[];
  arrondissements: ScopeChoice[];
};

export function ReportsPeriodControls(props: {
  period: SelectedPeriodId;
  onPeriodChange: (period: SelectedPeriodId) => void;
  customRange: { from: string; to: string };
  onCustomRangeChange: (range: { from: string; to: string }) => void;
  singleAction?: { actionId: string; scopeLabel: string };
}) {
  return (
    <div className="space-y-3">
      <label
        htmlFor="reports-web-document-period"
        className="block text-sm font-black cmm-text-primary"
      >
        Période
      </label>
      {props.singleAction ? (
        <div
          id="reports-web-document-period"
          role="status"
          className="flex min-h-12 items-center rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-950"
        >
          Historique complet · action sélectionnée
        </div>
      ) : (
        <div className="relative">
          <CalendarDays
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            size={18}
          />
          <select
            id="reports-web-document-period"
            value={props.period}
            onChange={(event) =>
              props.onPeriodChange(event.target.value as SelectedPeriodId)
            }
            className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-10 text-sm text-slate-900 shadow-[inset_0_1px_4px_rgba(15,23,42,0.04)] outline-none transition focus:border-red-300"
          >
            <option value="calendar_week_v2">Semaine civile courante</option>
            <option value="calendar_month_v2">Mois civil courant</option>
            <option value="first_half_year_v2">Du 1er janvier au 30 juin</option>
            <option value="calendar_year_v2">Année civile courante</option>
            <option value="all_time_v2">Tout temps</option>
            <option value="custom_range_v2">Dates personnalisées</option>
            {!["calendar_week_v2", "calendar_month_v2", "first_half_year_v2", "calendar_year_v2", "all_time_v2", "custom_range_v2"].includes(props.period) ? <option value={props.period}>Configuration historique · {periodLabel(props.period)}</option> : null}
          </select>
        </div>
      )}
      {!props.singleAction && (props.period === "custom_range" || props.period === "custom_range_v2") ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold cmm-text-secondary">
            Du
            <input
              type="date"
              value={props.customRange.from}
              onChange={(event) =>
                props.onCustomRangeChange({
                  ...props.customRange,
                  from: event.target.value,
                })
              }
              className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-700 outline-none focus:border-red-300"
            />
          </label>
          <label className="text-xs font-semibold cmm-text-secondary">
            Au
            <input
              type="date"
              value={props.customRange.to}
              min={props.customRange.from || undefined}
              onChange={(event) =>
                props.onCustomRangeChange({
                  ...props.customRange,
                  to: event.target.value,
                })
              }
              className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-700 outline-none focus:border-red-300"
            />
          </label>
          {props.customRange.from &&
          props.customRange.to &&
          props.customRange.from > props.customRange.to ? (
            <p
              role="alert"
              className="text-xs font-semibold text-red-700 sm:col-span-2"
            >
              La date de début doit précéder la date de fin.
            </p>
          ) : null}
          <p className="text-xs leading-5 cmm-text-secondary sm:col-span-2">
            Dates civiles inclusives, interprétées en {props.period === "custom_range" ? "UTC" : "Europe/Paris"} sur la date métier de l&apos;action.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function ReportsScopeControls(props: {
  selectedScopeValue: string;
  scopeOptions: ScopeOptions;
  onScopeChange: (value: string) => void;
  singleAction?: { actionId: string; scopeLabel: string };
}) {
  return (
    <div className="space-y-3">
      <label
        htmlFor="reports-web-document-scope"
        className="block text-sm font-black cmm-text-primary"
      >
        Périmètre du rapport
      </label>
      {props.singleAction ? (
        <div
          id="reports-web-document-scope"
          role="status"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-950"
        >
          <span className="block font-bold">
            {props.singleAction.scopeLabel}
          </span>
          <span className="mt-1 block text-xs text-red-800">
            Action sélectionnée · résolution serveur à la génération
          </span>
        </div>
      ) : (
        <div className="relative">
          <MapPin
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            size={18}
          />
          <select
            id="reports-web-document-scope"
            value={props.selectedScopeValue}
            onChange={(event) => props.onScopeChange(event.target.value)}
            className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-10 text-sm text-slate-900 shadow-[inset_0_1px_4px_rgba(15,23,42,0.04)] outline-none transition focus:border-red-300"
          >
            <option value="">Sélectionner un périmètre</option>
            <optgroup label="Général">
              <option value="global">Global</option>
            </optgroup>
            <optgroup label="Compte">
              {props.scopeOptions.accounts.map((choice) => (
                <option key={choice.value} value={`account:${choice.value}`}>
                  {choice.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Association">
              {props.scopeOptions.associations.map((choice) => (
                <option
                  key={choice.value}
                  value={`association:${choice.value}`}
                >
                  {choice.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Arrondissement">
              {props.scopeOptions.arrondissements.map((choice) => (
                <option
                  key={choice.value}
                  value={`arrondissement:${choice.value}`}
                >
                  {choice.label}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      )}
    </div>
  );
}

export function ReportsOptionControls(props: {
  detailLevel: DetailLevelId;
  onDetailLevelChange: (value: DetailLevelId) => void;
  theme: ReportPdfTheme;
  onThemeChange: (value: ReportPdfTheme) => void;
}) {
  return (
    <>
      <div className="space-y-2">
        <label
          htmlFor="reports-web-document-detail-level"
          className="block text-sm font-black cmm-text-primary"
        >
          Niveau de détail
        </label>
        <select
          id="reports-web-document-detail-level"
          value={props.detailLevel}
          onChange={(event) =>
            props.onDetailLevelChange(event.target.value as DetailLevelId)
          }
          aria-describedby="reports-web-document-detail-level-description"
          className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-[inset_0_1px_4px_rgba(15,23,42,0.04)] outline-none transition focus:border-red-300"
        >
          {DETAIL_LEVEL_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <p
          id="reports-web-document-detail-level-description"
          className="text-xs leading-5 cmm-text-secondary"
        >
          {detailLevelDescription(props.detailLevel)}
        </p>
      </div>
      <div className="space-y-2">
        <label
          htmlFor="reports-web-document-theme"
          className="block text-sm font-black cmm-text-primary"
        >
          Thème PDF
        </label>
        <select
          id="reports-web-document-theme"
          value={props.theme}
          onChange={(event) =>
            props.onThemeChange(event.target.value as ReportPdfTheme)
          }
          aria-describedby="reports-web-document-theme-description"
          className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-[inset_0_1px_4px_rgba(15,23,42,0.04)] outline-none transition focus:border-red-300"
        >
          {REPORT_PDF_THEME_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <p
          id="reports-web-document-theme-description"
          className="text-xs leading-5 cmm-text-secondary"
        >
          {
            REPORT_PDF_THEME_OPTIONS.find((option) => option.id === props.theme)
              ?.description
          }
        </p>
      </div>
    </>
  );
}

export function ReportsModuleControls(props: {
  modules: ModuleState;
  onModuleToggle: (key: keyof ModuleState) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-black cmm-text-primary">
        Modules optionnels
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 text-xs font-black text-slate-400">
          i
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {REPORT_MODULE_DEFINITIONS.map((option) => {
          const checked = props.modules[option.id];
          return (
            <label
              htmlFor={`reports-web-document-module-${option.id}`}
              key={option.id}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 transition ${checked ? "border-red-200 bg-red-50" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"}`}
            >
              <input
                id={`reports-web-document-module-${option.id}`}
                type="checkbox"
                aria-label={option.label}
                checked={checked}
                onChange={() => props.onModuleToggle(option.id)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-400"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-800">
                  {option.label}
                </span>
                <span className="block text-xs leading-5 text-slate-600">
                  {option.description}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function ReportsAdvancedFilterControls(props: {
  filters: ReportAdvancedFilters;
  onChange: (filters: ReportAdvancedFilters) => void;
  availability: "available" | "unavailable";
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70">
      <button
        type="button"
        aria-expanded={props.open}
        aria-controls="reports-advanced-filters"
        onClick={props.onToggle}
        className="flex min-h-12 w-full items-center justify-between px-4 text-left text-sm font-black text-slate-900"
      >
        <span>Filtres avancés</span>
        <span aria-hidden="true" className="text-slate-500">
          {props.open ? "−" : "+"}
        </span>
      </button>
      {props.open ? (
        <ReportsAdvancedFiltersPanel
          filters={props.filters}
          onChange={props.onChange}
          actionMediaAvailability={props.availability}
        />
      ) : null}
    </div>
  );
}
