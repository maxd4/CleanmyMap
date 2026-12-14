const BASE_URL = new URL("https://cleanmymap.invalid");
const CONSULTABLE_DOCUMENT = /\.(?:pdf|png|jpe?g|gif|webp|svg|avif|txt|md|markdown|docx?|xlsx?|pptx?)$/i;

/** @param {string} href */
export function classifyLinkOpening(href) {
  if (/^(?:mailto|tel):/i.test(href)) return "native";

  let url;
  try {
    url = new URL(href, BASE_URL);
  } catch {
    return "other";
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return "other";
  if (url.origin !== BASE_URL.origin) return "new-tab";
  if (CONSULTABLE_DOCUMENT.test(url.pathname)) return "new-tab";
  if (/^\/(?:docs|documentation)\//i.test(url.pathname)) return "new-tab";
  return "same-tab";
}

/** @param {string} href @param {boolean | undefined} explicit */
export function shouldOpenLinkInNewTab(href, explicit) {
  const kind = classifyLinkOpening(href);
  if (kind === "native" || kind === "other") return false;
  return explicit === true || kind === "new-tab";
}

/** @param {boolean | string | undefined} value */
export function isDownloadRequested(value) {
  return value !== undefined && value !== false;
}
