"use client";

import { useState } from "react";
import { FeedbackSectionDashboardForm } from "./feedback-section-dashboard-form";
import { FeedbackSectionDashboardGuidance } from "./feedback-section-dashboard-guidance";
import { FeedbackHistory } from "./feedback-history";
import { FeedbackPageEvaluation } from "./feedback-page-evaluation";
import {
  FEEDBACK_PAGE_TARGETS_REVISION,
  type FeedbackPageId,
} from "@/lib/community/feedback-page-targets";
import type { FeedbackSectionDashboardProps } from "./feedback-section-dashboard.types";

export type { FeedbackSectionDashboardProps } from "./feedback-section-dashboard.types";

export function FeedbackSectionDashboard(props: FeedbackSectionDashboardProps) {
  const [contextPageId, setContextPageId] = useState<FeedbackPageId | null>(props.initialContextPageId);
  const [contextRevision, setContextRevision] = useState(FEEDBACK_PAGE_TARGETS_REVISION);
  return (
    <div className="space-y-10 pb-20 pt-2 text-slate-950">
      <FeedbackSectionDashboardForm
        {...props}
        contextPageId={contextPageId}
        onContextPageIdChange={setContextPageId}
        contextRevision={contextRevision}
        onContextRevisionChange={setContextRevision}
      />
      <FeedbackPageEvaluation key={contextPageId ?? "no-page"} locale={props.locale} pageId={contextPageId} />
      <FeedbackHistory locale={props.locale} />
      <FeedbackSectionDashboardGuidance locale={props.locale} />
    </div>
  );
}
