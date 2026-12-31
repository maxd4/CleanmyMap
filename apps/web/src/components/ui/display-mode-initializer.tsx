import { DISPLAY_MODE_INITIALIZER_SCRIPT } from "@/lib/ui/initializer-scripts";

export function DisplayModeInitializer() {
  return (
    <script
      id="cleanmymap-display-mode-initializer"
      dangerouslySetInnerHTML={{ __html: DISPLAY_MODE_INITIALIZER_SCRIPT }}
    />
  );
}

export { DISPLAY_MODE_INITIALIZER_SCRIPT } from "@/lib/ui/initializer-scripts";
