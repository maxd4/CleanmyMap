import Link from "next/link";

export function PersonalDataPrivacyNotice({
  locale,
  purpose,
}: {
  locale: "fr" | "en";
  purpose: "request" | "invitation";
}) {
  const isEnglish = locale === "en";
  const scope = isEnglish
    ? purpose === "request" ? "the related request" : "this invitation"
    : purpose === "request" ? "la demande concernée" : "cette invitation";

  return (
    <p className="text-xs text-slate-600">
      {isEnglish
        ? `Personal details are used only to handle ${scope}. See our `
        : `Les données personnelles servent uniquement à traiter ${scope}. Consultez notre `}
      <Link className="underline" href="/politique-confidentialite">
        {isEnglish ? "privacy policy" : "politique de confidentialité"}
      </Link>.
    </p>
  );
}
