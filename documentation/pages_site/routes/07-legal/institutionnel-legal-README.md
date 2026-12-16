# Institutionnel & Légal

Contacts et pages institutionnelles / juridiques, sobres et cohérentes entre elles.

## Routes canoniques

| Route | Fiche | Type de page | Statut | Scope | Capture disponible | Priorité | Fichier source principal |
|---|---|---|---|---|:---:|---|---|
| `/conditions-generales-utilisation` | [CGU](./conditions-generales-utilisation/conditions-generales-utilisation-README.md) | légale | légal | LEGAL-04 clos — CGU alignées sur le produit réel et DSA-01/02 | non | moyenne | apps/web/src/app/conditions-generales-utilisation/page.tsx |
| `/contact` | [Contact](./contact/contact-README.md) | légale | légal | adresse officielle et formulaire public RGPD/support | non | moyenne | apps/web/src/app/contact/page.tsx |
| `/mentions-legales` | [Mentions légales](./mentions-legales/mentions-legales-README.md) | légale | légal | LEGAL-02 clos — personne physique non professionnelle avec anonymat LCEN | non | moyenne | apps/web/src/app/mentions-legales/page.tsx |
| `/politique-confidentialite` | [Politique de confidentialité](./politique-confidentialite/politique-confidentialite-README.md) | légale | légal | LEGAL-03 clos | non | moyenne | apps/web/src/app/politique-confidentialite/page.tsx |
| `/politique-cookies` | [Politique cookies](./politique-cookies/politique-cookies-README.md) | légale | légal | LEGAL-01 clos | non | moyenne | apps/web/src/app/politique-cookies/page.tsx |
| `/signaler-contenu-illicite` | [Notification de contenu illicite](./signaler-contenu-illicite/signaler-contenu-illicite-README.md) | légale | légal | DSA-01/02 — notification électronique et décision tracée | non | moyenne | apps/web/src/app/signaler-contenu-illicite/page.tsx |

## Notes

- Les fiches de cette famille suivent le format d'audit standard du dossier `pages_site`.
- Les pages juridiques renvoient vers un dispositif commun de consentement : deux choix explicites (**Tout accepter** / **Tout refuser**) au premier niveau conservés 6 mois, lien permanent **Gérer mes cookies** dans le footer, nettoyage à l'expiration et arrêt des traceurs (y compris une instance PostHog déjà initialisée) lors du retrait.
- Les snapshots sont colocalisés dans le dossier de chaque page canonique,
  sous `screenshots/desktop/` ou `screenshots/mobile/`.
