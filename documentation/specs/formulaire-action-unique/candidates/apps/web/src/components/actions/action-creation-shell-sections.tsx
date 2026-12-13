import type { ReactNode } from "react";
import { ActionBeforeRoutePlanner } from "./action-declaration/before/action-before-route-planner";
import { EffectiveAuthStateProvider } from "@/lib/auth/use-effective-auth-state";
import type { ActionCreationSectionState } from "@/lib/actions/action-creation-sections";
import type { ActionCreationPanelId, ActionCreationSectionId, ActionCreationSpace, ActionCreationSubsectionId } from "@/lib/actions/action-creation-routes";
import { ActionLifecycleNavigation } from "./action-creation-shell-navigation";
import { ActionBeforeDeclarationForm } from "./action-declaration/before/form";
import { PageHeader } from "@/components/ui/page-header";
import type { ActionCreationSharedViewProps } from "./action-creation-shell.types";

export function ActionCreationSectionContent({
  initialSubsection, initialPanel, ...viewProps
}: ActionCreationSharedViewProps & {
  activeSection: ActionCreationSectionId;
  initialSubsection?: ActionCreationSubsectionId;
  initialPanel: ActionCreationPanelId;
  onNavigateSection: (section: ActionCreationSectionId) => void;
}) {
  const { currentActionId, formProps, preparationContext, formalitiesReadiness, localDevAuth, onFormChange, onActionPersisted, onFormalitiesReadiness, onPassToComplete, actionBar, draftResetVersion } = viewProps;
  const routeRequested = initialPanel === "itineraire" || initialSubsection === "route";
  const scope = JSON.stringify([formProps.userMetadata.userId, formProps.organizationLink?.organizationId, formProps.organizationLink?.siteId, draftResetVersion]);
  return <ActionBeforeDeclarationForm
    key={draftResetVersion}
    {...formProps}
    actionBar={actionBar}
    initialActionId={currentActionId}
    activeSection="definir"
    preparationContext={preparationContext}
    guidedWorkflow
    guidedReadiness={formalitiesReadiness}
    onFormChange={onFormChange}
    onActionPersisted={onActionPersisted}
    onFormalitiesReadiness={onFormalitiesReadiness}
    onPassToComplete={onPassToComplete}
    initialRouteMode={routeRequested ? "generate" : undefined}
    renderRoutePlanner={(context) => <EffectiveAuthStateProvider localDevAuth={localDevAuth}>
      <ActionBeforeRoutePlanner {...context} linkedEventId={formProps.linkedEventId} scope={scope} />
    </EffectiveAuthStateProvider>}
  />;
}

export function ActionCreationSectionsView({
  fr, content, currentActionId, activeSpace, activeTab, transitionError, actionCreationSearchParams, onSelectSpace,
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
  return (
    <div data-testid="action-creation-shell" data-workflow-section="unified" className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-[#ECF8EF] via-white to-[#F7FCF6] px-3 py-4 md:px-5 md:py-6">
      <div className="pointer-events-none absolute inset-0 exhaustive-only"><div className="absolute -left-24 top-0 h-72 w-72 rounded-full bg-emerald-200/45 blur-[110px]" /><div className="absolute right-0 top-8 h-80 w-80 rounded-full bg-emerald-100/50 blur-[120px]" /></div>
      <div className="cmm-page-width relative space-y-5">
        <PageHeader tone="emerald" title={fr ? "Organiser une action" : "Organize an action"} />
        <ActionLifecycleNavigation actionId={currentActionId} activeSpace={activeSpace} activeTab={activeTab} fr={fr} searchParams={actionCreationSearchParams} onSelectSpace={onSelectSpace} />
        {transitionError ? <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">{transitionError}</p> : null}
        <section aria-label="Organiser l’action" className="min-w-0 space-y-4">{content}</section>
      </div>
    </div>
  );
}
