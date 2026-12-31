import type { Metadata } from "next";
import Link from "next/link";
import { RgpdRequestForm } from "@/components/sections/rubriques/rgpd-request-form";
import { PageHeader } from "@/components/ui/page-header";
import { CmmPageLayout, CmmSectionGroup } from "@/components/ui/cmm-section";
import { resolvePublicContactEmail } from "@/lib/email-config";
import { buildPageMetadata } from "@/lib/metadata";
import { DataList, Pill } from "./page.primitives";
import { PrivacyContactAndSecurity, PrivacyPurposesSection } from "./page.sections";

export const metadata: Metadata = buildPageMetadata(
  "/politique-confidentialite",
  {
    title: "Politique de confidentialité",
    description:
      "Politique de confidentialité CleanMyMap : données traitées, finalités, bases légales, droits RGPD, sous-traitants, rétention et sécurité.",
    keywords: [
      "politique de confidentialité",
      "RGPD",
      "CleanMyMap",
      "données personnelles",
      "droits RGPD",
      "cookies",
    ],
  },
);

function PrivacyIdentityAndData({ contactEmail }: { contactEmail: string }) {
  return (
    <>
      <section className="grid gap-4 rounded-3xl border border-slate-200 bg-slate-50 p-5 lg:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-950">
            Responsable du traitement
          </h2>
          <p className="cmm-text-body">
            Le responsable du traitement est <strong>Maxence Deroome</strong>,
            personne physique éditant CleanMyMap à titre non professionnel dans
            le cadre d&apos;un projet étudiant. Aucune société, entreprise,
            association ou autre personne morale n&apos;exploite actuellement le
            service. Le point de contact actuellement configuré pour les
            questions RGPD est :{" "}
            <a
              href={`mailto:${contactEmail}`}
              className="font-medium text-emerald-700 hover:underline"
            >
              {contactEmail}
            </a>
            . Aucun délégué à la protection des données (DPO) n&apos;est désigné
            à ce jour ; ce contact est le référent RGPD et n&apos;est pas un DPO.
            Pour les personnes résidant au Québec, ce même contact assure aussi
            le rôle de responsable de la protection des renseignements
            personnels (RPRP) au sens de la Loi 25.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-950">
            Principe appliqué
          </h2>
          <p className="cmm-text-body">
            Les traitements sont limités aux besoins du service. Les analytics
            et la mesure d&apos;audience soumis au consentement ne sont activés
            qu&apos;après un choix positif, conservé six mois.
          </p>
        </div>
      </section>
      <p className="cmm-text-body">
        Le service est actuellement ciblé en France. Il peut être consulté
        depuis d&apos;autres territoires, sans ciblage commercial actif au
        Royaume-Uni, aux États-Unis ou au Maroc. Les règles de consentement
        numérique des mineurs peuvent varier selon le pays : le seuil de 15 ans
        appliqué ici correspond au cadre français pour les traitements
        concernés ; d&apos;autres seuils existent, par exemple 16 ans au
        Luxembourg. La version française de cette politique fait foi en cas de
        divergence avec un libellé d&apos;interface traduit, sous réserve des
        droits impératifs applicables localement.
      </p>
      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Données traitées</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            1. Compte, authentification et profil
          </h2>
        </div>
        <DataList
          items={[
            "Identifiant Clerk (`userId`) et données d'identité fournies par le fournisseur d'authentification.",
            "Prénom, nom, pseudo / username, nom d'affichage, adresse email et numéro de téléphone lorsqu'il est fourni.",
            "Image de profil / avatar et URL ou métadonnées associées.",
            "Rôle applicatif, visibilité du profil, badges, progression et arrondissement éventuellement renseigné.",
            "Préférence d'opt-in du classement public, désactivée par défaut et modifiable depuis `/reglages`.",
            "Parrainage : code d'invitation, identifiant du parrain et rattachement du compte invité.",
            "Mon empreinte IA (facultatif après connexion) : fournisseur, modèle/opérateur déclarés, région physique déclarée, période UTC, granularité, nombres de requêtes, catégories de tokens, multimodalité, frontière/preuve énergétique et snapshot scientifique versionné. Les prompts, conversations, factures et identifiants bruts de compte fournisseur ne sont pas demandés ni enregistrés.",
            "Cookies de session Clerk et données techniques nécessaires à l'authentification et à la sécurité.",
          ]}
        />
        <p className="cmm-text-body">
          L&apos;adresse email et les éléments nécessaires à
          l&apos;authentification sont obligatoires pour un compte. Le téléphone
          et les informations de profil complémentaires sont facultatifs
          lorsqu&apos;ils ne sont pas nécessaires à une fonctionnalité choisie.
        </p>
      </section>
      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Contributions</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            2. Signalements, actions et lieux
          </h2>
        </div>
        <DataList
          items={[
            "Actions et signalements : type, dates, libellé du lieu, coordonnées GPS saisies, état de modération et notes.",
            "Mesures déclarées : poids collecté, mégots, bénévoles, durée, répartition des déchets et estimation visuelle.",
            "Tracés : points de départ et d'arrivée, polylignes/polygones, source et niveau de confiance de la géométrie.",
            "Application mobile : lorsque vous démarrez une mission et acceptez les permissions, des points GPS peuvent être collectés au premier plan et en arrière-plan écran éteint. Ils servent au tracé de la mission et aux métriques finalisées par le serveur ; ils sont transmis avec votre session Clerk et peuvent rester temporairement dans le stockage local de l'application hors ligne avant reprise.",
            "Identité affichée ou associée à une contribution : nom d'acteur, nom d'organisation fourni, identifiant utilisateur et métadonnées de profil utiles au service.",
            "Tranche d'âge déclarée pour les traitements facultatifs : statut moins de 15 ans, 15 ans ou plus, ou inconnu, conservé dans les métadonnées privées Clerk et, pour appliquer le consentement analytique côté navigateur, dans le cookie dédié. Aucune date de naissance exacte ni pièce d'identité n'est collectée.",
            "Médias de signalement : nom original, type MIME, taille, dimensions, état d'import et chemin de stockage ; la table métier ne contient pas le binaire de l'image.",
          ]}
        />
      </section>
      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Communauté et support</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            3. Événements, messages et demandes
          </h2>
        </div>
        <DataList
          items={[
            "Événements communautaires et RSVP : titre, date, lieu, description, organisateur, participant et statut de réponse.",
            "Messagerie privée ou territoriale : expéditeur, destinataire, contenu, zone ou arrondissement, pièce jointe facultative et type de pièce jointe.",
            "Demandes de bug, feedback, promotion et onboarding partenaire : coordonnées fournies, contenu de la demande, page concernée, rôle ou organisation et état de traitement.",
            "Demandes RGPD depuis `/contact` ou depuis le parcours authentifié Web/Mobile : email, type, message, compte lié lorsqu'il est disponible, date et page d'origine. " +
              "Une demande confirmée crée un état durable côté serveur ; `contact_requests` sert à notifier l'équipe. " +
              "L'état de notification et l'identifiant de suivi ne prouvent pas que l'effacement a été traité. Toute suppression reste soumise à un examen et à une vérification distincts.",
            "Notifications de contenu potentiellement illicite : URL exacte, motif circonstancié, type ou identifiant technique facultatif, identité et email lorsqu'ils sont fournis, exception d'identité lorsqu'elle est invoquée, date, état de traitement et identifiant de suivi.",
            "Décisions administratives relatives à ces notifications : acteur admin canonique, date, action, origine, motif, moyens automatisés, fondement légal ou CGU lorsque pertinent, URL/identifiant du contenu et états avant/après bornés. L'audit n'inclut pas l'identité du déclarant ni le contenu tiers.",
            "Notifications, progression, événements de service et journaux d'opérations d'administration nécessaires au fonctionnement et à la sécurité.",
            "Classement public sur opt-in : seul un label public autorisé, le niveau, l'XP validée et les compteurs de badges peuvent être projetés. Les identifiants Clerk, emails, metadata, rôles, XP pending, contributions détaillées, impact personnel, historique et données de modération restent exclus.",
            "Les traitements facultatifs reposant sur le consentement (notamment analytics, newsletter et classement public) restent désactivés pour une personne déclarée âgée de moins de 15 ans sans consentement parental conjoint vérifiable ; un statut inconnu est traité avec la même prudence. Les données historiques ne sont pas supprimées par ce contrôle.",
            "Financement : les données conservées concernent des opérations Stripe historiques (identifiants de session Checkout et PaymentIntent, catégorie, montants total et remboursé, devise, statut, dates, identifiants et métadonnées techniques d'événements webhook et agrégats publics par catégorie). Aucune nouvelle session Checkout n'est créée. OnParticipe est une plateforme externe distincte, mais sa cagnotte est désactivée et aucun lien de collecte n'est actuellement proposé par le site. Le webhook Stripe signé reste disponible pour des événements ou remboursements historiques tardifs. CleanMyMap ne stocke pas de données de carte.",
          ]}
        />
        <p className="cmm-text-body">
          Certaines données peuvent être reçues indirectement lorsqu&apos;un
          autre utilisateur vous associe à un événement, une participation, une
          action, un message ou un parrainage. Elles sont alors utilisées pour
          la fonctionnalité concernée et soumises aux mêmes droits.
        </p>
      </section>
      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Cookies et mesure</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            4. Préférences, analytics et observabilité
          </h2>
        </div>
        <DataList
          items={[
            "Préférences d'interface : langue, thème et mode d'affichage, stockés localement puis synchronisés dans des cookies SameSite=Lax lorsqu'ils sont actifs.",
            "Le choix cookies est mémorisé dans `localStorage` sous `cleanmymap_cookie_consent` et dans `cleanmymap_analytics_consent` pendant six mois. Une décision expirée est nettoyée et le choix est reproposé.",
            "PostHog, Vercel Analytics et Vercel Speed Insights ne sont activés qu'après consentement analytics. Le retrait arrête la capture PostHog et empêche le rendu des intégrations Vercel ; un nouveau consentement peut les réactiver. PostHog reste limité aux événements explicites autorisés, sans autocapture ni session replay.",
            "Le suivi de tunnel `funnel_events` reste bloqué sans consentement ; lorsqu'il est autorisé, il est limité à un identifiant de session technique généré ou validé, une étape, un mode et des catégories de parcours. Les valeurs de formulaires, frappes clavier, emails, identités nominatives, coordonnées précises et données privées sont exclues des payloads analytiques. Les chemins, URL, liens, référents et métadonnées de tunnel sont normalisés vers des catégories de routes connues ; les segments dynamiques, paramètres, fragments privés et paramètres de campagne UTM libres ne sont pas conservés.",
            "La consultation publique n'est pas conditionnée à une déclaration d'âge. Pour les traitements facultatifs concernés, le statut moins de 15 ans ou inconnu bloque l'activation côté navigateur et côté serveur tant qu'aucun consentement parental conjoint vérifiable n'est disponible ; les données historiques ne sont pas supprimées.",
            "Sentry, lorsqu'il est activé par une DSN, est un outil d'observabilité et de sécurité, pas un outil d'analytics soumis au consentement cookies. Les erreurs peuvent contenir des traces, messages et métadonnées techniques utiles au diagnostic. Aucun masquage ou anonymisation spécifique supplémentaire n'est déclaré ici comme configuré.",
          ]}
        />
      </section>
    </>
  );
}

function PrivacyProcessingSections() {
  return (
    <>
      <PrivacyPurposesSection />
      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Destinataires</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            6. Sous-traitants et destinataires
          </h2>
        </div>
        <DataList
          items={[
            "Clerk : identité, authentification et métadonnées de compte.",
            "Supabase : base de données, stockage et synchronisation métier.",
            "Vercel : hébergement et exécution du site ; Analytics et Speed Insights seulement avec consentement.",
            "Resend : envoi des emails transactionnels, de support et de notification.",
            "PostHog : mesure d'audience et analytics seulement avec consentement, sur des événements explicites autorisés et sans autocapture ni session replay.",
            "Sentry : observabilité et sécurité uniquement si la DSN est configurée.",
            "Upstash : Redis utilisé pour appliquer des limites de débit ; les identifiants de limitation et compteurs techniques sont temporaires.",
            "Stripe : traitement technique limité aux opérations historiques persistées et aux événements ou remboursements tardifs vérifiés. L'endpoint `/api/funding/checkout` reste présent mais renvoie 410 et ne crée aucune nouvelle session.",
            "OnParticipe : plateforme externe de cagnotte, affichée comme désactivée ; aucun lien actif ni nouvelle contribution OnParticipe n'est proposé depuis le site. Un paiement réalisé directement sur cette plateforme ne serait pas traité par CleanMyMap.",
            "Cartes : OpenStreetMap (dont `tile.openstreetmap.fr`) et CARTO servent des tuiles chargées directement dans le navigateur. Les fournisseurs de tuiles reçoivent l'adresse IP et les tuiles consultées, qui révèlent la zone affichée.",
            "Recherche et météo : Nominatim et Open-Meteo peuvent être interrogés depuis le navigateur ; leurs requêtes exposent l'adresse IP et, selon l'usage, le texte recherché ou les coordonnées transmises.",
            "Photon, `routing.openstreetmap.de` et `geo.api.gouv.fr` sont appelés côté serveur : leurs requêtes peuvent contenir une recherche de lieu, une zone ou des coordonnées, mais partent de l'infrastructure CleanMyMap.",
            "Cloudflare intervient dans le contrôle anti-abus chargé par Clerk ; la requête expose des données réseau et techniques du navigateur, sans requête cartographique CleanMyMap.",
            "Autorités compétentes ou autres destinataires : uniquement lorsque la loi ou le traitement concerné le justifie.",
          ]}
        />
      </section>

      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Transferts</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            7. Transferts hors EEE, du Québec et de Suisse
          </h2>
        </div>
        <p className="cmm-text-body">
          La configuration du projet privilégie l&apos;hôte UE par défaut de
          PostHog, mais elle permet aussi un hôte configurable et ne suffit pas
          à établir la localisation effective de chaque fournisseur ni la
          garantie applicable à chaque flux. Aucune localisation précise,
          décision d&apos;adéquation ou garantie contractuelle n&apos;est donc
          affirmée ici sans vérification du fournisseur et de la configuration
          en production. Lorsque le traitement l&apos;exige, les transferts sont
          encadrés par le mécanisme légal applicable et les informations du
          fournisseur en vigueur.
          Selon les prestataires et leur configuration, des données peuvent
          aussi être traitées ou transférées hors de l&apos;EEE, du Québec ou de
          la Suisse ; leur localisation effective n&apos;est pas exhaustivement
          vérifiable depuis le dépôt. Une évaluation formelle des facteurs
          relatifs à la vie privée (EFVP) pour les transferts hors Québec reste
          à réaliser avant tout ciblage actif du Québec. Au vu du périmètre et
          des traitements actuellement établis, aucun représentant en Suisse
          n&apos;est requis à ce jour au titre de l&apos;article 14 nLPD ; cette
          appréciation devra être réexaminée si la situation change.
        </p>
      </section>

      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Rétention</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            8. Durées et critères de conservation
          </h2>
        </div>
        <DataList
          items={[
            "Consentement cookies : six mois ; une décision expirée est retirée du stockage local et le choix est reproposé.",
            "contact_requests : le seuil de 120 jours après clôture ou envoi est la règle de rétention visée, mais aucun horodatage d'envoi ni RPC de purge sûre n'est actuellement déployé. Le job quotidien inventorie en dry-run et renvoie deferred ; aucune purge automatisée n'est démontrée. Un script manuel générique existe avec un seuil par défaut de 120 jours, mais ne prouve pas une exécution planifiée et ne distingue pas toutes les demandes encore actives.",
            "Buffer GPS mobile hors ligne : les points restent temporairement dans le stockage local de l'application, dans l'espace de l'identité Clerk propriétaire, jusqu'à reprise ou échec signalé ; aucune durée fixe supplémentaire n'est affirmée par le client. Un changement de compte ou une session expirée ne lit pas ce namespace.",
            "Stores locaux couverts par le nettoyage : les enregistrements dépassant le seuil fourni au script sont retirés ; le store local est aussi borné en nombre pour certains flux. Les archives de nettoyage ne contiennent plus les lignes personnelles ni les chemins de fichiers, seulement des comptages et métadonnées de run.",
            "Tables et fichiers opérationnels couverts par le script : `app_messages`, `community_events`, `training_examples`, `community_bug_reports`, `promotion_requests`, `partner_onboarding_requests`, `contact_requests`, ainsi que certains objets des buckets configurés. Le seuil par défaut est modifiable par l'opérateur.",
            "legal_content_reports : aucun nettoyage automatique spécifique n'est identifié dans ce dépôt ; les signalements sont conservés selon le suivi nécessaire de la notification, les obligations applicables et l'examen d'une demande de droits. Ils ne sont pas supprimés par le nettoyage générique actuel.",
            "legal_content_report_decisions : l'historique des décisions et de l'audit est conservé avec le signalement pour la traçabilité. Les états d'envoi sont enrichis de manière bornée pour distinguer un envoi réussi d'un échec ; aucune durée fixe supplémentaire n'est configurée. Une demande d'effacement ou de limitation est examinée au regard des obligations de preuve, des droits des tiers et de la nécessité du suivi.",
            "Propositions bénévoles SPOGOMI : retention_until fixe une échéance de 24 mois après création ou dernière décision ; le job quotidien de contrôle reste en dry-run et renvoie deferred tant que la RPC de purge revue n'est pas déployée. Aucune suppression automatique n'est actuellement démontrée.",
            "Newsletter : le retrait confirmé passe le statut à unsubscribed mais conserve l'adresse. Le schéma ne porte pas de date de désinscription et aucune RPC de purge n'est déployée ; le job quotidien reste deferred et aucune durée de purge après désinscription n'est actuellement appliquée.",
            "Comptes inactifs : aucune purge automatique après trois ans n'est démontrée. Une demande d'effacement suit un workflow de demande et de revue ; l'orchestrateur destructif reste verrouillé et la suppression du profil/compte n'est pas exécutée automatiquement. Un suivi manuel reste nécessaire.",
            "Journaux techniques et empreintes IP : le dépôt ne démontre ni job de purge à un an ni configuration effective des fournisseurs garantissant cette durée. Les durées appliquées par les prestataires restent à vérifier dans leurs paramètres et contrats.",
            "Profils, actions, lieux, médias de signalement, rapports, notifications, progression et audit : aucun mécanisme générique de suppression périodique n'est identifié dans ce dépôt ; conservation selon le fonctionnement du service et examen au cas par cas lors d'une demande de droits.",
            "Faits de paiement et événements Stripe historiques : conservés selon les besoins de traçabilité et de traitement de remboursements tardifs. Aucun mécanisme de purge ni délai fixe propre à ces tables n'est démontré par le dépôt ; les agrégats publics sont des projections de montants sans données de carte ni PII. La cagnotte externe OnParticipe est actuellement désactivée et aucune nouvelle collecte n'est proposée depuis le site.",
            "Newsletter : une demande de retrait en ligne envoie, si l'adresse est inscrite, un email de confirmation. Le lien signé expire après 30 minutes ; il ouvre une confirmation sans modifier l'abonnement tant que la personne n'a pas ressaisi son adresse et confirmé. La réponse initiale est identique pour une adresse inscrite ou inconnue. Après confirmation, le statut passe à unsubscribed ; l'adresse n'est pas effacée par cette opération.",
            "Déclarations Mon empreinte IA : conservées dans l'espace privé du compte jusqu'à suppression par l'utilisateur ou traitement d'une demande de droits ; aucun délai automatique d'expiration ou de purge n'est configuré. Chaque déclaration peut être supprimée depuis sa page de gestion.",
            "PostHog, Vercel et Sentry : la durée de conservation des données chez ces fournisseurs n'est pas configurée par ce dépôt ; elle dépend de leurs paramètres et conditions applicables et n'est pas présentée comme une durée CleanMyMap.",
          ]}
        />
      </section>

    </>
  );
}

function PrivacyRightsSections() {
  return (
    <>
      <section className="space-y-5">
        <div className="space-y-2">
          <Pill>Droits</Pill>
          <h2 className="text-2xl font-bold text-slate-950">
            9. Vos droits RGPD
          </h2>
        </div>
        <DataList
          items={[
            "Droit d'accès, de rectification, d'effacement et de limitation du traitement.",
            "Droit d'opposition lorsque le traitement est fondé sur l'intérêt légitime, et droit à la portabilité lorsque les conditions sont réunies.",
            "Droit de retirer votre consentement à tout moment pour les traitements fondés sur celui-ci ; ce retrait ne remet pas en cause les traitements antérieurs.",
            "Droit d'introduire une réclamation auprès de la CNIL.",
          ]}
        />
        <p className="cmm-text-body">
          Aucune fonctionnalité identifiée ne prend actuellement une décision
          exclusivement automatisée produisant des effets juridiques ou un effet
          significatif similaire à votre égard.
        </p>
      </section>

      <section className="space-y-5 rounded-3xl border border-slate-200 bg-slate-50 p-5">
        <h2 className="text-2xl font-bold text-slate-950">
          10. Exercer vos droits
        </h2>
        <p className="cmm-text-body">
          Utilisez le formulaire de la page{" "}
          <Link
            href="/contact"
            className="font-medium text-emerald-700 hover:underline"
          >
            Contact
          </Link>{" "}
          ou le formulaire ci-dessous pour une demande d&apos;accès, de
          rectification, d&apos;effacement ou de portabilité. Une vérification
          raisonnable de votre identité peut être demandée lorsque cela est
          nécessaire pour protéger les données d&apos;autrui.
        </p>
        <p className="cmm-text-body">
          Depuis les réglages Web ou le compte Mobile, une personne connectée
          peut confirmer une demande de suppression après une vérification
          récente de son identité. L&apos;enregistrement de la demande ne
          supprime pas le compte ni ses données ; l&apos;équipe doit encore
          examiner et vérifier son traitement. La page Contact reste disponible
          si vous ne pouvez pas accéder à votre compte.
        </p>
        <RgpdRequestForm />
        <p className="text-xs text-slate-500">
          Réponse dans un délai d&apos;un mois à compter de la réception. Ce
          délai peut être prolongé de deux mois lorsque la complexité ou le
          nombre de demandes le justifie ; vous en serez informé dans le premier
          mois.
        </p>
      </section>
    </>
  );
}

export default function PolitiqueConfidentialitePage() {
  const contactEmail = resolvePublicContactEmail() ?? "contact@cleanmymap.fr";

  return (
    <div>
      <CmmPageLayout>
        <div className="rounded-[2rem] border border-slate-200 bg-white/95 p-6 shadow-xl sm:p-10">
          <CmmSectionGroup>
            <PageHeader
              tone="slate"
              title="Politique de confidentialité"
              subtitle="Cette page décrit les données réellement traitées par CleanMyMap, les finalités, les destinataires, les critères de conservation et les droits des personnes."
              action={
                <p className="text-sm font-medium text-slate-500">
                  Dernière mise à jour : 31 décembre 2026
                </p>
              }
            />

            <PrivacyIdentityAndData contactEmail={contactEmail} />
            <PrivacyProcessingSections />
            <PrivacyRightsSections />

            <PrivacyContactAndSecurity contactEmail={contactEmail} />
          </CmmSectionGroup>
        </div>
      </CmmPageLayout>
    </div>
  );
}
