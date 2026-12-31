import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { CmmPageLayout, CmmSectionGroup } from "@/components/ui/cmm-section";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = buildPageMetadata("/politique-cookies", {
  title: "Politique cookies",
  description:
    "Politique cookies de CleanMyMap : cookies essentiels, préférences locales, consentement, analytics et gestion du choix utilisateur.",
  keywords: [
    "politique cookies",
    "cookies",
    "cleanmymap",
    "consentement",
    "analytics",
  ],
});

function CookieTypeCard({
  title,
  label,
  items,
}: {
  title: string;
  label: string;
  items: string[];
}) {
  return (
    <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-600">
        {label}
      </p>
      <h2 className="text-xl font-bold text-slate-950">{title}</h2>
      <ul className="cmm-text-body space-y-2">
        {items.map((item) => (
          <li key={item} className="flex gap-3">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CookiePolicySections() {
  return (
    <>
      <section className="space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5">
        <h2 className="text-xl font-bold text-slate-950">
          1. Choix de consentement
        </h2>
        <p className="cmm-text-body">
          La bannière de consentement propose deux choix de même niveau : tout
          accepter ou tout refuser. Les services essentiels au fonctionnement du
          site restent actifs dans les deux cas. Le choix est mémorisé pendant 6
          mois.
        </p>
        <p className="cmm-text-body">
          La préférence est enregistrée dans <strong>localStorage</strong> sous{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5">
            cleanmymap_cookie_consent
          </code>{" "}
          et synchronisée avec le cookie analytique{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5">
            cleanmymap_analytics_consent
          </code>{" "}
          pour appliquer le choix côté navigateur et côté serveur.
        </p>
        <p className="cmm-text-body">
          Pour les traitements facultatifs soumis au consentement, une tranche
          d&apos;âge minimale peut être déclarée : moins de 15 ans, 15 ans ou
          plus, ou statut inconnu. Cette déclaration est conservée dans le
          cookie <code className="rounded bg-slate-100 px-1 py-0.5">cleanmymap_age_band</code>.
          Aucune date de naissance exacte ni pièce d&apos;identité n&apos;est
          demandée. Les moins de 15 ans et les statuts inconnus ne déclenchent
          pas ces traitements facultatifs ; l&apos;accès public au site reste
          disponible.
        </p>
        <p className="cmm-text-body">
          Le parrainage et les liens d&apos;invitation n&apos;utilisent pas de
          cookie dédié : ils sont suivis en base de données via le profil
          utilisateur.
        </p>
      </section>

      <p className="cmm-text-body">
        Les cookies techniques, les préférences et brouillons enregistrés dans le
        navigateur et les stockages de mesure d&apos;audience ont des finalités
        distinctes. Les brouillons locaux sont créés dans les parcours auxquels
        vous choisissez de participer ; ils ne sont pas des événements
        analytiques. Les stockages de navigation et de parcours analytiques
        décrits ci-dessous ne sont utilisés qu&apos;avec le consentement.
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        <CookieTypeCard
          label="Essentiels"
          title="Cookies et stockages techniques"
          items={[
            "Authentification Clerk : cookies de session requis pour l'accès au compte et la sécurité.",
            "Préférences de langue (`cleanmymap.locale`) et de mode d'affichage (`cleanmymap.display_mode`) synchronisées via cookies SameSite=Lax.",
            "Choix de consentement conservé dans `cleanmymap_cookie_consent` et synchronisé dans `cleanmymap_analytics_consent` ; tranche d'âge déclarée dans `cleanmymap_age_band` pour appliquer la règle d'éligibilité.",
            "Cookie Cloudflare `_cfuvid` lorsque l'infrastructure du fournisseur le nécessite.",
          ]}
        />
        <CookieTypeCard
          label="Fonctionnels locaux"
          title="Préférences, brouillons et historiques locaux"
          items={[
            "Préférences locales : thème (`cleanmymap.theme`), durée du tableau de bord (`cmm_dashboard_days`), checklist (`cleanmymap.guide.checklist`) et lieu météo choisi (`cmm.weather.selected-location`).",
            "Valeur de mode d'affichage en attente de synchronisation (`cleanmymap.display_mode_pending_sync`).",
            "État d'avancement des parcours de déclaration : `cleanmymap.action-workflow.v1` et `cleanmymap.action-creation-sections.v1` / `.v2`.",
            "Brouillons de déclaration dans `cmm_action_draft` et ses clés par action ; ils peuvent contenir les noms saisis, le lieu, l'itinéraire et les autres champs du formulaire.",
            "Brouillon temporaire de signalement dans `cmm:signalement:pending-draft:v1`, pouvant contenir le lieu et les noms saisis, ainsi que le brouillon de déclaration Mon empreinte IA `cmm-personal-ai-sign-in-draft-v1` pendant son parcours de connexion.",
            "Historique local des exports : `cleanmymap.action_declaration_export_history.v1` peut contenir le nom de l'acteur et les données de formulaire ; `cleanmymap.rubrique_export_history.v2` conserve les libellés, noms de fichiers et dates d'export.",
            "Progression locale du quiz SRS dans `cleanmymap_quiz_srs` et handoff temporaire d'itinéraire dans `cleanmymap.route-action-handoff.v1`.",
            "Les données de `localStorage` restent dans le navigateur jusqu'à leur suppression ou leur remplacement ; les entrées `sessionStorage` sont limitées à la session de navigation.",
          ]}
        />
        <CookieTypeCard
          label="Analytiques"
          title="Mesure d'audience et performance"
          items={[
            "La file et l'identifiant de session en `sessionStorage` (`cleanmymap.funnel.session_id`, `cleanmymap.funnel.pageview_queue`) ne sont utilisés que si le consentement analytique est actif ; la file est vidée lors du retrait du consentement.",
            "Le dédoublonnage des pages (`cleanmymap.funnel.pageviews`, `cleanmymap.funnel.pageviews.last_any`) est lui aussi limité aux pages vues déclenchées après consentement.",
            "PostHog, uniquement si le consentement analytique est donné et avec `respect_dnt` activé ; seuls les événements explicites de navigation et de parcours métier autorisés sont conservés, sans autocapture ni session replay.",
            "Vercel Analytics et Vercel Speed Insights, chargés uniquement après consentement.",
            "Les mesures servent à comprendre les usages, les performances et les erreurs de navigation.",
            "Aucun cookie analytique n'est déposé avant le consentement explicite.",
          ]}
        />
      </div>

      <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5">
        <h2 className="text-xl font-bold text-slate-950">
          2. Données collectées par les analytics
        </h2>
        <ul className="cmm-text-body space-y-2">
          <li>
            Pages consultées, durée de visite et événements de navigation.
          </li>
          <li>
            Informations techniques agrégées : navigateur, appareil, taille
            d&apos;écran et performance.
          </li>
          <li>
            Chemins et URL de route normalisés, horodatage et identifiant
            anonyme de session selon le fournisseur ; les segments dynamiques,
            paramètres et fragments privés ne sont pas conservés.
          </li>
          <li>
            Les événements sont destinés à l&apos;amélioration produit et à la
            correction des problèmes.
          </li>
        </ul>
      </section>

      <section className="space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5">
        <h2 className="text-xl font-bold text-slate-950">
          3. Comment modifier ou retirer votre choix
        </h2>
        <ul className="cmm-text-body space-y-2">
          <li>
            Cliquer sur <strong>Gérer mes cookies</strong>, disponible en
            permanence dans le pied de page, pour rouvrir les choix.
          </li>
          <li>
            Un choix expiré après 6 mois est automatiquement nettoyé et la
            bannière est reproposée.
          </li>
        </ul>
      </section>

      <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5">
        <h2 className="text-xl font-bold text-slate-950">
          4. Durées de conservation
        </h2>
        <div className="cmm-data-table-wrap">
          <table className="cmm-data-table">
            <caption className="sr-only">
              Durées de conservation des cookies, consentements, sessions et
              préférences de site
            </caption>
            <thead className="bg-slate-100 text-slate-900">
              <tr>
                <th scope="col" className="font-semibold">
                  Élément
                </th>
                <th scope="col" className="font-semibold">
                  Durée
                </th>
              </tr>
            </thead>
            <tbody className="text-slate-600">
              <tr>
                <td>Consentement</td>
                <td>6 mois</td>
              </tr>
              <tr>
                <td>Cookies analytiques</td>
                <td>6 mois lorsque le consentement est donné</td>
              </tr>
              <tr>
                <td>Sessions d&apos;authentification</td>
                <td>Durée de session ou limite du fournisseur</td>
              </tr>
              <tr>
                <td>Préférences de site</td>
                <td>Jusqu&apos;à suppression locale par l&apos;utilisateur</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

    </>
  );
}

function CookieAssociatedPages() {
  return (
    <section className="space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5">
      <h2 className="text-xl font-bold text-slate-950">5. Pages associées</h2>
      <p className="cmm-text-body">
        Pour les données personnelles et les droits RGPD, consultez la{" "}
        <Link
          href="/politique-confidentialite"
          className="font-medium text-emerald-700 hover:underline"
        >
          Politique de confidentialité
        </Link>
        . Pour le cadre général d&apos;utilisation, consultez les{" "}
        <Link
          href="/conditions-generales-utilisation"
          className="font-medium text-emerald-700 hover:underline"
        >
          CGU
        </Link>
        .
      </p>
    </section>
  );
}

export default function PolitiqueCookiesPage() {
  return (
    <div>
      <CmmPageLayout>
        <div className="rounded-[2rem] border border-slate-200 bg-white/95 p-6 shadow-xl sm:p-10">
          <CmmSectionGroup>
            <PageHeader
              tone="slate"
              title="Politique cookies"
              subtitle="CleanMyMap utilise des cookies et du stockage local pour faire fonctionner l'application, mémoriser vos préférences et, si vous y consentez, mesurer l'usage du site."
              action={
                <p className="text-sm font-medium text-slate-500">
                  Dernière mise à jour : 31 décembre 2026
                </p>
              }
            />

            <CookiePolicySections />
            <CookieAssociatedPages />
          </CmmSectionGroup>
        </div>
      </CmmPageLayout>
    </div>
  );
}
