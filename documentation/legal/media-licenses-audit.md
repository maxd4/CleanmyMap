# Audit des médias publics et externes (AUDIT)

État du dépôt observé le 31/12/2026, HEAD local `2998fe46dd721d18395ef10b3765719e4c86018e`.
Cet inventaire décrit la présence, l’usage et les crédits consignés dans les
sources locales. Il ne constitue pas une vérification des licences auprès des
sites externes et ne transfère aucun droit. Aucune image n’est supprimée ou
remplacée par cet audit.

## Méthode et portée

- Sources examinées : `apps/web/src/app/learn/ressources/learn-ressources-client.data.ts`, le manifeste et le README de `apps/web/public/images/action-fallbacks/`, `apps/web/public/brand/`, les SVG servis sous `apps/web/public/`, `documentation/design-system/BRAND.md`, et les références locales trouvées dans le dépôt.
- Le fichier ressources contient 7 URLs `image.src` externes. L’inventaire inclut les 7, y compris Washed Ashore, dont l’hôte n’était pas dans la liste initiale.
- Aucun `image.src` ne pointe actuellement vers `www.veronikarichterova.com`, `ocean.si.edu`, `upload.wikimedia.org` ou `images.unsplash.com`. La présence d’un domaine dans la CSP ou ailleurs ne prouve pas qu’une image l’utilise.
- `VERIFIED` signifie que la source et les conditions applicables ont été établies ; `ATTRIBUTION_REQUIRED` signifie qu’une obligation d’attribution est établie ; `UNKNOWN_TO_VERIFY` signifie que les preuves locales ne permettent pas de conclure. Les légendes de crédit et liens de source ne suffisent pas à établir une licence.

## Images distantes de la page Ressources

| chemin/URL | usage | source/auteur connu | statut licence | action recommandée |
| --- | --- | --- | --- | --- |
| `https://www.artchive.com/wp-content/uploads/2024/08/marat-sebastiao-pictures-of-garbage-vik-muniz-2008.jpg` | Illustration de « Pictures of Garbage » ; alt et légende « Photo de l’œuvre sur Artchive » / “Artwork photo on Artchive.” | Artchive héberge l’image ; l’œuvre est attribuée à Vik Muniz. La page liée est `https://www.artchive.com/artwork/marat-sebastiao-pictures-of-garbage-vik-muniz-2008/`. | UNKNOWN_TO_VERIFY | Vérifier les droits de la photographie et de reproduction ; sinon remplacer par une image libre vérifiée ou obtenir l’autorisation. |
| `https://images.squarespace-cdn.com/content/v1/5a0f269fe9bfdf155893fe51/1517526724548-BZVG9KRCBLH8445VYLH4/greatindoorsfront.jpg` | Vue de l’installation « The Great Indoors » ; la légende indique une publication sur le site d’Aurora Robson. | Aurora Robson est l’artiste indiquée ; page source liée : `https://www.aurorarobson.com/the-great-indoors`. | UNKNOWN_TO_VERIFY | Vérifier l’autorisation de reproduction et le crédit exigé ; sinon remplacer par une image libre vérifiée ou obtenir l’autorisation. |
| `https://commons.wikimedia.org/wiki/Special:FilePath/El_Anatsui_-_Man%27s_Cloth_%28close_up%29.jpg` | Détail de « Man’s Cloth » ; légende « Détail publié sur Wikimedia Commons. » | Œuvre attribuée à El Anatsui ; source liée dans les données : `https://www.britishmuseum.org/collection/object/E_Af2002-10-2`. La page exacte du fichier Commons et sa licence ne sont pas consignées. | UNKNOWN_TO_VERIFY | Résoudre la redirection vers la page exacte du fichier, vérifier titulaire, licence et attribution ; sinon remplacer par une image libre vérifiée ou obtenir l’autorisation. |
| `https://images.squarespace-cdn.com/content/v1/5de0a7f224b1dd71d8856f9f/1598597871812-TR35HADZ5ZTVH7ODSA5Y/Amanecer%2B%28Dawn%29%2B2011.jpg` | Image « Amanecer (Dawn) » de la série « Washed Up » ; légende indiquant le site d’Alejandro Durán. | Alejandro Durán est l’artiste indiquée ; page source liée : `https://alejandroduran.com/photoseries`. | UNKNOWN_TO_VERIFY | Vérifier l’autorisation de reproduction et le crédit exigé ; sinon remplacer par une image libre vérifiée ou obtenir l’autorisation. |
| `https://media.wired.com/photos/59549d615578bd7594c467c6/3%3A2/w_2560%2Cc_limit/mandy_barker_lighter_wired.jpg` | Image de la série « Hong Kong Soup: 1826 » ; légende « Image publiée dans Wired. » | Série attribuée à Mandy Barker ; page source liée : `https://www.wired.com/2015/07/mandy-barker-photos-plastic-pollution/`. | UNKNOWN_TO_VERIFY | Vérifier les droits de la photographie et de reproduction ; sinon remplacer par une image libre vérifiée ou obtenir l’autorisation. |
| `https://www.washedashore.org/wp-content/uploads/2021/05/DSCN0396-1024x768.jpg` | Sculpture du Washed Ashore Project composée de plastiques marins ; légende « Photo publiée par Washed Ashore. » | Projet crédité à Angela Haseltine Pozzi et ses collaborateurs ; page source liée : `https://www.washedashore.org/galleries/`. | UNKNOWN_TO_VERIFY | Vérifier le titulaire de la photo, l’autorisation de reproduction et le crédit exigé ; sinon remplacer par une image libre vérifiée ou obtenir l’autorisation. |
| `https://i0.wp.com/sculpturemagazine.art/wp-content/uploads/2022/01/2-MT-Object-of-Influence-5A.jpg?fit=2500%2C2000&ssl=1` | « Object of Influence (5A) » ; légende « Photo publiée dans Sculpture Magazine. » | Œuvre attribuée à Moffat Takadiwa ; page source liée : `https://sculpturemagazine.art/moffat-takadiwa/`. `i0.wp.com` sert de proxy d’image WordPress. | UNKNOWN_TO_VERIFY | Vérifier les droits de la photographie et de reproduction auprès du titulaire ; sinon remplacer par une image libre vérifiée ou obtenir l’autorisation. |

## Images de fallback locales

Le README et le manifeste qualifient les 15 fichiers comme des fallbacks générés
CleanMyMap, synthétiques, et interdisent de les présenter comme preuves de
terrain. Ils ne consignent ni l’outil/modèle de génération, ni son titulaire,
ni les conditions de réutilisation. La licence reste donc à établir.

| chemin/URL | usage | source/auteur connu | statut licence | action recommandée |
| --- | --- | --- | --- | --- |
| `apps/web/public/images/action-fallbacks/cleanup-beach-01.webp` | Fallback d’action en contexte plage. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-canal-01.webp` | Fallback d’action en contexte canal. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-canal-02.webp` | Fallback d’action en contexte canal. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-countryside-01.webp` | Fallback d’action en campagne/village. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-forest-01.webp` | Fallback d’action en forêt. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-forest-lake-01.webp` | Fallback d’action forêt/lac. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-lake-01.webp` | Fallback d’action en contexte lac. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-lake-02.webp` | Fallback d’action en contexte lac, sans personne. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-park-01.webp` | Fallback d’action en parc, avec bénévoles. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-park-02.webp` | Fallback d’action en parc. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-riverside-01.webp` | Fallback d’action en bord de rivière. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-riverside-02.webp` | Fallback d’action en bord d’eau. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-urban-01.webp` | Fallback d’action urbaine. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/cleanup-village-01.webp` | Fallback d’action en village, utilisable aussi comme fallback neutre. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/action-fallbacks/sorting-park-01.webp` | Fallback de tri en parc/bord d’eau, marqué neutre dans le manifeste. | Manifeste : « CleanMyMap generated fallback asset » ; générateur et auteur individuel non documentés. | UNKNOWN_TO_VERIFY | Confirmer la provenance et les droits de génération ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |

## Visuels `brand/`

`documentation/design-system/BRAND.md` documente les usages runtime et les
sources PNG éditables des variantes de logo. Le dépôt ne fournit pas, dans les
sources examinées, de déclaration de licence explicite. Le registre
`public-network-identity-media.ts` qualifie `logo-court.png` de marque propre,
ce qui décrit l’usage déclaré sans prouver à lui seul la chaîne de droits.

| chemin/URL | usage | source/auteur connu | statut licence | action recommandée |
| --- | --- | --- | --- | --- |
| `apps/web/public/brand/github-actions-map.webp` | Visuel de présentation GitHub ; aucune source ou licence trouvée. | Auteur/source non documentés localement. | UNKNOWN_TO_VERIFY | Confirmer création et droits ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/brand/github-product-overview.webp` | Visuel de présentation produit GitHub ; aucune source ou licence trouvée. | Auteur/source non documentés localement. | UNKNOWN_TO_VERIFY | Confirmer création et droits ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/brand/github-social-preview.png` | Open Graph et aperçu social selon `BRAND.md`. | Asset runtime déclaré par le contrat de marque ; auteur et licence non documentés. | UNKNOWN_TO_VERIFY | Confirmer création et droits ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/brand/logo-court.png` | Logo compact de navigation et formats compacts. | Variante documentée dans `BRAND.md`, avec source de référence `documentation/logo-court.png`; marque propre déclarée dans `public-network-identity-media.ts`. | UNKNOWN_TO_VERIFY | Confirmer la chaîne de droits de la marque et des composants graphiques ; maintenir la protection du nom/logo. |
| `apps/web/public/brand/logo-grand-clair.png` | Logo sur surfaces claires, exports et rapports. | Variante documentée dans `BRAND.md`, source de référence `documentation/logo-grand-clair.png`; licence explicite non trouvée. | UNKNOWN_TO_VERIFY | Confirmer la chaîne de droits de la marque et des composants graphiques ; maintenir la protection du nom/logo. |
| `apps/web/public/brand/logo-grand-sombre.png` | Logo sur surfaces sombres, Auth et footer. | Variante documentée dans `BRAND.md`, source de référence `documentation/logo-grand-sombre.png`; licence explicite non trouvée. | UNKNOWN_TO_VERIFY | Confirmer la chaîne de droits de la marque et des composants graphiques ; maintenir la protection du nom/logo. |

## SVG locaux

Les six textures sont des dessins SVG autonomes repérés comme textures de
badges/cartes dans le code. Le septième asset est explicitement décrit comme
un aperçu entièrement synthétique de page de rapport, sans donnée réelle.
Les fichiers ne portent pas de crédits ni de notices de licence explicites.

| chemin/URL | usage | source/auteur connu | statut licence | action recommandée |
| --- | --- | --- | --- | --- |
| `apps/web/public/images/textures/bronze-map.svg` | Texture de badges/cartes bronze. | SVG local auto-contenu ; auteur non identifié dans le fichier. | UNKNOWN_TO_VERIFY | Confirmer l’auteur et le régime applicable au dessin ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/textures/cosmic-holo.svg` | Texture de badges/cartes de niveau cosmique. | SVG local auto-contenu ; auteur non identifié dans le fichier. | UNKNOWN_TO_VERIFY | Confirmer l’auteur et le régime applicable au dessin ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/textures/diamond-holo.svg` | Texture de badges/cartes diamant. | SVG local auto-contenu ; auteur non identifié dans le fichier. | UNKNOWN_TO_VERIFY | Confirmer l’auteur et le régime applicable au dessin ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/textures/gold-topo.svg` | Texture de badges/cartes or/topographie. | SVG local auto-contenu ; auteur non identifié dans le fichier. | UNKNOWN_TO_VERIFY | Confirmer l’auteur et le régime applicable au dessin ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/textures/parchment.svg` | Texture de badges/cartes parchemin. | SVG local auto-contenu ; auteur non identifié dans le fichier. | UNKNOWN_TO_VERIFY | Confirmer l’auteur et le régime applicable au dessin ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/images/textures/silver-map.svg` | Texture de badges/cartes argent. | SVG local auto-contenu ; auteur non identifié dans le fichier. | UNKNOWN_TO_VERIFY | Confirmer l’auteur et le régime applicable au dessin ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |
| `apps/web/public/reports/report-page-type-synthetic.v1.svg` | Aperçu synthétique d’une couverture type de rapport. | Le `<desc>` du SVG indique un exemple entièrement synthétique, sans donnée réelle ; auteur et licence non indiqués. | UNKNOWN_TO_VERIFY | Confirmer l’auteur et les droits du dessin ; sinon remplacer par un visuel libre vérifié ou obtenir l’autorisation. |

## Suite manuelle propriétaire

Toutes les lignes ci-dessus restent `UNKNOWN_TO_VERIFY` : aucun contrôle local
ne démontre une licence `VERIFIED` ou une obligation précise
`ATTRIBUTION_REQUIRED`. Le propriétaire doit, pour chaque ligne, conserver une
preuve de provenance et les conditions applicables (URL/version, titulaire,
licence/autorisation et attribution exigée). Si cette preuve manque, choisir
un visuel libre dont la licence et l’attribution sont vérifiées, ou obtenir
l’autorisation avant de poursuivre son usage. Ne pas supprimer un asset avant
qu’un remplacement soit validé.
