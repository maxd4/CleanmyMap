import type { FeedbackSectionProps, FeedbackSectionContext, Locale } from "./feedback-section.shared";
import type { FeedbackType } from "./questionnaire-config";
import type { FeedbackPageId } from "@/lib/community/feedback-page-targets";

export type FeedbackSectionDashboardProps = Pick<
  FeedbackSectionContext,
  "pagePath" | "supportPrefill"
> & {
  source: NonNullable<FeedbackSectionProps["source"]>;
  locale: Locale;
  initialContextPageId: FeedbackPageId | null;
  selectedType: FeedbackType;
  onSelectType: (type: FeedbackType) => void;
};
