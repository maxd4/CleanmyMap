export type LightCelebrationPreview = {
  title: string;
  message: string;
  tone: "generic";
  icon: string;
  durationMs: number;
  confetti: boolean;
  sound: boolean;
  source: string;
};

export function buildLightCelebrationPreview(locale: string): LightCelebrationPreview {
  const fr = locale === "fr";
  return {
    title: fr ? "Palier atteint" : "Threshold reached",
    message: fr
      ? "Aperçu d’un retour fonctionnel sous forme de notification temporaire."
      : "Preview of functional feedback as a temporary notification.",
    tone: "generic",
    icon: "✨",
    durationMs: 2800,
    confetti: false,
    sound: false,
    source: "light-celebrations-panel",
  };
}
