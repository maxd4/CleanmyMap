import type { Metadata } from "next";
import { WebSiteJsonLd } from "@/components/seo/structured-data/navigation-data";
import { RootLayoutProviders } from "@/components/layout/root-layout-providers";
import { RootLayoutHead } from "@/components/layout/root-layout-head";
import { getClerkRuntimeConfig } from "@/lib/clerk-session-config";
import { metadata as appMetadata } from "@/lib/metadata";
import "./globals.css";
import {
  DEFAULT_DISPLAY_MODE,
  DEFAULT_LOCALE,
  DEFAULT_THEME,
} from "@/lib/ui/preferences";
import { CaptureModeInitializer } from "@/components/ui/capture-mode-initializer";

export const metadata: Metadata = appMetadata;

const clerkRuntime = getClerkRuntimeConfig();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      className="h-full antialiased"
      lang={DEFAULT_LOCALE}
      suppressHydrationWarning
      data-theme={DEFAULT_THEME}
      data-display-mode={DEFAULT_DISPLAY_MODE}
      data-cmm-density="compact"
    >
      <head>
        <RootLayoutHead />
        <CaptureModeInitializer />
        <WebSiteJsonLd />
      </head>
      <body className="relative isolate flex min-h-screen flex-col overflow-x-hidden bg-background font-sans text-foreground">
        <span id="cmm-new-tab-hint" className="sr-only">
          <span lang="fr">Ouvre dans un nouvel onglet.</span>
          <span lang="en">Opens in a new tab.</span>
        </span>
        <RootLayoutProviders clerkRuntime={clerkRuntime}>{children}</RootLayoutProviders>
      </body>
    </html>
  );
}
