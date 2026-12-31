const CONTENT_REPORT_PATH = "/signaler-contenu-illicite";
const MAX_CONTENT_URL_LENGTH = 2048;
const MAX_CONTENT_TYPE_LENGTH = 120;
const MAX_CONTENT_ID_LENGTH = 160;

type LegalContentReportContext = {
  contentUrl: string;
  contentType: string;
  contentId: string;
};

function canonicalOrigin(): URL {
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://cleanmymap.fr";
  try {
    const parsed = new URL(configuredOrigin);
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.username && !parsed.password) {
      return new URL(parsed.origin);
    }
  } catch {
    // Use the canonical production origin when local configuration is malformed.
  }
  return new URL("https://cleanmymap.fr");
}

export function normalizeLegalContentUrl(value: string | null | undefined): string | null {
  if (!value || value.length > MAX_CONTENT_URL_LENGTH) return null;
  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username.length > 0 ||
      parsed.password.length > 0
    ) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function readLegalContentReportContext(params: URLSearchParams): LegalContentReportContext {
  return {
    contentUrl: normalizeLegalContentUrl(params.get("contentUrl")) ?? "",
    contentType: params.get("contentType")?.trim().slice(0, MAX_CONTENT_TYPE_LENGTH) ?? "",
    contentId: params.get("contentId")?.trim().slice(0, MAX_CONTENT_ID_LENGTH) ?? "",
  };
}

export function buildLegalContentReportHref(context: {
  contentPath: string;
  contentType: string;
  contentId: string;
}): string {
  const origin = canonicalOrigin();
  let contentUrl: string | null = null;
  try {
    contentUrl = normalizeLegalContentUrl(new URL(context.contentPath, origin).href);
  } catch {
    contentUrl = null;
  }
  if (!contentUrl) return CONTENT_REPORT_PATH;

  const reportUrl = new URL(CONTENT_REPORT_PATH, origin);
  reportUrl.searchParams.set("contentUrl", contentUrl);
  const contentType = context.contentType.trim().slice(0, MAX_CONTENT_TYPE_LENGTH);
  const contentId = context.contentId.trim().slice(0, MAX_CONTENT_ID_LENGTH);
  if (contentType) reportUrl.searchParams.set("contentType", contentType);
  if (contentId) reportUrl.searchParams.set("contentId", contentId);
  return `${reportUrl.pathname}${reportUrl.search}`;
}
