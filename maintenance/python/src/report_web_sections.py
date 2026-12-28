from .report_support import (
    COLORS,
    IMPACT_CONSTANTS,
    OUTPUT_DIR,
    os,
    pd,
    plt,
    safe_text,
)


class ReportWebSections:
    def create_product_updates(self, city_df):
        self.add_page()
        link = self.add_to_toc("2. Nouveautés produit", is_sub=False)
        self.set_link(link)
        self.section_header(
            "2. NOUVEAUTÉS PRODUIT", "Fonctionnalités visibles et activables"
        )

        work_df = city_df.copy()
        date_col = pd.to_datetime(work_df.get("date"), errors="coerce")
        if date_col.isna().all() and "submitted_at" in work_df.columns:
            date_col = pd.to_datetime(work_df.get("submitted_at"), errors="coerce")

        now_ts = pd.Timestamp.now()
        recent_count = (
            int((date_col >= (now_ts - pd.Timedelta(days=30))).fillna(False).sum())
            if len(work_df)
            else 0
        )

        clean_raw = work_df.get(
            "est_propre", pd.Series(index=work_df.index, dtype="object")
        )
        clean_col = (
            clean_raw.astype("string")
            .str.strip()
            .str.lower()
            .isin({"true", "1", "yes", "oui", "vrai"})
        )
        type_col = work_df.get("type_lieu", pd.Series(dtype=str)).fillna("").astype(str)
        clean_count = int(clean_col.sum())
        partner_count = int(type_col.str.contains("Engag", case=False, na=False).sum())
        pollution_count = int((~clean_col).sum()) if len(clean_col) else 0

        quality_warnings = 0
        if not work_df.empty:
            kg_col = pd.to_numeric(
                work_df.get("dechets_kg", 0), errors="coerce"
            ).fillna(0)
            megot_col = pd.to_numeric(work_df.get("megots", 0), errors="coerce").fillna(
                0
            )
            ben_col = pd.to_numeric(
                work_df.get("nb_benevoles", work_df.get("benevoles", 0)),
                errors="coerce",
            ).fillna(0)
            dur_col = pd.to_numeric(
                work_df.get("temps_min", 0), errors="coerce"
            ).fillna(0)
            quality_warnings = int(
                (
                    (kg_col > 400)
                    | (megot_col > 80000)
                    | (ben_col > 300)
                    | (dur_col > 720)
                ).sum()
            )

        bullets = [
            (
                "Carte interactive: presets partageables actifs "
                "(pollution, zones propres, partenaires, recentes, "
                "prioritaires)."
            ),
        ]
        if recent_count > 0:
            bullets.append(
                f"Actions récentes (30 jours): {recent_count} point(s) "
                f"visibles sur preset dédié."
            )
        if pollution_count > 0:
            bullets.append(
                f"Zones à traiter en priorité: {pollution_count} points de "
                f"pollution actifs."
            )
        if clean_count > 0:
            bullets.append(f"Zones propres valorisées: {clean_count} points verifies.")
        if partner_count > 0:
            bullets.append(
                f"Partenaires engagés cartographiés: {partner_count} point(s) acteurs."
            )
        if quality_warnings > 0:
            bullets.append(
                f"Validation admin: {quality_warnings} contribution(s) "
                f"atypique(s) à vérifier manuellement."
            )
        else:
            bullets.append(
                "Validation admin: aucune anomalie majeure détectée sur "
                "les données de référence."
            )

        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        for item in bullets:
            self.multi_cell(0, 7, safe_text(f"- {item}"))

        self.ln(4)
        self.set_font("Helvetica", "B", 11)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 8, safe_text("Parcours benevole simplifié"), ln=True)
        self.set_font("Helvetica", "", 10)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            0,
            6,
            safe_text(
                "Le flux recommande est désormais: "
                    "1) choisir une rubrique prioritaire, "
                "2) déclarer via formulaire progressif 3 etapes, "
                    "3) suivre l'impact et reprendre l'action."
            ),
        )
    def create_waste_typology(self, city_df):
        self.add_to_toc("5.2 Typologie des déchets", is_sub=True)
        self.ln(10)
        self.set_font("Helvetica", "B", 14)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 10, "5.2 ÉCONOMIE CIRCULAIRE & TYPOLOGIE", ln=True)

        total_kg = city_df["dechets_kg"].sum()
        ratio_plastique = IMPACT_CONSTANTS.get("PLASTIQUE_URBAIN_RATIO", 0.5)
        ratio_verre = IMPACT_CONSTANTS.get("VERRE_URBAIN_RATIO", 0.2)
        ratio_metal = IMPACT_CONSTANTS.get("METAL_URBAIN_RATIO", 0.1)
        kg_plastique = total_kg * ratio_plastique
        kg_verre = total_kg * ratio_verre
        kg_metal = total_kg * ratio_metal
        kg_megots = int(city_df["megots"].sum()) * 0.00022  # ~0.22g par mégot

        text = (
            f"Base sur les relevés de terrain, "
                f"estimation de la repartition suivante :\n"
            f"- PLASTIQUE ({ratio_plastique * 100:.0f}%) : "
                f"~{kg_plastique:.1f} kg. Potentiel de revalorisation élevé.\n"
            f"- VERRE/METAL : {kg_verre + kg_metal:.1f} "
                f"kg. Recyclage possible si collecte séparée.\n"
            "- DÉCHETS ULTIMES : flux gérés par les filières "
                "d'incineration avec valorisation énergétique."
        )
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(0, 7, safe_text(text))
        self.ln(4)

        # Pie chart des typologies
        labels = ["Plastique", "Verre", "Métal", "Mégots", "Autres"]
        sizes = [
            ratio_plastique,
            ratio_verre,
            ratio_metal,
            min(kg_megots / max(total_kg, 0.001), 0.15),
            max(
                0,
                1
                - ratio_plastique
                - ratio_verre
                - ratio_metal
                - min(kg_megots / max(total_kg, 0.001), 0.15),
            ),
        ]
        colors_pie = ["#22c55e", "#3b82f6", "#9ca3af", "#f97316", "#e2e8f0"]
        filtered = [
            (label, s, c)
            for label, s, c in zip(labels, sizes, colors_pie, strict=True)
            if s > 0.01
        ]
        if filtered and not self.is_dummy:
            fl, fs, fc = zip(*filtered, strict=True)
            _fig, ax = plt.subplots(figsize=(5, 3.5))
            _wedges, _texts, autotexts = ax.pie(
                fs,
                labels=fl,
                colors=fc,
                autopct="%1.0f%%",
                startangle=140,
                pctdistance=0.75,
            )
            for at in autotexts:
                at.set_fontsize(10)
            ax.set_title(
                "Composition des déchets collectés",
                fontsize=12,
                fontweight="bold",
                color="#1e293b",
            )
            plt.tight_layout()
            pie_path = os.path.join(OUTPUT_DIR, "pie_waste.png")
            plt.savefig(pie_path, dpi=180, transparent=True, bbox_inches="tight")
            plt.close()
            if self.get_y() > 230:
                self.add_page()
            self.image(pie_path, x=40, w=130)
            if os.path.exists(pie_path):
                os.remove(pie_path)
    def create_prioritization(self, city_df):
        self.add_page()
        link = self.add_to_toc("7) Palmares et priorisation territoriale", is_sub=False)
        self.set_link(link)

        self.section_header(
            "7. PALMARES ET PRIORISATION TERRITORIALE",
            (
                "Top 10, évolutions, associations, indicateurs normalisés "
                "et indice composite"
            ),
        )

        top_10 = city_df.groupby("lieu_complet")["megots"].sum().nlargest(10)
        self.set_font("Helvetica", "B", 11)
        self.set_fill_color(*COLORS["secondary"])
        self.set_text_color(255, 255, 255)
        self.cell(140, 10, "Lieu d'intervention", 1, 0, "L", True)
        self.cell(50, 10, "Indice ICP", 1, 1, "C", True)

        self.set_font("Helvetica", "", 10)
        self.set_text_color(*COLORS["text"])
        max_megots = float(top_10.max()) if not top_10.empty else 0.0
        for label, v in top_10.items():
            self.cell(140, 8, safe_text(str(label)[:65]), 1)
            icp = round((float(v) / max(max_megots, 1.0)) * 100)
            self.set_font("Helvetica", "B", 10)
            self.cell(50, 8, f"{icp}/100", 1, 1, "C")
            self.set_font("Helvetica", "", 10)

        # Evolution: amelioration/degradation
        if "date" in city_df.columns:
            ordered = city_df.sort_values("date")
            half = max(len(ordered) // 2, 1)
            first = ordered.iloc[:half].groupby("lieu_complet")["megots"].sum()
            second = ordered.iloc[half:].groupby("lieu_complet")["megots"].sum()
            diff = (second - first).dropna().sort_values()
            self.ln(3)
            self.set_font("Helvetica", "B", 11)
            self.cell(0, 8, safe_text("Lieux en amélioration / dégradation"), ln=True)
            self.set_font("Helvetica", "", 9)
            if not diff.empty:
                improves = diff.head(3)
                worsens = diff.tail(3)
                self.multi_cell(0, 5, safe_text("Top amélioration:"))
                for k, v in improves.items():
                    self.multi_cell(
                        0, 5, safe_text(f"- {str(k)[:80]} : {float(v):+.0f} megots")
                    )
                self.multi_cell(0, 5, safe_text("Top dégradation:"))
                for k, v in worsens.items():
                    self.multi_cell(
                        0, 5, safe_text(f"- {str(k)[:80]} : {float(v):+.0f} megots")
                    )
            else:
                self.multi_cell(
                    0,
                    5,
                    safe_text("- Données insuffisantes pour comparer les périodes."),
                )

        # Classement associations + indicateurs normalises
        if "association" in city_df.columns:
            assoc = (
                city_df.groupby("association")
                .agg(
                    {
                        "megots": "sum",
                        "dechets_kg": "sum",
                        "nb_benevoles": "sum",
                        "temps_min": "sum",
                    }
                )
                .sort_values("megots", ascending=False)
                .head(6)
            )
            self.ln(2)
            self.set_font("Helvetica", "B", 11)
            self.cell(
                0,
                8,
                safe_text(
                    "Classement associations (actions, volumes, mobilisation, "
                    "efficience)"
                ),
                ln=True,
            )
            self.set_font("Helvetica", "", 8)
            for asso, row in assoc.iterrows():
                ben = max(float(row["nb_benevoles"]), 1.0)
                hours = max((float(row["temps_min"]) * ben) / 60.0, 1e-6)
                m_per_b = float(row["megots"]) / ben
                kg_per_b = float(row["dechets_kg"]) / ben
                m_per_hb = float(row["megots"]) / hours
                self.multi_cell(
                    0,
                    5,
                    safe_text(
                        f"- {asso}: megots={int(row['megots'])}, "
                            f"kg={float(row['dechets_kg']):.1f}, "
                        f"mégots/benevole={m_per_b:.1f}, kg/benevole={kg_per_b:.2f}, "
                            f"megots/h/benevole={m_per_hb:.1f}"
                    ),
                )
    def create_volunteer_analysis(self, city_df):
        self.add_page()
        link = self.add_to_toc("8) Mobilisation citoyenne", is_sub=False)
        self.set_link(link)

        self.section_header(
            "8. MOBILISATION CITOYENNE",
            "Total, taille des groupes, efficacite et fidélisation",
        )

        total_ben = int(city_df["nb_benevoles"].sum())
        avg_per_action = float(city_df["nb_benevoles"].mean()) if len(city_df) else 0.0
        max_group = int(city_df["nb_benevoles"].max()) if len(city_df) else 0

        solo = city_df[city_df["nb_benevoles"] <= 1]
        small = city_df[(city_df["nb_benevoles"] >= 2) & (city_df["nb_benevoles"] <= 5)]
        team = city_df[city_df["nb_benevoles"] >= 6]

        def eff(df):
            ben = max(float(df["nb_benevoles"].sum()), 1.0)
            return float(df["megots"].sum()) / ben

        self.set_font("Helvetica", "", 11)
        self.multi_cell(
            0,
            7,
            safe_text(
                f"Total benevoles mobilisés: {total_ben}. Moyenne / action: "
                f"{avg_per_action:.2f}. Record de groupe: {max_group}."
            ),
        )
        self.multi_cell(
            0,
            7,
            safe_text(
                f"Distribution groupes - solo: {len(solo)}, petit groupe: "
                f"{len(small)}, equipe: {len(team)}."
            ),
        )
        self.multi_cell(
            0,
            7,
            safe_text(
                f"Efficacité mégots/benevole - solo: {eff(solo):.1f}, petit "
                f"groupe: {eff(small):.1f}, equipe: {eff(team):.1f}."
            ),
        )

        # Fidelisation si identifiant exploitable disponible
        identity_col = None
        for candidate in ["nom", "actor_name", "created_by_clerk_id"]:
            if candidate in city_df.columns:
                identity_col = candidate
                break
        if identity_col:
            ids = city_df[identity_col].dropna().astype(str).str.strip()
            ids = ids[ids != ""]
            if not ids.empty:
                counts = ids.value_counts()
                new_users = int((counts == 1).sum())
                recurring = int((counts >= 2).sum())
                self.multi_cell(
                    0,
                    7,
                    safe_text(
                        f"Fidélisation (si donnée disponible): "
                        f"nouveaux={new_users}, recurrents={recurring}."
                    ),
                )
            else:
                self.multi_cell(
                    0, 7, safe_text("Fidélisation : identifiants insuffisants.")
                )
        else:
            self.multi_cell(
                0,
                7,
                safe_text(
                    "Fidélisation : non calculable (pas d'identifiant benevole "
                    "exploitable)."
                ),
            )
    def create_web_rubriques_summary(self, city_df):
        self.add_page()
        link = self.add_to_toc("8bis) Nouvelles rubriques web", is_sub=False)
        self.set_link(link)

        self.section_header(
            "8bis. NOUVELLES RUBRIQUES WEB",
            "Community, Trash Spotter, lieux propres/spots et traces cartographiques",
        )
        metrics = self._compute_web_rubrique_metrics(city_df)

        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            0,
            7,
            safe_text(
                f"Sur la période analysée: "
                    f"{metrics['clean_places_count']} lieu(x) propre(s) et "
                f"{metrics['spots_count']} spot(s) issus des nouvelles rubriques."
            ),
        )
        self.multi_cell(
            0,
            7,
            safe_text(
                f"Traçabilité géospatiale: {metrics['drawing_count']} "
                    f"action(s) avec dessin de zone "
                "(polyline/polygon ou GeoJSON)."
            ),
        )

        self.ln(2)
        self.set_font("Helvetica", "B", 11)
        self.cell(0, 8, safe_text("Indicateurs de sources (rubriques web)"), ln=True)
        self.set_font("Helvetica", "", 10)
        self.multi_cell(
            0,
            6,
            safe_text(
                f"- Enregistrements source spot: {metrics['spots_source_count']}\n"
                f"- Enregistrements source community: "
                    f"{metrics['community_source_count']}"
            ),
        )

        if metrics["active_spots_count"] is not None:
            self.multi_cell(
                0,
                6,
                safe_text(
                    f"- Spots actifs (base community): "
                        f"{metrics['active_spots_count']}\n"
                    f"- événements à venir (community): "
                        f"{metrics['upcoming_events_count']}\n"
                    f"- RSVP oui cumulés sur événements à "
                        f"venir: {metrics['upcoming_rsvp_yes']}"
                ),
            )
        elif metrics["db_note"]:
            self.multi_cell(0, 6, safe_text(f"- {metrics['db_note']}"))

        self.ln(2)
        self.set_fill_color(*COLORS["light_bg"])
        self.rect(10, self.get_y(), 190, 30, "F")
        self.set_xy(15, self.get_y() + 4)
        self.set_font("Helvetica", "B", 10)
        self.cell(0, 6, safe_text("Lecture opérationnelle"), ln=True)
        self.set_font("Helvetica", "", 9)
        self.multi_cell(
            180,
            5,
            safe_text(
                "Ces indicateurs relient le PDF aux nouvelles rubriques "
                    "du site web: suivi de mobilisation community, "
                "priorisation des zones spotter et "
                    "preuve cartographique des interventions."
            ),
        )
