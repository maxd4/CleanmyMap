import { useState, type ReactNode } from "react";
import { WeatherSection } from "@/components/sections/rubriques/weather/weather-section";
import { EffectiveAuthStateProvider } from "@/lib/auth/use-effective-auth-state";
import { ACTION_CREATION_SECTION_LABELS, type ActionCreationSectionState } from "@/lib/actions/action-creation-sections";
import type { ActionCreationPanelId, ActionCreationSectionId, ActionCreationSpace, ActionCreationSubsectionId } from "@/lib/actions/action-creation-routes";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { ActionLifecycleNavigation, ActionCreationSectionNavigation } from "./action-creation-shell-navigation";
import { ActionBeforeDeclarationForm } from "./action-declaration/before/form";
import { ActionBeforeRoutePlanner } from "./action-declaration/before/action-before-route-planner";
import { PageHeader } from "@/components/ui/page-header";
import type { ActionCreationSharedViewProps } from "./action-creation-shell.types";

const DEFINITION_FIELDS = new Set([
  "actionTitle", "actionDate", "associationName", "organizerType", "departureLocationLabel",
  "meetingTime", "departureTime", "durationMinutes", "volunteersCount", "volunteerParticipation",
]);

function OnDemandDisclosure({ summary, defaultOpen = false, children }: { summary: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const [activated, setActivated] = useState(defaultOpen);
  const [lastDefaultOpen, setLastDefaultOpen] = useState(defaultOpen);
  if (defaultOpen !== lastDefaultOpen) {
    setLastDefaultOpen(defaultOpen);
    if (defaultOpen) {
      setOpen(true);
      setActivated(true);
    }
  }
  return <CmmDisclosure
    summary={summary}
    open={open}
    onToggle={(nextOpen) => {
      setOpen(nextOpen);
      if (nextOpen) setActivated(true);
    }}
    tone="emerald"
    size="sm"
  >{activated ? children : null}</CmmDisclosure>;
}

export function ActionCreationSectionContent({
  activeSection,
  initialSubsection,
  initialPanel,
  onNavigateSection,
  ...viewProps
}: ActionCreationSharedViewProps & {
  activeSection: ActionCreationSectionId;
  initialSubsection?: ActionCreationSubsectionId;
  initialPanel: ActionCreationPanelId;
  onNavigateSection: (section: ActionCreationSectionId) => void;
}) {
  const { currentActionId, formProps, preparationContext, formalitiesReadiness, localDevAuth, draftContext, onFormChange, onActionPersisted, onFormalitiesReadiness, onPassToComplete, onPreparationSelection, actionBar, draftResetVersion } = viewProps;
  const routeRequested = initialPanel === "itineraire" || initialSubsection === "route";
  const weatherRequested = initialPanel === "meteo";
  return (
    <div className="space-y-4">
      <ActionBeforeDeclarationForm
        key={draftResetVersion}
        {...formProps}
        actionBar={actionBar}
        onEditDefinition={(field) => {
          const targetSection = field === undefined || DEFINITION_FIELDS.has(field) ? "definir" : "preparer";
          if (targetSection !== activeSection) onNavigateSection(targetSection);
        }}
        initialActionId={currentActionId}
        activeSection={activeSection}
        preparationContext={preparationContext}
        guidedWorkflow
        guidedReadiness={formalitiesReadiness}
        onFormChange={onFormChange}
        onActionPersisted={onActionPersisted}
        onFormalitiesReadiness={onFormalitiesReadiness}
        onPassToComplete={onPassToComplete}
        renderRoutePlanner={activeSection === "preparer" ? (context) => (
          <OnDemandDisclosure summary="Planificateur d’itinéraire" defaultOpen={routeRequested}>
            <EffectiveAuthStateProvider localDevAuth={localDevAuth}>
              <ActionBeforeRoutePlanner {...context} linkedEventId={formProps.linkedEventId} scope={JSON.stringify([formProps.userMetadata.userId, formProps.organizationLink?.organizationId, formProps.organizationLink?.siteId, draftResetVersion])} />
            </EffectiveAuthStateProvider>
          </OnDemandDisclosure>
        ) : undefined}
      />
      {activeSection === "preparer" ? (
        <div data-active-subsection={initialSubsection ?? "terrain"}>
          <section aria-label="Options avancées" className="space-y-2">
            <h3 className="text-base font-black text-emerald-950">Options avancées</h3>
            <OnDemandDisclosure summary="Prévisions météo" defaultOpen={weatherRequested}>
              <WeatherSection draftContext={draftContext} preparationContext={preparationContext} onEditActionContext={() => onNavigateSection("definir")} canonicalActionContext compactSummary onPreparationSelection={onPreparationSelection} territoryPreference={viewProps.territoryPreference} />
            </OnDemandDisclosure>
          </section>
        </div>
      ) : null}
    </div>
  );
}
export function ActionCreationSectionsView({
  state,
  fr,
  content,
  currentActionId,
  activeSpace,
  activeTab,
  transitionError,
  actionCreationSearchParams,
  onSelect,
  onSelectSpace,
}: {
  state: ActionCreationSectionState;
  fr: boolean;
  content: ReactNode;
  currentActionId: string | null;
  activeSpace: ActionCreationSpace;
  activeTab: "before" | "after";
  transitionError: string | null;
  actionCreationSearchParams?: Record<string, string | string[] | undefined>;
  onSelect: (section: ActionCreationSectionId) => void;
  onSelectSpace?: (space: ActionCreationSpace) => void;
}) {
  const activeSection = state.activeSection;
  return (
    <div data-testid="action-creation-shell" data-workflow-section={activeSection} className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-[#ECF8EF] via-white to-[#F7FCF8] px-3 py-4 md:px-5 md:py-6">
      <div className="pointer-events-none absolute inset-0 exhaustive-only"><div className="absolute -left-24 top-0 h-72 w-72 rounded-full bg-emerald-200/45 blur-[110px]" /><div className="absolute right-0 top-8 h-80 w-80 rounded-full bg-emerald-100/50 blur-[120px]" /></div>
      <div className="cmm-page-width relative space-y-5">
        <PageHeader tone="emerald" title={fr ? "Organiser une action" : "Organize an action"} />
        <ActionLifecycleNavigation actionId={currentActionId} activeSpace={activeSpace} activeTab={activeTab} fr={fr} searchParams={actionCreationSearchParams} onSelectSpace={onSelectSpace} />
        <ActionCreationSectionNavigation state={state} fr={fr} onSelect={onSelect} />
        {transitionError ? <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{transitionError}</p> : null}
        <section aria-label={ACTION_CREATION_SECTION_LABELS[activeSection][fr ? "fr" : "en"]} className="min-w-0 space-y-4">
          {content}
        </section>
      </div>
    </div>
  );
}
