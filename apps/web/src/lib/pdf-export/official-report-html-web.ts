import { escapeHtml } from "@/lib/security/html-escape";
import {
  buildOfficialReportCss,
  type ReportPdfTheme,
} from "./report-pdf-theme";
import { renderInlineMarkdown } from "./official-report-markdown";
import {
  renderChapter,
  renderRows,
  renderWebHero,
} from "./official-report-sections";
import { formatPdfValue } from "./format-pdf-value";
import type { PdfReportPayload } from "./simple-pdf";

type ReportChapter = NonNullable<PdfReportPayload["data"]["chapters"]>[number];

function buildWebReportStatCards(
  stats: NonNullable<PdfReportPayload["data"]["stats"]>,
): string {
  return stats
    .slice(0, 4)
    .map(
      (stat) => `
                    <article class="cmm-card">
                      <div class="cmm-card-label">${escapeHtml(stat.label)}</div>
                      <div class="cmm-card-value">${escapeHtml(formatPdfValue(stat.value))}</div>
                      ${stat.detail ? `<p class="cmm-muted">${escapeHtml(stat.detail)}</p>` : ""}
                    </article>
                  `,
    )
    .join("");
}

function buildWebReportHeader(
  payload: PdfReportPayload,
  title: string,
  generatedAt: string,
): string {
  const hasStats = Boolean(payload.data.stats?.length);
  return `    <section class="cmm-web-header">
      <div class="cmm-web-header__top">
        <div>
          <p class="cmm-web-header__kicker">Livrable officiel CleanMyMap</p>
          <h1 class="cmm-web-header__title">${escapeHtml(title)}</h1>
          <p class="cmm-web-header__subtitle">
            Même structure que la vue web: bandeau de synthèse, sommaire latéral et chapitres
            détaillés dans un flux continu prêt à imprimer.
          </p>
        </div>
        <div class="cmm-web-header__meta">
          <article class="cmm-card">
            <div class="cmm-card-label">Rubrique</div>
            <div class="cmm-card-value">${escapeHtml(payload.rubrique)}</div>
          </article>
          <article class="cmm-card">
            <div class="cmm-card-label">Période</div>
            <div class="cmm-card-value">${escapeHtml(payload.periode)}</div>
          </article>
          <article class="cmm-card">
            <div class="cmm-card-label">Organisation</div>
            <div class="cmm-card-value">${escapeHtml(payload.organizationName?.trim() || payload.organizationType)}</div>
          </article>
          <article class="cmm-card">
            <div class="cmm-card-label">Génération</div>
            <div class="cmm-card-value">${escapeHtml(generatedAt)}</div>
          </article>
        </div>
      </div>
      <div class="cmm-web-pill-row">
        ${(payload.data.summary ?? [])
          .filter((line) => line.trim().length > 0)
          .slice(0, 3)
          .map(
            (line) =>
              `<span class="cmm-web-pill">${renderInlineMarkdown(line)}</span>`,
          )
          .join("")}
      </div>
      ${
        hasStats
          ? `
            <div class="cmm-web-section__grid cmm-web-section__grid--4" style="margin-top: 4mm;">
              ${buildWebReportStatCards(payload.data.stats ?? [])}
            </div>
          `
          : ""
      }
    </section>
`;
}

function buildWebReportNavigation(chapters: ReportChapter[]): string {
  return `      <aside class="cmm-web-aside">
        <p class="cmm-kicker">Navigation</p>
        <h2 class="cmm-section-title">Sommaire cliquable</h2>
        <nav>
          ${chapters
            .map(
              (chapter, index) => `
                <a class="cmm-toc-item" href="#${escapeHtml(chapter.id ?? `chapter-${index + 1}`)}">
                  <span class="cmm-toc-title">${escapeHtml(chapter.title)}</span>
                  ${chapter.subtitle ? `<span class="cmm-toc-subtitle">${escapeHtml(chapter.subtitle)}</span>` : ""}
                </a>
              `,
            )
            .join("")}
        </nav>
        <div class="cmm-callout limite" style="margin-top:4mm;">
          <div class="cmm-callout-title">Lecture rapide</div>
          <p>Le document imprimable reprend la même architecture visuelle que la vue web, avec les mêmes sections et le même rythme de lecture.</p>
        </div>
      </aside>
`;
}

function buildWebReportMain(
  heroChapter: ReportChapter,
  sectionChapters: ReportChapter[],
  payload: PdfReportPayload,
): string {
  return `      <div class="cmm-web-main">
        ${renderVerifiedBranding(payload)}
        ${renderWebHero(heroChapter, payload)}
        ${sectionChapters.map((chapter, index) => renderChapter(chapter, index + 2)).join("\n")}
        ${renderRows(payload)}
      </div>
`;
}

function renderVerifiedBranding(payload: PdfReportPayload): string {
  const brands = payload.data.verifiedOrganizationBranding ?? [];
  if (!brands.length) return "";
  return `<section class="cmm-card" aria-label="Organisateurs vérifiés"><h2>Organisateurs vérifiés</h2>${brands.map((brand) => {
    const logo = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(brand.logoDataUrl) ? brand.logoDataUrl : "";
    const website = brand.websiteHttps && /^https:\/\//.test(brand.websiteHttps) ? brand.websiteHttps : "";
    const contact = [brand.publicContact.label, brand.publicContact.email, brand.publicContact.phone].filter(Boolean).map(escapeHtml).join(" · ");
    const socials = Object.entries(brand.socialLinks).filter(([, url]) => /^https:\/\//.test(url))
      .map(([network, url]) => `<a href="${escapeHtml(url)}">${escapeHtml(network)}</a>`).join(" · ");
    return `<article>
      <img src="${escapeHtml(logo)}" alt="Logo ${escapeHtml(brand.organizationName)}" width="96" height="72" />
      <strong>${escapeHtml(brand.organizationName)}</strong>
      ${website ? ` · <a href="${escapeHtml(website)}">${escapeHtml(website)}</a>` : ""}
      ${contact ? `<p>${contact}</p>` : ""}
      ${socials ? `<p>${socials}</p>` : ""}
      <span> · Branding vérifié v${brand.version}</span>
    </article>`;
  }).join("")}</section>`;
}

export function buildWebReportHtml(
  payload: PdfReportPayload,
  title: string,
  generatedAt: string,
  theme?: ReportPdfTheme,
): string {
  const chapters = payload.data.chapters ?? [];
  const heroChapter = chapters[0] ?? null;
  const sectionChapters = chapters.slice(1);

  if (!heroChapter) return "";

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>${buildOfficialReportCss(theme)}</style>
</head>
<body>
  <main class="cmm-report cmm-web-shell" data-report-theme="${theme ?? "impact"}">
${buildWebReportHeader(payload, title, generatedAt)}
    <div class="cmm-web-layout">
${buildWebReportNavigation(chapters)}
${buildWebReportMain(heroChapter, sectionChapters, payload)}
    </div>
  </main>
</body>
</html>`;
}
