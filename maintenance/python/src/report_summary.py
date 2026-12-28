from .report_support import (
    COLORS,
    IMPACT_CONSTANTS,
    datetime,
    pd,
    safe_text,
)


class ReportSummary:
    def create_executive_summary(self, city_df):
        self.add_page()
        link = self.add_to_toc("2) Synthèse exécutive", is_sub=False)
        self.set_link(link)

        self.section_header(
            "PARTIE 1 - SYNTHÈSE DÉCISIONNELLE", "2) Synthèse exécutive"
        )

        total_m = int(city_df["megots"].sum())
        total_kg = city_df["dechets_kg"].sum()
        total_h = int((city_df["temps_min"] * city_df["nb_benevoles"]).sum() / 60)
        total_volunteers = int(city_df["nb_benevoles"].sum())

        total_co2 = total_m * IMPACT_CONSTANTS.get("CO2_PER_MEGOT_KG", 0.014)
        ipc_score = total_m / total_h if total_h > 0 else 0.0

        metrics = [
            ("Actions", f"{len(city_df)}"),
            ("Citoyens", f"{total_volunteers:,}"),
            ("Kg Déchets", f"{total_kg:.1f}"),
            ("Mégots", f"{total_m:,}"),
            ("CO2 estimé", f"{total_co2:,.1f} kg"),
            ("Score IPC", f"{ipc_score:.1f} mgt/h"),
        ]

        start_y = self.get_y()
        for i, (label, v) in enumerate(metrics):
            col, row = i % 3, i // 3
            x, y = 10 + (col * 65), start_y + (row * 35)
            self.set_fill_color(*COLORS["light_bg"])
            self.rect(x, y, 60, 30, "F")
            self.set_xy(x, y + 5)
            self.set_font("Helvetica", "B", 9)
            self.set_text_color(*COLORS["text_light"])
            self.cell(60, 5, safe_text(label.upper()), 0, 1, "C")
            self.set_x(x)
            self.set_font("Helvetica", "B", 18)
            self.set_text_color(*COLORS["primary"])
            self.cell(60, 12, safe_text(v), 0, 1, "C")

        self.set_y(start_y + 80)
        self.set_font("Helvetica", "B", 14)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 10, "3 ENSEIGNEMENTS MAJEURS", ln=True)
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])

        # Calcul reel des statistiques (remplace les valeurs hardcodees)
        top_3_total = (
            city_df.groupby("lieu_complet")["megots"].sum().nlargest(3).sum()
            if "lieu_complet" in city_df.columns
            else 0
        )
        top_3_pct = (top_3_total / max(city_df["megots"].sum(), 1)) * 100

        # Efficacité individuelle vs groupe
        solo = (
            city_df[city_df["nb_benevoles"] <= 2]
            if "nb_benevoles" in city_df.columns
            else pd.DataFrame()
        )
        groupe = (
            city_df[city_df["nb_benevoles"] > 5]
            if "nb_benevoles" in city_df.columns
            else pd.DataFrame()
        )
        solo_eff = (
            (solo["megots"].sum() / max(solo["nb_benevoles"].sum(), 1))
            if not solo.empty
            else 0
        )
        grp_eff = (
            (groupe["megots"].sum() / max(groupe["nb_benevoles"].sum(), 1))
            if not groupe.empty
            else 0
        )
        ratio_grp = (grp_eff / solo_eff) if solo_eff > 0 else 2.0

        text = (
            f"1) Concentration territoriale : 3 hotspots concentrent "
                f"environ {top_3_pct:.0f}% de la charge polluante.\n"
            f"2) Mobilisation : les équipes (>5 pers) sont "
                f"~{ratio_grp:.1f}x plus efficaces que les actions solo.\n"
            "3) Pilotage : les gains les plus visibles proviennent "
                "d'un ciblage régulier des zones de récidive."
        )
        self.multi_cell(0, 7, safe_text(text))

        self.ln(4)
        self.set_font("Helvetica", "B", 14)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 10, "3 RECOMMANDATIONS PRIORITAIRES POUR LA VILLE", ln=True)
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            0,
            7,
            safe_text(
                "1) Planifier une fréquence hebdomadaire "
                    "sur les 10 zones prioritaires.\n"
                "2) Installer/renforcer les dispositifs "
                    "anti-megots sur les points chauds.\n"
                "3) Mettre en place une revue mensuelle "
                    "mairie-associations basée sur les KPI de ce rapport."
            ),
        )
    def create_economic_vision(self, city_df):
        link = self.add_to_toc("1.1 Vision économique", is_sub=True)
        self.set_link(link)
        self.ln(10)
        self.set_font("Helvetica", "B", 14)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 10, "1.1 PLAIDOYER ÉCONOMIQUE POUR LA VILLE", ln=True)

        total_kg = city_df["dechets_kg"].sum()
        total_h = int((city_df["temps_min"] * city_df["nb_benevoles"]).sum() / 60)
        valeur_benevolat = total_h * 15  # Valorisation a 15 EUR/h (base associative)
        cout_evite = (total_kg / 1000) * IMPACT_CONSTANTS.get(
            "COUT_TRAITEMENT_TONNE_EUR", 150
        )

        text = (
            f"L'action citoyenne génère une économie directe et "
                f"indirecte substantielle pour la collectivité :\n"
            f"- VALEUR DU BÉNÉVOLAT : l'effort humain représente une "
                f"dotation en nature estimée à {valeur_benevolat:,} EUR.\n"
            f"- COÛT DE TRAITEMENT ÉVITÉ : en extrayant "
                f"{total_kg:.1f} kg avant entrée dans le réseau public, "
            f"les benevoles économisent environ "
                f"{cout_evite:.2f} EUR de frais de traitement.\n"
            "- PRÉVENTION : l'action locale réduit les dépenses curatives futures."
        )
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(0, 7, safe_text(text))
    def create_methodology(self, city_df):
        self.add_page()
        link = self.add_to_toc("3) Périmètre, sources et méthodologie", is_sub=False)
        self.set_link(link)

        self.section_header(
            "PARTIE 2 - MÉTHODOLOGIE & PÉRIMÈTRE",
            "3) Périmètre, sources et méthodologie",
        )
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        missing_date = (
            int(city_df["date"].isna().sum()) if "date" in city_df.columns else 0
        )
        missing_geo = (
            int(city_df["adresse"].isna().sum()) if "adresse" in city_df.columns else 0
        )
        text = (
            "Source des données : Google Sheet, données "
                "terrain saisies, points géocodés.\n\n"
            "Définitions des indicateurs :\n"
            "- score de saleté = megots + (dechets_kg x 100)\n"
            "- efficacite = score de saleté / heures benevoles\n"
            "- seuils de criticité : <150 faible, 150-399 modéré, >=400 élevé\n\n"
            "Traçabilité méthodologique :\n"
            "- chaque ligne conserve identifiant unique, date et localisation\n"
            "- les agrégats sont recalculés depuis les données brutes du périmètre\n"
            "- les hypothèses de projection sont explicites (partie 5)\n\n"
            "Règles de nettoyage/normalisation :\n"
            "- conversion numérique sécurisée des volumes/temps/effectifs\n"
            "- harmonisation des colonnes (dechets_kg, mégots, benevoles, temps_min)\n"
            "- consolidation action vs zone propre pour les analyses comparables\n\n"
            "Limites méthodologiques :\n"
            "- qualité de saisie hétérogène selon les contributeurs\n"
            "- biais possibles de couverture spatiale et de saisonnalité\n"
            f"- points de vigilance détectés : {missing_date} date(s) "
                f"manquante(s), {missing_geo} adresse(s) manquante(s)"
        )
        self.multi_cell(0, 7, safe_text(text))
        self._render_insight_box(
            "Encadré méthode (lecture rapide décideur)",
            [
                (
                    "Sources: saisies terrain, import tableur, référentiels de "
                    "géolocalisation."
                ),
                (
                    "Les proxies d'impact (eau, CO2, coût évité) donnent un "
                    "ordre de grandeur, pas une mesure instrumentale."
                ),
                (
                    "Les comparaisons inter-zones restent sensibles a la "
                    "qualité de saisie locale."
                ),
            ],
        )
    def create_governance_block(self, city_df):
        self.add_page()
        link = self.add_to_toc("3bis) Gouvernance, méthode et versioning", is_sub=False)
        self.set_link(link)
        self.section_header(
            "3bis. GOUVERNANCE DU RAPPORT",
            "Méthodologie, périmètre de publication et contrôle de version",
        )

        self._render_insight_box(
            "Méthodologie : sources, définitions, limites des proxies",
            [
                (
                    "Sources principales: actions terrain, modules web (map, "
                    "reports, community), base opérationnelle."
                ),
                (
                    "Définitions harmonisées: action, spot, clean_place, "
                    "moderation, geocouverture, traces."
                ),
                (
                    "Limites: données déclaratives, couverture géographique "
                    "inégale, proxies d'impact non substituables à une mesure "
                    "scientifique."
                ),
            ],
        )

        cols = [
            ("Périmètre", 50, "C"),
            ("Date édition", 35, "C"),
            ("Version", 20, "C"),
            ("Auteur", 40, "C"),
            ("Changements", 45, "C"),
        ]
        self._table_header(cols)

        period_start = (
            city_df["date"].min().strftime("%d/%m/%Y")
            if "date" in city_df.columns and len(city_df)
            else "n/a"
        )
        period_end = (
            city_df["date"].max().strftime("%d/%m/%Y")
            if "date" in city_df.columns and len(city_df)
            else "n/a"
        )
        rows = [
            (
                f"{period_start} -> {period_end}",
                datetime.now().strftime("%d/%m/%Y"),
                self.version,
                self.report_author,
                "Bloc pilotage/terrain + contexte/communauté",
            ),
            (
                "Paris (ville active)",
                datetime.now().strftime("%d/%m/%Y"),
                "v1.1",
                self.report_author,
                "Bloc gouvernance + annexes séparées",
            ),
        ]
        for i, row in enumerate(rows):
            self._table_row(row, cols, row_index=i)

        self.ln(3)
        self._render_insight_box(
            "Journal de version (usage public)",
            [
                (
                    "Ce journal explique ce qui change entre deux éditions: "
                    "indicateurs, périmètre, méthodes."
                ),
                (
                    "Objectif: garantir un rapport audit-able, compréhensible "
                    "et stable dans le temps."
                ),
            ],
        )
