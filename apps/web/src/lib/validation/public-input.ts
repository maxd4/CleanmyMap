const PLACEHOLDER_HOSTS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "localhost",
  "127.0.0.1",
  "::1",
]);

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function hasHttpsProtocol(url: string | undefined): boolean {
  if (!url || typeof url !== "string") return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function isPlaceholderHost(hostname: string): boolean {
  const normalizedHost = hostname.trim().toLowerCase();
  return PLACEHOLDER_HOSTS.has(normalizedHost)
    || Array.from(PLACEHOLDER_HOSTS).some((placeholder) => normalizedHost.endsWith(`.${placeholder}`));
}

export function isPlaceholderUrl(url: string): boolean {
  try {
    return isPlaceholderHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function normalizePublicChannelUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "mailto:" || parsed.protocol === "tel:") return trimmed;
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (isPlaceholderHost(parsed.hostname)) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function isIsoDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = value.match(ISO_DATE_PATTERN);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)
    || month < 1 || month > 12 || day < 1 || day > 31
  ) return false;

  const normalized = new Date(Date.UTC(year, month - 1, day));
  return normalized.getUTCFullYear() === year
    && normalized.getUTCMonth() === month - 1
    && normalized.getUTCDate() === day;
}

export function is24HourTimeString(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 5 || value[2] !== ":") return false;
  const hour = Number(value.slice(0, 2));
  const minute = Number(value.slice(3, 5));
  return Number.isInteger(hour) && Number.isInteger(minute)
    && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}
