"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { useEffect, useRef, useState } from "react";
import GamificationToast from "./gamification-toast";
import {
  GAMIFICATION_CELEBRATION_EVENT,
  type GamificationCelebrationPayload,
} from "@/lib/gamification/reconciliation/celebration";

type CelebrationState = GamificationCelebrationPayload & {
  id: number;
};

export function GamificationCelebrationHost() {
  const [toast, setToast] = useState<CelebrationState | null>(null);
  const { displayMode, hasResolvedClientPreferences } = useSitePreferences();
  const reducedMotion = useReducedMotion();
  const canCelebrate = hasResolvedClientPreferences && displayMode === "exhaustif" && !reducedMotion;
  const staticToast = !hasResolvedClientPreferences || displayMode === "sobre" || Boolean(reducedMotion);
  const recentKeysRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const handleCelebration = (event: Event) => {
      const customEvent = event as CustomEvent<GamificationCelebrationPayload>;
      const payload = customEvent.detail;
      const now = Date.now();
      for (const [key, timestamp] of recentKeysRef.current.entries()) {
        if (now - timestamp > 2 * 60 * 1000) {
          recentKeysRef.current.delete(key);
        }
      }

      if (payload.dedupeKey && recentKeysRef.current.has(payload.dedupeKey)) {
        return;
      }

      if (payload.dedupeKey) {
        recentKeysRef.current.set(payload.dedupeKey, now);
      }

      setToast({
        id: Date.now(),
        title: payload.title,
        message: payload.message,
        tone: payload.tone ?? "generic",
        icon: payload.icon,
        durationMs: payload.durationMs,
        confetti: payload.confetti,
        sound: payload.sound,
        source: payload.source,
      });
    };

    window.addEventListener(GAMIFICATION_CELEBRATION_EVENT, handleCelebration);
    return () => {
      window.removeEventListener(GAMIFICATION_CELEBRATION_EVENT, handleCelebration);
    };
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }

    const timeout = window.setTimeout(
      () => setToast(null),
      toast.durationMs ?? 4200,
    );

    return () => window.clearTimeout(timeout);
  }, [toast]);


  const renderedToast = toast;

  if (!renderedToast) {
    return null;
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={renderedToast.id}
        data-motion-role="transient"
        initial={staticToast ? false : canCelebrate ? { opacity: 0, y: 18, scale: 0.96 } : { opacity: 0 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={staticToast ? { opacity: 1 } : canCelebrate ? { opacity: 0, y: 16, scale: 0.98 } : { opacity: 0 }}
        transition={staticToast ? { duration: 0 } : canCelebrate ? { type: "spring", damping: 24, stiffness: 320 } : { duration: 0.15 }}
        className="fixed bottom-4 right-4 z-[95] w-[min(24rem,calc(100vw-2rem))]"
      >
        <GamificationToast
          title={renderedToast.title}
          message={renderedToast.message}
          icon={renderedToast.icon}
          tone={renderedToast.tone}
          onClose={() => setToast(null)}
        />
      </motion.div>
    </AnimatePresence>
  );
}
