"use client";

import type { LucideIcon } from"lucide-react";
import {
 Award,
 BadgeCheck,
 Building2,
 Crown,
 Droplets,
 Leaf,
 Medal,
 Shield,
 Sparkles,
 Target,
 Trophy,
 Users,
 Zap,
 SlidersHorizontal,
 Footprints,
 Compass,
 CalendarDays,
 Layers,
 BookOpen,
 ShieldCheck,
 Route,
 MessagesSquare,
 UserRoundCheck,
 Handshake,
 Flag,
 Cigarette,
 Recycle,
 Trash2,
 Wine,
 Megaphone,
 Scale,
 ListChecks,
 FileCheck,
 MapPinned,
 UserPlus,
 Bug,
 Lightbulb,
 Wrench,
 MapPin,
 Map,
 Mountain,
 Globe,
 Repeat,
 ClipboardCheck,
 FilePen,
 ChartNoAxesCombined,
 HeartHandshake,
 Star,
 School,
} from"lucide-react";

export type BadgeIconName =
 |"award"
 |"badge-check"
 |"building-2"
 |"crown"
 |"droplets"
 |"leaf"
 |"medal"
 |"shield"
 |"sparkles"
 |"target"
 |"trophy"
 |"users"
 |"zap"
 |"sliders-horizontal"
 |"footprints"
 |"compass"
 |"calendar-days"
 |"layers"
 |"book-open"
 |"shield-check"
 |"route"
 |"messages-square"
 |"user-round-check"
 |"handshake"
 |"flag"
 |"cigarette"
 |"recycle"
 |"trash-2"
 |"wine"
 |"megaphone"
 |"scale"
 |"list-checks"
 |"file-check"
 |"map-pinned"
 |"user-plus"
 |"bug"
 |"lightbulb"
 |"wrench"
 |"map-pin"
 |"map"
 |"mountain"
 |"globe"
 |"repeat"
 |"clipboard-check"
 |"file-pen"
 |"chart-no-axes-combined"
 |"heart-handshake"
 |"star"
 |"school";

const ICONS: Record<BadgeIconName, LucideIcon> = {
 award: Award,
"badge-check": BadgeCheck,
 "building-2": Building2,
 crown: Crown,
 droplets: Droplets,
 leaf: Leaf,
 medal: Medal,
 shield: Shield,
 sparkles: Sparkles,
 target: Target,
 trophy: Trophy,
 users: Users,
 zap: Zap,
"sliders-horizontal": SlidersHorizontal,
 "footprints": Footprints,
 "compass": Compass,
 "calendar-days": CalendarDays,
 "layers": Layers,
 "book-open": BookOpen,
 "shield-check": ShieldCheck,
 "route": Route,
 "messages-square": MessagesSquare,
 "user-round-check": UserRoundCheck,
 "handshake": Handshake,
 "flag": Flag,
 "cigarette": Cigarette,
 "recycle": Recycle,
 "trash-2": Trash2,
 "wine": Wine,
 "megaphone": Megaphone,
 "scale": Scale,
 "list-checks": ListChecks,
 "file-check": FileCheck,
 "map-pinned": MapPinned,
 "user-plus": UserPlus,
 "bug": Bug,
 "lightbulb": Lightbulb,
 "wrench": Wrench,
 "map-pin": MapPin,
 "map": Map,
 "mountain": Mountain,
 "globe": Globe,
 "repeat": Repeat,
 "clipboard-check": ClipboardCheck,
 "file-pen": FilePen,
 "chart-no-axes-combined": ChartNoAxesCombined,
 "heart-handshake": HeartHandshake,
 "star": Star,
 "school": School,
};

const GAMIFICATION_LABEL_ICON_KEYS: Record<string, BadgeIconName> = {
"Contributeur regulier":"zap",
"Contributeur confirme":"shield",
"Pilier terrain":"crown",
"Referent impact":"target",
"Contributeur utile":"award",
"Contributeur vérifié":"award",
"Terrain vérifié":"users",
"Relais vérifié":"sparkles",
"Association vérifiée":"target",
"Mentorat vérifié":"shield",
"Très régulier":"shield",
"Régulier":"zap",
"En continuité":"users",
"Ponctuel":"sparkles",
"Mentor local":"award",
"Coordinateur fiable":"target",
"Relais utile":"sparkles",
// COMPATIBILITY/LEGACY labels retained for historical badge payloads only.
"Expert Mégots (Or)":"droplets",
"Chasseur de Mégots (Argent)":"droplets",
"Ramasseur de Mégots (Bronze)":"droplets",
"Héros du Nettoyage (Or)":"trophy",
"Force de la Nature (Argent)":"leaf",
"Bras Armé (Bronze)":"award",
"Sentinelle Exemplaire":"badge-check",
"Données de Qualité":"sparkles",
"Première trace utile":"badge-check",
"Trace fondatrice":"sparkles",
"Équilibre des contextes":"sliders-horizontal",
"Equilibre des contextes":"sliders-horizontal",
"Pilier de Communauté":"users",
"Esprit d'Équipe":"users",
};

const ACCOUNT_BADGE_ICON_KEYS: Record<string, BadgeIconName> = {
 admin:"shield",
 role_admin:"crown",
 role_benevole:"users",
 role_coordinateur:"target",
 role_scientifique:"sparkles",
 role_entreprise:"building-2",
 role_elu:"badge-check",
 role_max:"shield",
 profile_admin:"shield",
 profile_benevole:"users",
 profile_coordinateur:"target",
 profile_scientifique:"sparkles",
 profile_entreprise:"building-2",
 profile_elu:"badge-check",
 profile_max:"shield",
 pioneer:"zap",
 mentor:"award",
 cleanwalk_10:"medal",
 cleanwalk_50:"trophy",
 impact_100kg:"droplets",
};

export function getGamificationBadgeIconName(label: string): BadgeIconName {
 return GAMIFICATION_LABEL_ICON_KEYS[label] ??"award";
}

export function getAccountBadgeIconName(iconKey: string): BadgeIconName {
 return ACCOUNT_BADGE_ICON_KEYS[iconKey] ??"award";
}

export function BadgePictogram({
 name,
 className,
 size = 18,
}: {
 name: BadgeIconName | string;
 className?: string;
 size?: number;
}) {
 const Icon = ICONS[Object.prototype.hasOwnProperty.call(ICONS, name) ? (name as BadgeIconName) :"award"];
 return <Icon size={size} className={className} strokeWidth={2.25} />;
}
