import type { DisplayMode, Locale } from "./ui/preferences";
import {
  RUBRIQUE_CATEGORIES,
  RUBRIQUE_REGISTRY,
  getVisibleRubriquesByCategory,
  type LocalizedText,
  type LocalizedKeywords,
  type Rubrique,
} from "./sections-registry";
import {
  PROFILE_ORDER,
  getProfileEntryPath,
  getProfileLabel,
  getProfilePrimaryAction,
  getProfileSecondaryAction,
  getProfileSubtitle,
  type AppProfile,
  type ProfileAction,
} from "./profiles";

export type NavigationItem = {
  id: string;
  href: string;
  label: LocalizedText;
  description: LocalizedText;
  searchKeywords?: LocalizedKeywords;
  routeId: string;
};

export type NavigationBlockId =
  | "home"
  | "act"
  | "visualize"
  | "impact"
  | "network"
  | "connect"
  | "learn";
type NavigationSpaceMeta = {
  id: NavigationBlockId;
  label: LocalizedText;
  icon: string;
  color: string; // Tailwind text-* class
};

export type NavigationSpace = {
  id: NavigationBlockId;
  label: LocalizedText;
  icon: string;
  color: string;
  items: NavigationItem[];
};
const SPACE_DEFINITIONS: Record<NavigationBlockId, NavigationSpaceMeta> = {
  home: {
    id: "home",
    label: { fr: "Accueil & Pilotage", en: "Home & Operations" },
    icon: "🏠",
    color: "text-orange-600",
  },
  act: { id: "act", label: { fr: "Agir", en: "Act" }, icon: "⚡", color: "text-emerald-600" },
  visualize: {
    id: "visualize",
    label: { fr: "Cartographie & Impact", en: "Mapping & Impact" },
    icon: "🗺️",
    color: "text-sky-600",
  },
  impact: { id: "impact", label: { fr: "Impacter", en: "Impact" }, icon: "📊", color: "text-red-600" },
  network: {
    id: "network",
    label: { fr: "Réseau & Discussions", en: "Network & Discussions" },
    icon: "🤝",
    color: "text-indigo-600",
  },
  connect: { id: "connect", label: { fr: "Discussion", en: "Discussions" }, icon: "💬", color: "text-pink-600" },
  learn: { id: "learn", label: { fr: "Apprendre", en: "Learn" }, icon: "📚", color: "text-yellow-600" },
};
const FIXED_SPACE_ORDER: NavigationBlockId[] = [
  "home",
  "act",
  "visualize",
  "impact",
  "network",
  "connect",
  "learn",
];

export type NavigationCategory = {
  id: string;
  label: LocalizedText;
  items: NavigationItem[];
};

export type ProfileNavigationEntry = {
  id: AppProfile;
  href: string;
  label: LocalizedText;
  description: LocalizedText;
};

export type NavigationProfileOverview = {
  primaryCTA: ProfileAction;
  secondaryCTA: ProfileAction | null;
};

export function getLocalizedText(
  text: LocalizedText | undefined | null,
  locale: Locale,
  fallback = "",
): string {
  if (!text) {
    return fallback;
  }

  return text[locale] ?? text.fr ?? text.en ?? fallback;
}

type RouteId = Rubrique["id"];
type NavigableRouteId = Extract<
  Rubrique,
  { availability: "available" }
>["id"];
type ProfileSpacePageMap = Record<
  AppProfile,
  Record<NavigationBlockId, NavigableRouteId[]>
>;

const ACT_VISIBLE_ROUTE_IDS: NavigableRouteId[] = [
  "rejoindre-une-action",
  "new",
  "signalement",
];

const COMMON_PROFILE_SPACE_PAGES: Omit<
  Record<NavigationBlockId, NavigableRouteId[]>,
  "home"
> = {
  act: ACT_VISIBLE_ROUTE_IDS,
  visualize: ["map", "methodologie", "reports", "gamification"],
  impact: [],
  network: ["messagerie", "annuaire", "open-data", "funding"],
  connect: [],
  learn: ["learn-comprendre", "learn-bonnes-pratiques", "learn-sentrainer", "learn-ecole"],
};

// Feedback reste disponible dans le sommaire et le menu Feedback sans devenir
// une entrée du bloc Réseau & Discussions canonique.
const CATEGORY_ONLY_ROUTE_IDS = new Set<NavigableRouteId>([
  "feedback",
  "leaderboard",
  "trash-spotter",
]);

function buildProfileSpacePages(
  home: NavigableRouteId[],
  includeFederation: boolean = false,
): Record<NavigationBlockId, NavigableRouteId[]> {
  return {
    home,
    ...COMMON_PROFILE_SPACE_PAGES,
    network: includeFederation
      ? [...COMMON_PROFILE_SPACE_PAGES.network, "actors"]
      : COMMON_PROFILE_SPACE_PAGES.network,
  };
}

// Source de vérité navigation: profil -> espaces -> pages.
const PARCOURS_SPACE_PAGE_MAP: ProfileSpacePageMap = {
  benevole: buildProfileSpacePages(["dashboard", "explorer"]),
  coordinateur: buildProfileSpacePages(["dashboard", "explorer", "pilotage"], true),
  scientifique: buildProfileSpacePages(["dashboard", "explorer"]),
  entreprise: buildProfileSpacePages(["dashboard", "explorer", "sponsor"], true),
  elu: buildProfileSpacePages(["dashboard", "explorer", "sponsor", "elus"]),
  admin: buildProfileSpacePages(["dashboard", "explorer", "admin"]),
  max: buildProfileSpacePages(["dashboard", "explorer", "sponsor", "elus", "admin"]),
};

const RUBRIQUE_BY_ID = new Map<RouteId, Rubrique>(
  RUBRIQUE_REGISTRY.map((rubrique) => [rubrique.id, rubrique]),
);

function toNavItem(rubrique: Rubrique): NavigationItem {
  return {
    id: rubrique.id,
    href: rubrique.route,
    label: rubrique.label,
    description: rubrique.description,
    searchKeywords: "searchKeywords" in rubrique ? rubrique.searchKeywords : undefined,
    routeId: rubrique.id,
  };
}

function getDisplayModeLabel(displayMode: DisplayMode, locale: Locale): string {
  if (displayMode === "sobre") {
    return locale === "fr" ? "mode sobre" : "calm mode";
  }
  if (displayMode === "minimaliste") {
    return locale === "fr" ? "mode essentiel" : "minimalist mode";
  }
  return locale === "fr" ? "mode exhaustif" : "exhaustive mode";
}

function getMappedRubriquesForProfile(
  profile: AppProfile,
  locale: Locale = "fr",
): Rubrique[] {
  const routeIds = new Set<NavigableRouteId>(
    Object.values(PARCOURS_SPACE_PAGE_MAP[profile]).flatMap((ids) => ids),
  );
  return [...routeIds]
    .map((id) => RUBRIQUE_BY_ID.get(id))
    .filter((rubrique): rubrique is Rubrique => Boolean(rubrique))
    .filter((rubrique) => rubrique.availability === "available")
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.label[locale].localeCompare(b.label[locale]),
    );
}

export function getNavigationCategoriesForProfile(
  profile: AppProfile,
  _displayMode: DisplayMode = "exhaustif",
  locale: Locale = "fr",
): NavigationCategory[] {
  void _displayMode;
  const allowedRoutes = new Set(
    getMappedRubriquesForProfile(profile, locale).map(
      (item) => item.route,
    ),
  );
  for (const rubrique of RUBRIQUE_REGISTRY) {
    if (
      rubrique.availability === "available" &&
      CATEGORY_ONLY_ROUTE_IDS.has(rubrique.id as NavigableRouteId)
    ) {
      allowedRoutes.add(rubrique.route);
    }
  }
  return RUBRIQUE_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    items: getVisibleRubriquesByCategory(category.id, locale)
      .filter((rubrique) => allowedRoutes.has(rubrique.route))
      .map((rubrique) => toNavItem(rubrique)),
  })).filter((category) => category.items.length > 0);
}

export function getNavigationSpacesForProfile(
  profile: AppProfile,
  _displayMode: DisplayMode = "exhaustif",
  locale: Locale = "fr",
): NavigationSpace[] {
  void _displayMode;
  const byId = new Map<RouteId, Rubrique>(
    getMappedRubriquesForProfile(profile, locale).map((item) => [
      item.id,
      item,
    ]),
  );

  const spaces = FIXED_SPACE_ORDER.map((spaceId) => {
    const items = PARCOURS_SPACE_PAGE_MAP[profile][spaceId]
      .map((id) => byId.get(id))
      .filter((rubrique): rubrique is Rubrique => Boolean(rubrique))
      .map((rubrique) => toNavItem(rubrique));
    const def = SPACE_DEFINITIONS[spaceId];
    return { id: spaceId, label: def.label, icon: def.icon, color: def.color, items };
  });

  return spaces.filter((space) => space.items.length > 0);
}

const SOMMAIRE_SECONDARY_ROUTE_SPACE: Readonly<Record<string, NavigationBlockId>> = {
  leaderboard: "visualize",
  "trash-spotter": "act",
};

/** Sommaire projection includes selected category destinations that stay out of the primary ribbon. */
export function getNavigationSommaireSpacesForProfile(
  profile: AppProfile,
  displayMode: DisplayMode = "exhaustif",
  locale: Locale = "fr",
): NavigationSpace[] {
  const spaces = getNavigationSpacesForProfile(profile, displayMode, locale);
  const additionsBySpace = new Map<NavigationBlockId, NavigationItem[]>();
  for (const category of getNavigationCategoriesForProfile(profile, displayMode, locale)) {
    for (const item of category.items) {
      const targetSpace = SOMMAIRE_SECONDARY_ROUTE_SPACE[item.routeId];
      if (!targetSpace) continue;
      const additions = additionsBySpace.get(targetSpace) ?? [];
      additions.push(item);
      additionsBySpace.set(targetSpace, additions);
    }
  }

  return spaces.map((space) => {
    const knownRoutes = new Set(space.items.map((item) => item.href));
    const additions = (additionsBySpace.get(space.id) ?? []).filter((item) => !knownRoutes.has(item.href));
    return additions.length ? { ...space, items: [...space.items, ...additions] } : space;
  });
}

export function getActiveSpaceForPath(
  profile: AppProfile,
  pathname: string,
  displayMode: DisplayMode = "exhaustif",
): NavigationBlockId | null {
  for (const space of getNavigationSpacesForProfile(profile, displayMode)) {
    if (
      space.items.some(
        (item) =>
          pathname === item.href || pathname.startsWith(`${item.href}/`),
      )
    ) {
      return space.id;
    }
  }
  return null;
}

export function getProfileNavigationEntries(params: {
  currentProfile: AppProfile;
  isAdmin: boolean;
}): ProfileNavigationEntry[] {
  if (!params.isAdmin && params.currentProfile !== "max") {
    const profile = params.currentProfile;
    return [
      {
        id: profile,
        href: getProfileEntryPath(profile),
        label: {
          fr: getProfileLabel(profile, "fr"),
          en: getProfileLabel(profile, "en"),
        },
        description: {
          fr: getProfileSubtitle(profile, "fr"),
          en: getProfileSubtitle(profile, "en"),
        },
      },
    ];
  }

  const visibleProfiles = params.currentProfile === "max" ? PROFILE_ORDER : PROFILE_ORDER.filter((profile) => profile !== "max");
  return visibleProfiles
    .filter(
      (profile) =>
        params.isAdmin || params.currentProfile === "max" || profile !== "admin",
    )
    .map((profile) => ({
      id: profile,
      href: getProfileEntryPath(profile),
      label: {
        fr: getProfileLabel(profile, "fr"),
        en: getProfileLabel(profile, "en"),
      },
      description: {
        fr: getProfileSubtitle(profile, "fr"),
        en: getProfileSubtitle(profile, "en"),
      },
    }));
}
export function getNavigationLabels(
  locale: Locale,
  profile: AppProfile,
  params: { isAdmin: boolean; displayMode: DisplayMode },
) {
  const displayMode = params.displayMode;
  const spaces = getNavigationSpacesForProfile(profile, displayMode);
  const rubriqueCount = spaces.reduce((acc, space) => acc + space.items.length, 0);
  const spaceCount = spaces.length;
  const profileLabel = getProfileLabel(profile, locale);
  const displayModeLabel = getDisplayModeLabel(displayMode, locale);
  return {
    navTitle:
      locale === "fr"
        ? `Navigation en ${spaceCount} sections`
        : `${spaceCount}-section navigation`,
    summary:
      locale === "fr"
        ? `${rubriqueCount} pages opérationnelles pour ${profileLabel} (${spaceCount} sections, ${displayModeLabel})`
        : `${rubriqueCount} operational pages for ${profileLabel} (${spaceCount} sections, ${displayModeLabel})`,
  };
}

export function getNavigationProfileOverview(
  profile: AppProfile,
  _displayMode: DisplayMode = "exhaustif",
): NavigationProfileOverview {
  void _displayMode;
  return {
    primaryCTA: getProfilePrimaryAction(profile),
    secondaryCTA: getProfileSecondaryAction(profile),
  };
}
