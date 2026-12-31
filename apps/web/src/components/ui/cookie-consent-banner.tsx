"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Cookie } from "lucide-react";
import {
  syncAnalyticsConsentCookie,
} from "@/lib/analytics-consent";
import {
  COOKIE_CONSENT_CHANGE_EVENT,
  COOKIE_CONSENT_MANAGE_EVENT,
  cookieConsentStorage,
  notifyCookieConsentChanged,
  type CookieConsentState,
} from "@/lib/storage/ui-state-storage";
import { isOptionalConsentTreatmentAllowed, type AgeBand } from "@/lib/minor-consent";
import { useSitePreferences } from "./site-preferences-provider";

export const COOKIE_CONSENT_ACTION_CLASS_NAME =
  "min-h-10 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

const subscribeToClient = () => () => undefined;
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const COOKIE_CONSENT_COPY = {
  fr: {
    title: "Paramètres de confidentialité",
    description: "Nous utilisons des cookies pour améliorer votre expérience. Certains cookies sont essentiels au fonctionnement du site, d'autres nous aident à analyser la navigation.",
    essential: "Essentiels",
    analytics: "Analytiques",
    ageLegend: "Tranche d’âge pour les traitements facultatifs",
    ageDescription: "Une déclaration suffit : aucune date de naissance ni pièce d’identité n’est demandée. Le statut inconnu conserve l’accès public mais ne permet pas d’activer ces traitements.",
    ageBands: [["under_15", "Moins de 15 ans"], ["15_or_over", "15 ans ou plus"], ["unknown", "Statut inconnu"]],
    accept: "Tout accepter",
    reject: "Tout refuser",
    learnMore: "En savoir plus : ",
    and: "et ",
    cookiePolicy: "Politique cookies",
    privacyPolicy: "politique de confidentialité",
    authoritativeVersion: "",
  },
  en: {
    title: "Privacy settings",
    description: "We use cookies to improve your experience. Some are essential to the site; others help us understand how it is used.",
    essential: "Essential",
    analytics: "Analytics",
    ageLegend: "Age group for optional processing",
    ageDescription: "A declaration is enough: no date of birth or ID is requested. Unknown status keeps public access but does not allow optional processing.",
    ageBands: [["under_15", "Under 15"], ["15_or_over", "15 or older"], ["unknown", "Unknown"]],
    accept: "Accept all",
    reject: "Reject all",
    learnMore: "Learn more: ",
    and: "and ",
    cookiePolicy: "Cookie policy",
    privacyPolicy: "Privacy policy",
    authoritativeVersion: "(in French — authoritative version)",
  },
} as const;

export function CookieConsentBanner() {
  const { locale } = useSitePreferences();
  const copy = COOKIE_CONSENT_COPY[locale];
  const isClient = useSyncExternalStore(subscribeToClient, getClientSnapshot, getServerSnapshot);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [, setConsentRevision] = useState(0);
  const [selectedAgeBand, setSelectedAgeBand] = useState<AgeBand | null>(null);

  useEffect(() => {
    if (!isClient) {
      return;
    }

    const handleManageCookies = () => setIsPreferencesOpen(true);
    const handleConsentChange = () => setConsentRevision((revision) => revision + 1);
    window.addEventListener(COOKIE_CONSENT_MANAGE_EVENT, handleManageCookies);
    window.addEventListener(COOKIE_CONSENT_CHANGE_EVENT, handleConsentChange);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_MANAGE_EVENT, handleManageCookies);
      window.removeEventListener(COOKIE_CONSENT_CHANGE_EVENT, handleConsentChange);
    };
  }, [isClient]);

  const consent: CookieConsentState = isClient
    ? cookieConsentStorage.read() ?? { choice: null, timestamp: null, analytics: false, ageBand: "unknown" }
    : { choice: null, timestamp: null, analytics: false, ageBand: "unknown" };
  const ageBand = selectedAgeBand ?? consent.ageBand;
  const showBanner = isClient && (consent.choice === null || (consent.choice === "accepted" && consent.ageBand === "unknown") || isPreferencesOpen);

  const handleDecision = (analytics: boolean) => {
    const analyticsAllowed = analytics && isOptionalConsentTreatmentAllowed({ ageBand });
    cookieConsentStorage.write({
      choice: analytics ? "accepted" : "rejected",
      timestamp: Date.now(),
      analytics: analyticsAllowed,
      ageBand,
    });
    syncAnalyticsConsentCookie(analyticsAllowed, ageBand);
    notifyCookieConsentChanged();
    setIsPreferencesOpen(false);
  };

  // Don't render on server or if already consented
  if (!isClient || !showBanner) {
    return null;
  }

  return (
    <div
      data-cmm-cookie-consent-banner
      role="region"
      aria-labelledby="cmm-cookie-consent-title"
      lang={locale}
      className="fixed bottom-0 left-0 right-0 z-50 p-4"
    >
      <div className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl shadow-slate-900/20 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start gap-4">
          <div className="shrink-0">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-900/30">
              <Cookie size={24} className="text-amber-600" />
            </div>
          </div>

          <div className="flex-1 space-y-3">
            <div>
              <h2 id="cmm-cookie-consent-title" className="text-lg font-bold cmm-text-primary">
                {copy.title}
              </h2>
              <p className="cmm-text-body mt-1" lang={locale}>
                {copy.description}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 text-xs cmm-text-muted">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-1 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {copy.essential}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-1 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                {copy.analytics}
              </span>
            </div>

            <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <legend className="px-1 text-sm font-semibold cmm-text-primary">
                {copy.ageLegend}
              </legend>
              <p className="text-xs cmm-text-muted" lang={locale}>
                {copy.ageDescription}
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                {copy.ageBands.map(([value, label]) => (
                  <label key={value} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-xs cmm-text-body dark:border-slate-700">
                    <input
                      type="radio"
                      name="cookie-age-band"
                      value={value}
                      checked={ageBand === value}
                      onChange={() => setSelectedAgeBand(value)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => handleDecision(true)}
                className={COOKIE_CONSENT_ACTION_CLASS_NAME}
              >
                {copy.accept}
              </button>
              <button
                type="button"
                onClick={() => handleDecision(false)}
                className={COOKIE_CONSENT_ACTION_CLASS_NAME}
              >
                {copy.reject}
              </button>
            </div>

            <p className="text-xs cmm-text-muted">
              {copy.learnMore}
              <a href="/politique-cookies" hrefLang="fr" className="text-emerald-600 hover:underline">
                {copy.cookiePolicy}
              </a>{" "}
              {copy.and}
              <a href="/politique-confidentialite" hrefLang="fr" className="text-emerald-600 hover:underline">
                {copy.privacyPolicy}
              </a>
              {copy.authoritativeVersion ? <span> <span lang="en">{copy.authoritativeVersion}</span></span> : null}
            </p>
          </div>

        </div>
      </div>
    </div>
  );
}
