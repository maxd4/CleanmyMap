import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/brand-logo";

type AuthPageVariant = "sign-in" | "sign-up";

type AuthPalette = {
  primary: string;
  border: string;
  hoverBorder: string;
  hoverSurface: string;
  focus: string;
  focusSoft: string;
  ring: string;
  button: string;
  buttonHover: string;
};

const AUTH_PALETTES: Record<AuthPageVariant, AuthPalette> = {
  "sign-in": {
    primary: "#9a5d00",
    border: "border-amber-300",
    hoverBorder: "hover:border-amber-600",
    hoverSurface: "hover:bg-amber-50/70",
    focus: "focus:border-amber-700",
    focusSoft: "focus:ring-amber-700/20",
    ring: "focus-visible:ring-amber-700",
    button: "border-amber-700 bg-amber-700",
    buttonHover: "hover:border-amber-800 hover:bg-amber-800",
  },
  "sign-up": {
    primary: "#047857",
    border: "border-slate-200",
    hoverBorder: "hover:border-emerald-500",
    hoverSurface: "hover:bg-emerald-50/60",
    focus: "focus:border-emerald-600",
    focusSoft: "focus:ring-emerald-600/20",
    ring: "focus-visible:ring-emerald-600",
    button: "border-emerald-600 bg-emerald-600",
    buttonHover: "hover:border-emerald-700 hover:bg-emerald-700",
  },
};

function buildClerkAppearance(variant: AuthPageVariant) {
  const palette = AUTH_PALETTES[variant];
  return {
    layout: {
      socialButtonsPlacement: "top",
      socialButtonsVariant: "blockButton",
    },
    variables: {
      colorPrimary: palette.primary,
      colorText: "#0f172a",
      borderRadius: "0.75rem",
    },
    elements: {
      rootBox: "!w-full !min-w-0",
      cardBox: "!w-full !max-w-none !min-w-0 !border-0 !bg-transparent !shadow-none",
      card: "!w-full !max-w-none !min-w-0 !border-0 !bg-transparent !py-0 !px-0.5 !shadow-none",
      main: "!w-full !min-w-0 !gap-4",
      form: "!w-full !min-w-0 !gap-3.5",
      logoBox: "!hidden",
      header: "mb-1 text-left",
      headerTitle: "text-xl font-bold tracking-tight text-slate-950 sm:text-2xl",
      headerSubtitle: "mt-1 text-sm text-slate-600",
      socialButtons: "gap-2.5",
      socialButtonsBlockButton: `relative min-h-11 w-full rounded-xl border ${palette.border} bg-white text-slate-800 shadow-none transition-colors ${palette.hoverBorder} ${palette.hoverSurface} focus-visible:outline-none focus-visible:ring-2 ${palette.ring}`,
      socialButtonsBlockButtonText: "font-medium text-slate-800",
      lastAuthenticationStrategyBadge: "!top-0 !right-3 !-translate-y-1/2 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 shadow-sm",
      dividerLine: "bg-slate-200",
      dividerText: "text-xs font-medium text-slate-500",
      formFieldLabel: "text-sm font-medium text-slate-800",
      formFieldInput: `min-h-11 w-full rounded-xl border ${palette.border} bg-white text-slate-950 placeholder:text-slate-400 shadow-none ${palette.focus} focus:ring-2 ${palette.focusSoft}`,
      formFieldInputShowPasswordButton: `min-h-11 min-w-11 text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 ${palette.ring}`,
      formFieldAction: `font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 ${palette.ring}`,
      formButtonPrimary: `min-h-11 w-full rounded-xl border font-semibold text-white shadow-none transition-colors ${palette.button} ${palette.buttonHover} focus-visible:outline-none focus-visible:ring-2 ${palette.ring} focus-visible:ring-offset-2 focus-visible:ring-offset-white`,
      footerAction: "!hidden",
      footer: "!mt-3 !border-0 !bg-none !bg-transparent !shadow-none",
      footerPages: "!bg-transparent",
      footerItem: "!bg-transparent",
      alert: "rounded-xl border border-red-200 bg-red-50 text-red-800",
    },
  } as const;
}

export const AUTH_CLERK_SIGN_IN_APPEARANCE = buildClerkAppearance("sign-in");
export const AUTH_CLERK_SIGN_UP_APPEARANCE = buildClerkAppearance("sign-up");

export const AUTH_CLERK_USER_PROFILE_APPEARANCE = {
  variables: {
    colorPrimary: "#047857",
    colorText: "#0f172a",
    borderRadius: "0.75rem",
  },
} as const;

type AuthPageShellProps = {
  children: ReactNode;
  variant: AuthPageVariant;
  switchHref?: string;
};

type AuthCopy = {
  editorialTitle: string;
  editorialDescription: string;
  switchPrompt: string;
  switchLabel: string;
  switchHref: string;
};

const AUTH_COPY: Record<AuthPageVariant, AuthCopy> = {
  "sign-in": {
    editorialTitle: "Retrouvez votre espace d’action",
    editorialDescription:
      "Suivez vos actions de nettoyage, vos signalements et votre impact terrain au même endroit.",
    switchPrompt: "Pas encore de compte ?",
    switchLabel: "Créer un compte",
    switchHref: "/sign-up",
  },
  "sign-up": {
    editorialTitle: "Rejoignez la communauté écologique",
    editorialDescription:
      "Créez votre compte pour déclarer des actions, signaler les pollutions et agir près de chez vous.",
    switchPrompt: "Déjà un compte ?",
    switchLabel: "Se connecter",
    switchHref: "/sign-in",
  },
};

const SHELL_CLASSES: Record<AuthPageVariant, { canvas: string; card: string; editorial: string; description: string; homeLink: string; switchLink: string; legalLink: string }> = {
  "sign-in": {
    canvas: "bg-amber-50/50",
    card: "border-amber-200/90 shadow-[0_24px_60px_-28px_rgba(120,53,15,0.25)]",
    editorial: "bg-[linear-gradient(160deg,#78350f_0%,#a16207_100%)]",
    description: "text-white",
    homeLink: "hover:bg-amber-50 hover:text-amber-950 focus-visible:ring-amber-700",
    switchLink: "text-amber-800 hover:text-amber-950 focus-visible:ring-amber-700",
    legalLink: "hover:text-amber-900 focus-visible:ring-amber-700",
  },
  "sign-up": {
    canvas: "bg-emerald-50/40",
    card: "border-emerald-200/80 shadow-[0_24px_60px_-28px_rgba(6,78,59,0.22)]",
    editorial: "bg-[linear-gradient(160deg,#052e22_0%,#064e3b_100%)]",
    description: "text-emerald-100/90",
    homeLink: "hover:bg-emerald-50 hover:text-emerald-900 focus-visible:ring-emerald-600",
    switchLink: "text-emerald-700 hover:text-emerald-900 focus-visible:ring-emerald-600",
    legalLink: "hover:text-emerald-800 focus-visible:ring-emerald-600",
  },
};

export function AuthPageShell({ children, variant, switchHref }: AuthPageShellProps) {
  const copy = AUTH_COPY[variant];
  const classes = SHELL_CLASSES[variant];

  return (
    <main
      className={`px-4 py-6 sm:px-6 sm:py-8 lg:px-8 ${classes.canvas}`}
      data-auth-page={variant}
    >
      <div className="mx-auto flex w-full max-w-[1060px] items-center justify-center py-2 sm:py-4">
        <div className={`w-full max-w-md overflow-hidden rounded-3xl border bg-white lg:grid lg:max-w-none lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)] ${classes.card}`}>
          <aside className={`hidden flex-col justify-between p-7 text-white lg:flex xl:p-8 ${classes.editorial}`}>
            <BrandLogo
              variant="darkSurface"
              alt="CleanMyMap"
              className="h-10 w-auto max-w-[13rem] object-contain object-left"
              sizes="13rem"
              priority
            />

            <div className="space-y-3">
              <h2 className="text-2xl font-bold tracking-tight text-white">
                {copy.editorialTitle}
              </h2>
              <p className={`text-sm leading-relaxed ${classes.description}`}>
                {copy.editorialDescription}
              </p>
            </div>
          </aside>

          <section className="flex min-w-0 flex-col justify-between bg-white p-5 text-slate-950 sm:p-7 lg:p-8">
            <div>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center lg:hidden">
                  <BrandLogo
                    variant="compact"
                    alt="CleanMyMap"
                    className="h-8 w-8 object-contain"
                    sizes="2rem"
                    priority
                  />
                </div>
                <Link
                  href="/"
                  className={`ml-auto inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-white ${classes.homeLink}`}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Accueil</span>
                </Link>
              </div>

              {children}
            </div>

            <footer className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-center">
              <p className="text-sm text-slate-600">
                {copy.switchPrompt}{" "}
                <Link
                  href={switchHref ?? copy.switchHref}
                  className={`font-semibold underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-white ${classes.switchLink}`}
                >
                  {copy.switchLabel}
                </Link>
              </p>
              <p className="text-xs text-slate-500">
                <Link
                  href="/conditions-generales-utilisation"
                  className={`underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${classes.legalLink}`}
                >
                  CGU
                </Link>
                {" · "}
                <Link
                  href="/politique-confidentialite"
                  className={`underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${classes.legalLink}`}
                >
                  Confidentialité
                </Link>
              </p>
            </footer>
          </section>
        </div>
      </div>
    </main>
  );
}
