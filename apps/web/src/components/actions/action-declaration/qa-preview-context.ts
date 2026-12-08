"use client";

import { createContext, useContext } from "react";

const QaPreviewContext = createContext(false);
export const QaPreviewProvider = QaPreviewContext.Provider;
export function useQaPreviewMode() {
  return useContext(QaPreviewContext);
}
