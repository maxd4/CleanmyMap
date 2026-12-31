import {
  CAPTURE_MODE_INITIALIZER_SCRIPT,
} from "@/lib/ui/initializer-scripts";

export function CaptureModeInitializer() {
  return (
    <script
      id="cleanmymap-capture-mode-initializer"
      dangerouslySetInnerHTML={{ __html: CAPTURE_MODE_INITIALIZER_SCRIPT }}
    />
  );
}

export {
  CAPTURE_MODE_INITIALIZER_SCRIPT,
  CAPTURE_MODE_QUERY_PARAM,
  CAPTURE_MODE_QUERY_VALUE,
} from "@/lib/ui/initializer-scripts";
