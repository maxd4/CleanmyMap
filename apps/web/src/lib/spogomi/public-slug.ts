function normalizedSlugCharacters(value: string): string {
  const decomposed = value.normalize("NFKD").toLowerCase();
  let slug = "";
  let pendingSeparator = false;

  for (const character of decomposed) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint >= 0x0300 && codePoint <= 0x036f) continue;

    const isAsciiLetter = character >= "a" && character <= "z";
    const isAsciiDigit = character >= "0" && character <= "9";
    if (isAsciiLetter || isAsciiDigit) {
      if (pendingSeparator && slug.length > 0) slug += "-";
      slug += character;
      pendingSeparator = false;
    } else if (slug.length > 0) {
      pendingSeparator = true;
    }
  }

  return slug;
}

const SPOGOMI_RESERVED_EVENT_SLUGS = new Set(["nouveau", "mes-evenements"]);

export function isReservedSpogomiEventSlug(slug: string): boolean {
  return SPOGOMI_RESERVED_EVENT_SLUGS.has(slug);
}

export function normalizeSpogomiEventSlug(name: string): string {
  const truncatedSlug = normalizedSlugCharacters(name).slice(0, 72).replace(/-+$/, "");
  return truncatedSlug || "evenement-spogomi";
}
