"use client";

import { ClerkProvider } from"@clerk/nextjs";
import { frFR } from"@clerk/localizations/fr-FR";
import { useSitePreferences } from"@/components/ui/site-preferences-provider";
import { ReactNode } from"react";

interface ClerkLocalizationProviderProps {
 children: ReactNode;
 publishableKey?: string;
 signInUrl?: string;
 signUpUrl?: string;
 signInFallbackRedirectUrl?: string;
 signUpFallbackRedirectUrl?: string;
 afterSignOutUrl?: string;
 domain?: string;
 proxyUrl?: string;
 isSatellite?: boolean;
 satelliteAutoSync?: boolean;
 allowedRedirectOrigins?: string[];
}

export function ClerkLocalizationProvider({
 children,
 ...props
}: ClerkLocalizationProviderProps) {
 const { locale } = useSitePreferences();
 const localization = locale === "fr"
  ? {
      ...frFR,
      formFieldLabel__emailAddress_username: "Adresse e-mail ou pseudo",
      formFieldInputPlaceholder__emailAddress_username:
        "Adresse e-mail ou pseudo",
      formFieldLabel__username: "Pseudo",
      formFieldInputPlaceholder__username: "Pseudo",
      formFieldInputPlaceholder__password: "Mot de passe",
      form_identifier_not_found:
        "Adresse ou mot de passe incorrect. Vérifiez vos identifiants puis réessayez.",
      form_password_incorrect:
        "Adresse ou mot de passe incorrect. Vérifiez vos identifiants puis réessayez.",
      form_password_validation_failed:
        "Adresse ou mot de passe incorrect. Vérifiez vos identifiants puis réessayez.",
      form_password_or_identifier_incorrect:
        "Adresse ou mot de passe incorrect. Vérifiez vos identifiants puis réessayez.",
      signIn: {
        ...frFR.signIn,
        start: {
          ...frFR.signIn?.start,
          title: "Se connecter",
          titleCombined: "Se connecter",
          subtitle: "Accédez à votre espace CleanMyMap",
        },
      },
      signUp: {
        ...frFR.signUp,
        start: {
          ...frFR.signUp?.start,
          title: "Créer un compte",
          titleCombined: "Créer un compte",
          subtitle: "Rejoignez CleanMyMap en quelques secondes",
          subtitleCombined: "Rejoignez CleanMyMap en quelques secondes",
        },
      },
    }
  : undefined;

 return (
 <ClerkProvider
 {...props}
 publishableKey={props.publishableKey}
 proxyUrl={props.proxyUrl}
 domain={props.proxyUrl ? undefined : props.domain}
  localization={localization}
  appearance={{
 variables: {
 colorPrimary:"#10b981", // Emerald 500
 },
 elements: {
 card:"shadow-2xl border border-white/20 backdrop-blur-xl bg-white/80 dark:bg-slate-900/80",
 headerTitle:"cmm-text-primary",
 headerSubtitle:"cmm-text-muted dark:cmm-text-muted",
 socialButtonsBlockButton:" bg-white dark:bg-slate-800",
 formButtonPrimary:"bg-emerald-600 hover:bg-emerald-700 transition-all",
 }
 }}
 >
 {children}
 </ClerkProvider>
 );
}
