"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
type Brand = {
  organizationName: string;
  logoDataUrl: string;
  websiteHttps: string | null;
  version: number;
  publicContact: { label?: string; email?: string; phone?: string };
  socialLinks: Record<string, string>;
};
export function VerifiedActionBranding({ actionId, locale = "fr" }: { actionId: string; locale?: "fr" | "en" }) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => { const controller = new AbortController();
    void fetch(`/api/actions/${encodeURIComponent(actionId)}/branding`, { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const body = await response.json() as { organizations?: Brand[] };
      setBrands(body.organizations ?? []);
    }).catch(() => { if (!controller.signal.aborted) setUnavailable(true); }); return () => controller.abort();
  }, [actionId]);
  if (unavailable || !brands.length) return null;
  return <section className="mt-3 rounded-xl border p-3" aria-label={locale === "en" ? "Verified organizers" : "Organisateurs vérifiés"}>
    <h3 className="font-semibold">{locale === "en" ? "Verified organizers" : "Organisateurs vérifiés"}</h3>
    <ul className="mt-2 flex flex-wrap gap-3">{brands.map((brand) => <li key={`${brand.organizationName}-${brand.version}`} className="flex items-center gap-2">
      <Image unoptimized src={brand.logoDataUrl} alt={locale === "en" ? `${brand.organizationName} logo` : `Logo de ${brand.organizationName}`} width={48} height={40} className="max-h-10 max-w-12 object-contain" />
      <div>
        <span>{brand.organizationName}</span>
        {brand.websiteHttps ? <> · <a href={brand.websiteHttps} target="_blank" rel="noreferrer">{brand.websiteHttps}</a></> : null}
        {brand.publicContact.email ? <> · <a href={`mailto:${brand.publicContact.email}`}>{brand.publicContact.email}</a></> : null}
        {Object.entries(brand.socialLinks).map(([network, url]) => <span key={network}> · <a href={url} target="_blank" rel="noreferrer">{network}</a></span>)}
      </div>
    </li>)}</ul>
  </section>;
}
