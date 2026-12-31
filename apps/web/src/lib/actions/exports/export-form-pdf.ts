import type { ExportForm } from "./export-form-contract";
import { createClientIdentifier } from "@/lib/client-identifier";
import { LOCAL_PRINT_FONT_STACK } from "@/lib/pdf-export/print-font-stack";
import { getPlaceTypeLabel } from "@/lib/actions/place-type-options";
import { escapeHtml } from "@/lib/security/html-escape";

function row(label: string, value: string): string {
  if (!value) return "";
  return `
    <tr>
      <td style="padding:8px 12px;font-size:12px;color:#64748b;font-weight:600;white-space:nowrap;width:40%">${escapeHtml(label)}</td>
      <td style="padding:8px 12px;font-size:13px;color:#0f172a;font-weight:500">${escapeHtml(value)}</td>
    </tr>`;
}

function section(title: string, rows: string): string {
  if (!rows.trim()) return "";
  return `
    <div style="margin-bottom:28px">
      <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:#10b981;margin-bottom:8px">${escapeHtml(title)}</div>
      <table style="width:100%;border-collapse:collapse;background:#f8fafc;border-radius:12px;overflow:hidden">
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function buildExportSections(form: ExportForm, actorName: string) {
  const identityRows =
    row("Déclarant", actorName) +
    row("Date de l'action", form.actionDate) +
    row("Association", form.associationName) +
    row("Bénévoles", form.volunteersCount ? `${form.volunteersCount} personne(s)` : "") +
    row("Durée", form.durationMinutes ? `${form.durationMinutes} min` : "");
  const harvestRows =
    row("Déchets collectés", form.wasteKg ? `${form.wasteKg} kg` : "") +
    row("Mégots", form.wasteMegotsKg ? `${form.wasteMegotsKg} kg` : "") +
    row("Type de lieu", getPlaceTypeLabel(form.placeType) ?? "");
  const locationRows =
    row("Lieu", form.locationLabel) +
    row("Départ", form.departureLocationLabel) +
    row("Arrivée", form.arrivalLocationLabel) +
    row("Latitude", form.latitude) +
    row("Longitude", form.longitude);

  return {
    identity: section("Identité & Organisation", identityRows),
    harvest: section("Récolte", harvestRows),
    location: section("Localisation", locationRows),
    notes: section("Notes", row("Notes", form.notes ?? "")),
  };
}

export function exportFormAsPdf(form: ExportForm, actorName: string): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.opener = null;

  const date = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date());

  const sections = buildExportSections(form, actorName);

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8"/>
  <title>Déclaration CleanMyMap</title>
  <style>
    @page { size: A4; margin: 20mm 18mm; }
    body { font-family: ${LOCAL_PRINT_FONT_STACK}; color: #0f172a; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    table tr:not(:last-child) td { border-bottom: 1px solid #e2e8f0; }
    @media print { .no-print { display: none !important; } }
  </style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px;padding-bottom:20px;border-bottom:2px solid #10b981">
    <div>
      <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.15em;color:#10b981;margin-bottom:6px">CleanMyMap</div>
      <h1 style="font-size:26px;font-weight:700;margin:0;color:#0f172a">Déclaration d'action</h1>
      <p style="font-size:12px;color:#64748b;margin:4px 0 0">Généré le ${escapeHtml(date)}</p>
    </div>
    <div style="text-align:right;font-size:10px;color:#94a3b8;font-family:monospace">
      ${escapeHtml(createClientIdentifier("CMM-FORM").toUpperCase())}
    </div>
  </div>

  ${sections.identity}
  ${sections.harvest}
  ${sections.location}
  ${sections.notes}

  <div style="margin-top:40px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:10px;color:#94a3b8;display:flex;justify-content:space-between">
    <span>CleanMyMap — Plateforme citoyenne de dépollution</span>
    <span>Document non contractuel</span>
  </div>

  <script>
    window.addEventListener("load", () => setTimeout(() => { window.print(); }, 600));
    window.addEventListener("afterprint", () => window.close());
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
