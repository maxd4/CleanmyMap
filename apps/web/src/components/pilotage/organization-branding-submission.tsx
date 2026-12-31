"use client";
import { useEffect, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";

type Version = {
  brandingId: string;
  version: number;
  status: string;
  websiteHttps: string | null;
  hasLogo: boolean;
};
export function OrganizationBrandingSubmission({ organizationId, locale }: { organizationId: string; locale: "fr" | "en" }) {
  const en = locale === "en";
  const [versions, setVersions] = useState<Version[]>([]);
  const [canSubmit, setCanSubmit] = useState(false);
  const [website, setWebsite] = useState("");
  const [publicEmail, setPublicEmail] = useState("");
  const [contactConsent, setContactConsent] = useState(false);
  const [instagram, setInstagram] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function refresh() {
    const response = await fetch(`/api/organizations/${encodeURIComponent(organizationId)}/branding`, { cache: "no-store" });
    if (!response.ok) throw new Error();
    const body = await response.json() as { versions: Version[] }; setVersions(body.versions);
  }
  useEffect(() => {
    let active = true;
    void fetch(`/api/organizations/${encodeURIComponent(organizationId)}/branding`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Branding unavailable");
        return await response.json() as { canSubmit: boolean; versions: Version[] };
      })
      .then((body) => { if (active) { setCanSubmit(body.canSubmit); setVersions(body.versions); } })
      .catch(() => { if (active) setCanSubmit(false); });
    return () => { active = false; };
  }, [organizationId, en]);
  if (!canSubmit) return null;
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/organizations/${encodeURIComponent(organizationId)}/branding`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ websiteHttps: website || null,
          publicContact: contactConsent && publicEmail ? { email: publicEmail } : {}, publicContactConsent: contactConsent,
          socialLinks: instagram ? { instagram } : {}, requestId: crypto.randomUUID() }) });
      const body = await response.json() as { brandingId?: string };
      if (!response.ok || !body.brandingId) throw new Error();
      if (file) {
        const upload = await fetch(`/api/organizations/${encodeURIComponent(organizationId)}/branding/${body.brandingId}/logo`, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
        if (!upload.ok) throw new Error();
      }
      await refresh(); setWebsite(""); setPublicEmail(""); setContactConsent(false); setInstagram(""); setFile(null); setMessage(en ? "Submitted for administrator review." : "Transmis pour validation par l’administration.");
    } catch { setMessage(en ? "Submission failed; check the URL and image format." : "Échec de l’envoi; vérifiez l’URL et le format du logo."); }
    finally { setBusy(false); }
  }
  return <CmmCard className="space-y-3"><h2 className="font-bold">{en ? "Verified organization branding" : "Branding vérifié de la structure"}</h2>
    <p>{en ? "A CleanMyMap administrator reviews each version before publication." : "Chaque version est vérifiée par un administrateur CleanMyMap avant publication."}</p>
    <form className="space-y-2" onSubmit={(event) => void submit(event)}>
      <label className="block">{en ? "HTTPS website" : "Site HTTPS"}
        <input className="block w-full" type="url" pattern="https://.*" value={website} onChange={(event) => setWebsite(event.target.value)} />
      </label>
      <label className="block">Instagram
        <input className="block w-full" type="url" pattern="https://.*" value={instagram} onChange={(event) => setInstagram(event.target.value)} />
      </label>
      <label className="block">{en ? "Public contact email" : "Courriel public"}
        <input className="block w-full" type="email" value={publicEmail} onChange={(event) => setPublicEmail(event.target.value)} />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={contactConsent} onChange={(event) => setContactConsent(event.target.checked)} />
        {en ? "I explicitly consent to publishing this contact." : "Je consens explicitement à publier ce contact."}
      </label>
      <label className="block">{en ? "Logo (JPEG, PNG or WebP; up to 128 KiB)" : "Logo (JPEG, PNG ou WebP; 128 Kio maximum)"}
        <input className="block" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
      </label>
      <button disabled={busy}>{en ? "Submit version" : "Transmettre la version"}</button>
    </form>
    <ul>{versions.map((item) => <li key={item.brandingId}>Version {item.version} — {item.status}{item.hasLogo ? " · logo" : ""}</li>)}</ul>
    {message ? <p role="status">{message}</p> : null}
  </CmmCard>;
}
