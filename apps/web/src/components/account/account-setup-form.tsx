"use client";

import { ArrowLeft, ArrowRight, Eye, MapPin, UserRound } from "lucide-react";
import Link from "next/link";
import {
  AccountSetupLocationFields,
  AccountSetupProfileGrid,
} from "@/components/account/account-setup-sections";
import { AccountSetupChoiceCard, AccountSetupSection } from "@/components/account/account-setup-primitives";
import { useAccountSetupController } from "@/components/account/use-account-setup-controller";
import type { AccountSetupFormProps } from "@/components/account/use-account-setup-controller";
import { ErrorMessage } from "@/components/ui/error-message";
import { PermissionErrorState } from "@/components/ui/permission-error-state";
import {
  SystemStateAction,
  SystemStateDescription,
  SystemStateIcon,
  SystemStateLayout,
  SystemStateMeta,
  SystemStateTitle,
} from "@/components/ui/system-state";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmField, CmmInput } from "@/components/ui/cmm-field";
import type { AgeBand } from "@/lib/minor-consent";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { RibbonTutorial } from "@/components/navigation/app-navigation-ribbon-tour";

type AccountSetupFormViewProps = AccountSetupFormProps & {
  showRibbonTutorial?: boolean;
};

export function AccountSetupForm({ showRibbonTutorial = false, ...props }: AccountSetupFormViewProps) {
  const controller = useAccountSetupController(props);
  const signInHref = buildSignInRedirectHref(props.nextPath ?? "/onboarding");

  if (!controller.isLoaded) {
    if (!controller.clerkReachable) {
      return (
        <SystemStateLayout variant="offline" className="max-w-none">
          <SystemStateIcon variant="offline"><Eye className="h-7 w-7" /></SystemStateIcon>
          <SystemStateMeta variant="offline" label="Connexion">Clerk n’est pas joignable dans cette session.</SystemStateMeta>
          <SystemStateTitle variant="offline">Session Clerk indisponible</SystemStateTitle>
          <SystemStateDescription variant="offline">La configuration initiale nécessite une session Clerk valide. Vérifiez votre connexion puis réessayez.</SystemStateDescription>
          <SystemStateAction>
            <CmmButton href={signInHref} tone="primary">Se reconnecter</CmmButton>
          </SystemStateAction>
        </SystemStateLayout>
      );
    }
    return <CmmCard variant="outlined" size="sm"><p className="cmm-text-body cmm-text-primary">Chargement du compte…</p></CmmCard>;
  }

  if (!controller.user) {
    return <PermissionErrorState title="Connexion requise" message="Reconnectez-vous pour finaliser votre compte." />;
  }

  const steps = [
    { id: "identity" as const, label: controller.locale === "fr" ? "Identité" : "Identity", description: controller.locale === "fr" ? "Votre nom et votre visibilité" : "Your name and public display" },
    { id: "usage" as const, label: controller.locale === "fr" ? "Utilisation" : "Use", description: controller.locale === "fr" ? "Votre parcours CleanMyMap" : "Your CleanMyMap path" },
    { id: "location" as const, label: controller.locale === "fr" ? "Localisation" : "Location", description: controller.locale === "fr" ? "Vos villes, si vous le souhaitez" : "Your cities, if you wish" },
  ];
  const currentStepIndex = steps.findIndex((step) => step.id === controller.currentStep);
  const isLastStep = controller.currentStep === "location";
  const isFrench = controller.locale === "fr";
  const onboardingCopy = controller.locale === "fr"
    ? {
        eyebrow: "Configuration initiale",
        title: "Configurez votre profil",
        description: "Trois étapes courtes pour commencer. Vous pourrez modifier ces choix plus tard dans les réglages de votre compte.",
      }
    : {
        eyebrow: "Initial setup",
        title: "Configure your profile",
        description: "Three short steps to get started. You can change these choices later in your account settings.",
      };
  const copy = controller.locale === "fr"
    ? {
        current: "Étape actuelle", visited: "Déjà parcourue", upcoming: "À venir", saved: "Enregistrée",
        usageDescription: "Choisissez l'espace CleanMyMap qui correspond à votre utilisation. Vous pourrez changer de parcours plus tard. Certaines fonctions nécessitent des autorisations particulières.",
        evolution: "Demander l'accès à un autre parcours", previous: "Précédent", next: "Suivant",
        finish: "Terminer la configuration", saving: "Enregistrement…", footerTitle: "Configuration du profil",
        footerDescription: "Vos choix restent en place lorsque vous changez d’étape.",
      }
    : {
        current: "Current step", visited: "Visited", upcoming: "Up next", saved: "Saved",
        usageDescription: "Choose the CleanMyMap space that fits how you use it. You can change paths later. Some features require specific permissions.",
        evolution: "Request access to another path", previous: "Previous", next: "Next",
        finish: "Finish setup", saving: "Saving…", footerTitle: "Profile setup",
        footerDescription: "Your choices stay in place as you move between steps.",
      };

  return (
    <form onSubmit={(event) => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ controller.handleSubmit(event); }} className="cmm-account-setup-form flex min-h-0 flex-col text-white">
      <header className="cmm-account-setup-header flex items-start gap-4">
        <span className="cmm-account-setup-header-icon flex shrink-0 items-center justify-center rounded-2xl border border-slate-300/40 bg-slate-700/25 text-slate-100">
          <UserRound className="cmm-account-setup-header-glyph" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-slate-700">{onboardingCopy.eyebrow}</p>
            <h1 className="cmm-account-setup-title font-black tracking-tight text-slate-900">{onboardingCopy.title}</h1>
            <p className="cmm-text-body cmm-text-inverse mt-2 max-w-3xl">{onboardingCopy.description}</p>
          </div>
          {showRibbonTutorial ? <div className="shrink-0"> <RibbonTutorial locale={controller.locale} entryPoint="onboarding" /> </div> : null}
        </div>
      </header>

      <nav aria-label={isFrench ? "Progression de la configuration" : "Setup progress"} className="mb-5 rounded-2xl border border-slate-300/30 bg-slate-900/90 p-3 shadow-none">
        <ol className="grid gap-2 sm:grid-cols-3">
          {steps.map((step, index) => {
            const isCurrent = step.id === controller.currentStep;
            const isSaved = step.id === "identity"
              ? (["identity", "displayMode", "metadata", "ageBand"] as const).every((key) => controller.savedPersistenceSteps.has(key))
              : step.id === "usage"
                ? controller.savedPersistenceSteps.has("activeProfile")
                : controller.savedPersistenceSteps.has("metadata");
            const isVisited = controller.visitedSteps.has(step.id);
            const status = isSaved ? copy.saved : isCurrent ? copy.current : isVisited ? copy.visited : copy.upcoming;
            return (
              <li key={step.id} aria-current={isCurrent ? "step" : undefined} className={`flex min-h-16 items-center gap-3 rounded-xl px-3 py-2 ${isCurrent ? "bg-white text-slate-900" : "text-slate-200"}`}>
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black ${isCurrent ? "bg-violet-600 text-white" : "border border-slate-300/50"}`}>
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{step.label}</span>
                  <span className={`block text-xs ${isCurrent ? "text-slate-600" : "text-slate-300"}`}>{step.description}</span>
                  <span className={`mt-1 block text-xs font-semibold ${isCurrent ? "text-violet-800" : "text-slate-200"}`}>{status}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="cmm-account-setup-content flex min-w-0 min-h-0 flex-1 flex-col">
        {controller.currentStep === "identity" ? (
          <div className="space-y-4">
            <AccountSetupSection title={isFrench ? "Identité" : "Identity"} description={isFrench ? "Votre prénom et votre nom relient vos contributions à votre compte. Choisissez ce qui est public : votre nom complet ou un pseudonyme. Le pseudonyme masque votre nom ici, sans anonymiser toutes vos contributions." : "Your first and last names connect your contributions to your account. Choose what appears publicly: your full name or a pseudonym. A pseudonym hides your name here but does not anonymize every contribution."} headingId="account-identity-title">
              <div className="grid gap-3 sm:grid-cols-2">
                <CmmField label={isFrench ? "Prénom" : "First name"} required error={controller.shouldShowFieldError("firstName") ? controller.firstNameError : null} className="[&_.cmm-field-label]:!text-white [&_.cmm-field-required]:!text-slate-200 [&_.cmm-field-error]:!text-rose-100"><CmmInput value={controller.firstName} onChange={(event) => controller.handleFirstNameChange(event.target.value)} onBlur={() => controller.touchField("firstName")} autoComplete="given-name" placeholder="Marie" className="!min-h-14 w-full !border-slate-300/40 !bg-slate-800/80 !text-white placeholder:!text-slate-300/70" /></CmmField>
                <CmmField label={isFrench ? "Nom" : "Last name"} required error={controller.shouldShowFieldError("lastName") ? controller.lastNameError : null} className="[&_.cmm-field-label]:!text-white [&_.cmm-field-required]:!text-slate-200 [&_.cmm-field-error]:!text-rose-100"><CmmInput value={controller.lastName} onChange={(event) => controller.handleLastNameChange(event.target.value)} onBlur={() => controller.touchField("lastName")} autoComplete="family-name" placeholder="Curie" className="!min-h-14 w-full !border-slate-300/40 !bg-slate-800/80 !text-white placeholder:!text-slate-300/70" /></CmmField>
              </div>
              <fieldset className="mt-5">
                <legend className="text-sm font-bold text-white">{isFrench ? "Identité publique" : "Public identity"}</legend>
                <p className="mt-1 text-sm text-slate-200/85">{isFrench ? "Choisissez ce qui s’affiche à côté de vos contributions." : "Choose what appears beside your contributions."}</p>
                <div role="radiogroup" aria-label={isFrench ? "Mode du nom public" : "Public name mode"} className="mt-3 grid gap-3 sm:grid-cols-2">
                  <AccountSetupChoiceCard
                    selected={controller.displayNameMode === "full_name"}
                    icon={UserRound}
                    label={isFrench ? "Nom complet" : "Full name"}
                    description={isFrench ? "Prénom et nom Clerk" : "Clerk first and last name"}
                    input={{
                      type: "radio",
                      name: "account-setup-name-mode",
                      value: "full_name",
                      checked: controller.displayNameMode === "full_name",
                      onChange: () => controller.handleDisplayNameModeChange("full_name"),
                    }}
                  />
                  <AccountSetupChoiceCard
                    selected={controller.displayNameMode === "pseudo"}
                    icon={Eye}
                    label={isFrench ? "Pseudonyme" : "Pseudonym"}
                    description={controller.publicHandle
                      ? `${isFrench ? "Handle CleanMyMap" : "CleanMyMap handle"}: @${controller.publicHandle}`
                      : isFrench ? "Votre handle CleanMyMap sera utilisé" : "Your CleanMyMap handle will be used"}
                    input={{
                      type: "radio",
                      name: "account-setup-name-mode",
                      value: "pseudo",
                      checked: controller.displayNameMode === "pseudo",
                      onChange: () => controller.handleDisplayNameModeChange("pseudo"),
                    }}
                  />
                </div>
              </fieldset>
              <aside aria-live="polite" className="mt-4 rounded-2xl border border-violet-200/30 bg-violet-950/35 p-4">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-200">{isFrench ? "Identité publique prévisualisée" : "Public identity preview"}</p>
                <p className="mt-1 text-xl font-black text-white">{controller.publicDisplayName}</p>
                <p className="mt-2 text-sm leading-6 text-slate-200">{isFrench ? "Le pseudonyme masque votre nom dans cette présentation, mais ne rend pas automatiquement anonymes toutes vos contributions ou les données nécessaires aux équipes autorisées." : "A pseudonym hides your name in this view, but does not automatically anonymize every contribution or data needed by authorized teams."}</p>
              </aside>
              <fieldset className="mt-5 rounded-2xl border border-slate-300/25 bg-slate-950/35 p-4">
                <legend className="px-1 text-sm font-bold text-white">{isFrench ? "Tranche d’âge (facultatif)" : "Age range (optional)"}</legend>
                <p className="mt-1 text-sm leading-6 text-slate-200">{isFrench ? "Une tranche suffit pour adapter certains traitements facultatifs. Aucune date de naissance ni pièce d’identité n’est demandée." : "An age range is enough to adjust some optional processing. No date of birth or identity document is requested."}</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={isFrench ? "Tranche d’âge" : "Age range"}>
                  {([
                    ["under_15", isFrench ? "Moins de 15 ans" : "Under 15"],
                    ["15_or_over", isFrench ? "15 ans ou plus" : "15 or older"],
                    ["unknown", isFrench ? "Je ne souhaite pas préciser" : "I prefer not to say"],
                  ] as const).map(([value, label]) => (
                    <label key={value} className="flex items-start gap-2 rounded-xl border border-slate-300/25 p-3 text-sm text-slate-100">
                      <input type="radio" name="account-age-band" value={value} checked={controller.ageBand === value} onChange={() => controller.handleAgeBandChange(value as AgeBand)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </AccountSetupSection>
          </div>
        ) : null}

        {controller.currentStep === "usage" ? (
          <div className="space-y-4">
            <AccountSetupSection title={controller.locale === "fr" ? "Utilisation de CleanMyMap" : "Using CleanMyMap"} description={copy.usageDescription} headingId="account-profile-title">
              <AccountSetupProfileGrid options={controller.profileOptions} selectedProfile={controller.selectedProfile} locale={controller.locale} onChange={controller.handleProfileChange} onBlur={() => controller.touchField("profile")} error={controller.shouldShowFieldError("profile") ? controller.profileError : null} />
              <p className="mt-4 text-sm leading-6 text-slate-200">{isFrench ? "Les parcours bénévole, coordinateur, scientifique et entreprise sont ouverts selon leurs capacités métier. Les parcours élu, administrateur et IMU apparaissent uniquement lorsqu’ils sont réellement attribués à votre compte Clerk." : "Volunteer, coordinator, researcher and company paths are available according to their features. Elected official, administrator and IMU paths appear only when Clerk has actually granted the corresponding role."}</p>
              <Link href="/compte/evolution" prefetch={false} className="mt-3 inline-flex min-h-11 items-center font-bold text-slate-200 underline decoration-slate-300/70 underline-offset-4 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-200">{copy.evolution}</Link>
            </AccountSetupSection>
          </div>
        ) : null}

        {controller.currentStep === "location" ? (
          <AccountSetupSection title={isFrench ? "Localisation" : "Location"} description={isFrench ? "Indiquez une ville de résidence ou de travail, les deux, ou aucune. Aucune adresse précise n’est demandée." : "Choose a home city, work city, both, or neither. No precise address is requested."} headingId="account-location-title">
            <div className="mb-4 flex items-start gap-3 rounded-2xl border border-sky-200/25 bg-sky-950/25 p-4 text-sm leading-6 text-slate-200"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-sky-200" aria-hidden="true" /><p>{isFrench ? "Ces choix contextualisent les fonctions territoriales. Ils sont facultatifs et peuvent être retirés plus tard." : "These choices add context to location features. They are optional and can be removed later."}</p></div>
            <AccountSetupLocationFields locale={controller.locale} residence={controller.residence} work={controller.work} residenceEnabled={controller.residenceEnabled} workEnabled={controller.workEnabled} noneSelected={controller.noneSelected} setResidence={controller.updateResidence} setWork={controller.updateWork} setResidenceEnabled={controller.updateResidenceEnabled} setWorkEnabled={controller.updateWorkEnabled} setNoneSelected={controller.updateNoneSelected} error={controller.shouldShowFieldError("location") ? controller.locationError : null} />
          </AccountSetupSection>
        ) : null}
      </div>

      {controller.error ? <div className="mt-4"><ErrorMessage kind={controller.error.kind} title="Les réglages n’ont pas pu être enregistrés" message={controller.error.message} actions={<CmmButton type="button" tone="secondary" size="sm" onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ controller.handleSubmit(); }}>Réessayer</CmmButton>} /></div> : null}
      <footer className="cmm-account-setup-actions flex flex-col rounded-2xl border border-slate-300/30 bg-slate-900/90 shadow-none sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-xl space-y-2">
          <h2 className="text-lg font-bold text-white">{copy.footerTitle}</h2>
          <p className="text-sm text-slate-200/85">{copy.footerDescription}</p>
          <CmmButton type="button" tone="secondary" size="lg" disabled={controller.isSaving} onClick={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ controller.handleDefer(); }}>{controller.getDeferralLabel()}</CmmButton>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          {currentStepIndex > 0 ? <CmmButton type="button" tone="secondary" size="lg" disabled={controller.isSaving} onClick={controller.handlePrevious}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />{copy.previous}</CmmButton> : null}
          <CmmButton type="submit" tone="primary" size="lg" disabled={controller.isSaving} loading={controller.isSaving}>{controller.isSaving ? copy.saving : isLastStep ? copy.finish : <><span>{copy.next}</span><ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></>}</CmmButton>
        </div>
      </footer>
    </form>
  );
}
