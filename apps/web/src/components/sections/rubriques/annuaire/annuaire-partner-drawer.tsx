"use client";

import { createPortal } from "react-dom";
import { useEffect, useId, useRef } from "react";
import { AnimatePresence } from "framer-motion";
import { useReducedMotion } from "framer-motion";
import type { EnrichedAnnuaireEntry } from "./annuaire-helpers";
import type { CanonicalPublicEntityProjection,CanonicalPublicEntityRef } from "@/lib/partners/public-entity-projection";
import { AnnuairePartnerDrawerPanel } from "./annuaire-partner-drawer.panel";

interface AnnuairePartnerDrawerProps {
  entry: EnrichedAnnuaireEntry | null;
  projection?:CanonicalPublicEntityProjection;
  onOpenEntity?:(ref:CanonicalPublicEntityRef)=>void;
  isOpen: boolean;
  onClose: () => void;
  fr: boolean;
}

function resolveDrawerEntryId(
  projection: CanonicalPublicEntityProjection | undefined,
  entry: EnrichedAnnuaireEntry | null,
): string | undefined {
  const identity = projection?.identity;
  if (identity?.annuaireEntryId !== undefined && identity.annuaireEntryId !== null) return identity.annuaireEntryId;
  if (identity?.networkActorId !== undefined && identity.networkActorId !== null) return identity.networkActorId;
  if (identity?.institutionId !== undefined && identity.institutionId !== null) return identity.institutionId;
  return entry?.id;
}

function usePartnerDrawerFocusManagement({
  entryId,
  isOpen,
  onClose,
  drawerRef,
  closeButtonRef,
  restoreFocusRef,
}: {
  entryId: string | undefined;
  isOpen: boolean;
  onClose: () => void;
  drawerRef: React.RefObject<HTMLDivElement | null>;
  closeButtonRef: React.RefObject<HTMLButtonElement | null>;
  restoreFocusRef: React.MutableRefObject<HTMLElement | null>;
}) {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen || !entryId) return;

    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => {
        const closedDetails = element.closest("details:not([open])");
        return !closedDetails || (element.tagName === "SUMMARY" && element.parentElement === closedDetails);
      });
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (!first || !last) {
        event.preventDefault();
        drawerRef.current?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (restoreFocusRef.current?.isConnected) restoreFocusRef.current.focus();
      restoreFocusRef.current = null;
    };
  }, [closeButtonRef, drawerRef, entryId, isOpen, restoreFocusRef]);
}

export function AnnuairePartnerDrawer({ entry, projection, onOpenEntity, isOpen, onClose, fr }: AnnuairePartnerDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const drawerTitleId = useId();
  const entryId = resolveDrawerEntryId(projection, entry);
  const shouldReduceMotion = useReducedMotion();

  usePartnerDrawerFocusManagement({ entryId, isOpen, onClose, drawerRef, closeButtonRef, restoreFocusRef });

  if (!entry && !projection) return null;

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      <AnnuairePartnerDrawerPanel
        drawerRef={drawerRef}
        closeButtonRef={closeButtonRef}
        drawerTitleId={drawerTitleId}
        entry={entry}
        projection={projection}
        onOpenEntity={onOpenEntity}
        isOpen={isOpen}
        onClose={onClose}
        fr={fr}
        shouldReduceMotion={shouldReduceMotion}
      />
    </AnimatePresence>,
    document.body,
  );
}
