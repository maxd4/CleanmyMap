import type { Metadata } from "next";
import { env } from "@/lib/env";
import {
  BRAND_ASSET_DIMENSIONS,
  BRAND_ASSET_PATHS,
} from "@/components/brand/brand-assets";

const appUrl = env["NEXT_PUBLIC_APP_URL"] || "https://cleanmymap.fr";

const KEYWORDS_BASE = [
  "CleanMyMap",
  "dépollution urbaine",
  "cleanwalk",
  "carte citoyenne",
  "signalement de déchets",
  "action écologique",
  "France",
];

const KEYWORDS_ECO = [
  "écologie",
  "développement durable",
  "environnement",
  "transition écologique",
  "impact environnemental",
  "économie circulaire",
];

const KEYWORDS_ACTION = [
  "action citoyenne",
  "bénévolat",
  "collecte de déchets",
  "nettoyage urbain",
  "participation citoyenne",
];

const KEYWORDS_COMMUNITY = [
  "communauté",
  "coordination",
  "partenariat",
  "entraide",
  "valorisation des déchets",
];

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "CleanMyMap | Carte citoyenne de dépollution urbaine",
    template: "%s | CleanMyMap",
  },
  description:
    "CleanMyMap est la plateforme citoyenne de dépollution urbaine en France. Signalez les pollutions, organisez des cleanwalks et suivez vos actions de nettoyage avec une carte claire et des résultats mesurables.",
  keywords: [
    ...KEYWORDS_BASE,
    ...KEYWORDS_ECO,
    ...KEYWORDS_ACTION,
    ...KEYWORDS_COMMUNITY,
    "collecte urbaine",
    "bénévolat environnement",
    "signalement local",
    "impact terrain",
    "territoire",
  ],
  authors: [{ name: "CleanMyMap", url: appUrl }],
  creator: "CleanMyMap",
  publisher: "CleanMyMap",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  openGraph: {
    type: "website",
    locale: "fr_FR",
    url: appUrl,
    siteName: "CleanMyMap",
    title: "CleanMyMap - Carte de dépollution citoyenne",
    description:
      "La carte citoyenne de dépollution urbaine partout en France. Signalez, nettoyez et organisez vos cleanwalks avec un site distinct, clair et orienté impact.",
    images: [
      {
        url: `${appUrl}${BRAND_ASSET_PATHS.social}`,
        width: BRAND_ASSET_DIMENSIONS.social.width,
        height: BRAND_ASSET_DIMENSIONS.social.height,
        alt: "CleanMyMap - Carte citoyenne de dépollution urbaine en France",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "CleanMyMap - Carte citoyenne de dépollution",
    description:
      "La carte citoyenne de dépollution urbaine partout en France. Signalez, nettoyez et suivez vos actions.",
    images: [`${appUrl}${BRAND_ASSET_PATHS.social}`],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  manifest: "/api/manifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "CleanMyMap",
  },
};

export function buildPageMetadata(
  canonical: string,
  pageMetadata: Metadata,
): Metadata {
  const pageOpenGraph =
    pageMetadata.openGraph && typeof pageMetadata.openGraph === "object"
      ? pageMetadata.openGraph
      : {};
  const pageTwitter =
    pageMetadata.twitter && typeof pageMetadata.twitter === "object"
      ? pageMetadata.twitter
      : {};
  const pageAlternates =
    pageMetadata.alternates && typeof pageMetadata.alternates === "object"
      ? pageMetadata.alternates
      : {};

  // A page with its own title/description should not share the homepage's
  // social preview text. Explicit per-network overrides still take priority.
  const socialTitle = typeof pageMetadata.title === "string"
    ? { title: pageMetadata.title }
    : {};
  const socialDescription = typeof pageMetadata.description === "string"
    ? { description: pageMetadata.description }
    : {};

  return {
    ...metadata,
    ...pageMetadata,
    openGraph: {
      ...(metadata.openGraph ?? {}),
      ...socialTitle,
      ...socialDescription,
      ...pageOpenGraph,
      url: canonical,
    },
    twitter: {
      ...(metadata.twitter ?? {}),
      ...socialTitle,
      ...socialDescription,
      ...pageTwitter,
    },
    alternates: {
      ...(metadata.alternates ?? {}),
      ...pageAlternates,
      canonical,
    },
  };
}
