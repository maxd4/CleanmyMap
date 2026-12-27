"use client";

import { ActionLocationInputs } from "../action-location-inputs";
import type { ActionStepLocationProps } from "../action-location.types";
import { ActionStepLocationDetails } from "./action-step-location-details";

export function ActionStepLocation({
  mode = "all",
  ...props
}: ActionStepLocationProps) {
  if (mode === "primary") {
    return <ActionLocationInputs {...props} mode={mode} />;
  }
  return <ActionStepLocationDetails {...props} mode={mode} />;
}
