export const FEEDBACK_PAGE_TARGETS_REVISION = "act026-feedback-targets-v1";

export const FEEDBACK_PAGE_TARGETS = [
  {
    pageId: "page-sections-feedback",
    route: "/sections/feedback",
    label: { fr: "Idées et problèmes", en: "Ideas and issues" },
  },
  {
    pageId: "page-actions-new",
    route: "/actions/new",
    label: { fr: "Préparer une action", en: "Prepare an action" },
  },
  {
    pageId: "page-actions-map",
    route: "/actions/map",
    label: { fr: "Carte des actions", en: "Action map" },
  },
  {
    pageId: "page-methodologie",
    route: "/methodologie",
    label: { fr: "Méthodologie", en: "Methodology" },
  },
] as const;

type FeedbackPageTarget = (typeof FEEDBACK_PAGE_TARGETS)[number];
export type FeedbackPageId = FeedbackPageTarget["pageId"];

export function resolveFeedbackPageTarget(value: unknown): FeedbackPageTarget | null {
  if (typeof value !== "string") return null;
  return FEEDBACK_PAGE_TARGETS.find((target) => target.pageId === value) ?? null;
}

export function resolveFeedbackPageTargetFromPath(value: unknown): FeedbackPageTarget | null {
  if (typeof value !== "string" || !value.startsWith("/")) return null;
  const route = value.split(/[?#]/, 1)[0];
  return FEEDBACK_PAGE_TARGETS.find((target) => target.route === route) ?? null;
}
