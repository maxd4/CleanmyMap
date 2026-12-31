"use client";

import { useId, type ReactNode } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmDialog } from "@/components/ui/cmm-dialog";

/** Keep this module opt-in: consumers should load it with React.lazy or next/dynamic. */
type QuestEffectOverlayProps = Readonly<{
  open: boolean;
  title: string;
  description?: string;
  closeLabel: string;
  children: ReactNode;
  onClose: () => void;
}>;

export function QuestEffectOverlay({
  open,
  title,
  description,
  closeLabel,
  children,
  onClose,
}: QuestEffectOverlayProps) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <CmmDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy={titleId}
      ariaDescribedBy={description ? descriptionId : undefined}
      size="md"
    >
      <div className="space-y-4">
        <header className="cmm-modal-header-sticky space-y-1">
          <h2 id={titleId} className="text-lg font-semibold cmm-text-primary">
            {title}
          </h2>
          {description ? (
            <p id={descriptionId} className="text-sm cmm-text-secondary">
              {description}
            </p>
          ) : null}
        </header>
        <div className="min-w-0">{children}</div>
        <footer className="cmm-modal-footer-sticky flex justify-end">
          <CmmButton type="button" tone="secondary" onClick={onClose}>
            {closeLabel}
          </CmmButton>
        </footer>
      </div>
    </CmmDialog>
  );
}

export default QuestEffectOverlay;
