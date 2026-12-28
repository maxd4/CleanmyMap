from .report_support import (
    COLORS,
    IMPACT_CONSTANTS,
    pd,
    re,
    safe_text,
)


class ReportAnnexes:
    def create_gamification_section(self):
        self.add_page()
        link = self.add_to_toc("8. Communauté & gamification", is_sub=False)
        self.set_link(link)

        self.section_header("8. COMMUNAUTÉ", "Système de badges et récompenses")
        badges = [
            ("Éclaireur", "Niveau 1 : premières contributions directes."),
            ("Sentinelle", "Niveau 2 : gardien régulier de l'espace public."),
            ("Légende", "Niveau 3 : ambassadeur territorial majeur."),
        ]
        for b, d in badges:
            self.set_fill_color(*COLORS["light_bg"])
            self.rect(10, self.get_y(), 190, 15, "F")
            self.set_xy(15, self.get_y() + 3)
            self.set_font("Helvetica", "B", 11)
            self.set_text_color(*COLORS["primary"])
            self.cell(40, 10, safe_text(b))
            self.set_font("Helvetica", "", 10)
            self.set_text_color(*COLORS["text"])
            self.cell(0, 10, safe_text(d), ln=True)
            self.ln(5)
    def create_partners_summary(self):
        self.add_page()
        link = self.add_to_toc("9. Annuaire des acteurs engagés", is_sub=False)
        self.set_link(link)

        self.section_header(
            "9. RÉSEAU PARTENAIRE", "Écosystème des structures à impact"
        )

        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            0,
            7,
            safe_text(
                "Plus de 100 structures sont désormais "
                    "répertoriées dans notre annuaire dynamique. "
                "Ces acteurs sont classés par domaines d'intervention prioritaires :"
            ),
        )
        self.ln(5)

        cats = [
            (
                "ENVIRONNEMENT",
                "Lutte contre le gaspillage, agriculture urbaine, protection de l'eau.",
            ),
            (
                "SOCIAL & PRÉCARITÉ",
                (
                    "Aide alimentaire, hébergement d'urgence, soutien aux "
                    "personnes vulnérables."
                ),
            ),
            (
                "MIXITÉ & INCLUSION",
                "Insertion des réfugiés, égalité des chances, sport inclusif.",
            ),
            (
                "HUMANITAIRE",
                "Aide internationale, secours civils, logistique d'urgence.",
            ),
            (
                "COMMERCE ENGAGÉ",
                "Lieux de vie solidaires et commerces à mission environnementale.",
            ),
        ]

        for cat, desc in cats:
            self.set_fill_color(*COLORS["light_bg"])
            self.set_font("Helvetica", "B", 10)
            self.set_text_color(*COLORS["primary"])
            self.cell(0, 8, safe_text(cat), 1, 1, "L", True)
            self.set_font("Helvetica", "", 9)
            self.set_text_color(*COLORS["text"])
            self.multi_cell(0, 6, safe_text(desc), 1)
            self.ln(3)
    def create_rse_metrics(self, city_df):
        """Section exclusive au rapport RSE : métriques ESG."""
        self.add_page()
        link = self.add_to_toc("Métriques RSE / ESG (corporate)", is_sub=False)
        self.set_link(link)
        self.section_header(
            "MÉTRIQUES RSE", "Performance extra-financière et impact mécénat"
        )

        total_kg = city_df["dechets_kg"].sum()
        total_h = int((city_df["temps_min"] * city_df["nb_benevoles"]).sum() / 60)

        data = [
            ("Impact environnemental", f"{total_kg:.1f} kg retirés du milieu naturel."),
            ("Impact social (mécénat)", f"{total_h} heures de mobilisation citoyenne."),
            (
                "Gouvernance participative",
                (
                    f"{len(city_df['association'].unique())} structures "
                    f"territoriales impliquées."
                ),
            ),
            (
                "Économie circulaire",
                "Récupération de flux spécifiques (mégots, plastiques).",
            ),
        ]

        self.set_font("Helvetica", "B", 12)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 10, "VALORISATION DES ACTIONS DÉLÉGUÉES", ln=True)
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        for label, val in data:
            self.set_font("Helvetica", "B", 10)
            self.cell(60, 8, safe_text(label) + " :")
            self.set_font("Helvetica", "", 10)
            self.cell(0, 8, safe_text(val), ln=True)

        self.ln(10)
        self.set_fill_color(240, 253, 244)
        self.rect(10, self.get_y(), 190, 40, "F")
        self.set_xy(15, self.get_y() + 5)
        self.set_font("Helvetica", "B", 11)
        self.set_text_color(*COLORS["primary_dark"])
        self.cell(0, 10, safe_text("NOTE POUR LE BILAN RSE :"), ln=True)
        self.set_font("Helvetica", "", 10)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            180,
            5,
            safe_text(
                "Ces données sont conformes aux relevés de terrain Clean "
                "My Map et peuvent alimenter une déclaration de "
                "performance extra-financière (DPEF)."
            ),
        )
    def create_guide_summary(self):
        self.add_page()
        link = self.add_to_toc("10. Guide du citoyen vert", is_sub=False)
        self.set_link(link)

        self.section_header(
            "10. GUIDE STRATÉGIQUE", "Bonnes pratiques et ressources opérationnelles"
        )

        guides = [
            (
                "1. IMPACT MÉGOTS",
                "Un seul mégot contamine jusqu'à 1 000 L d'eau douce.",
            ),
            ("2. LE GUIDE DU TRI", "Centralisation des consignes Paris/Yvelines."),
            ("3. ÉCO-GESTES", "Sobriété numérique, domestique et énergétique."),
            ("4. SÉCURITÉ", "Protocoles de protection lors des cleanwalks."),
        ]

        for g, d in guides:
            self.set_font("Helvetica", "B", 11)
            self.set_text_color(*COLORS["secondary"])
            self.cell(0, 8, safe_text(g), ln=True)
            self.set_font("Helvetica", "", 10)
            self.set_text_color(*COLORS["text"])
            self.multi_cell(0, 6, safe_text(d))
            self.ln(2)
    def create_impact_infographic(self, city_df):
        self.add_page()
        self.add_to_toc("9) Impact environnemental et socio-urbain", is_sub=False)
        self.section_header(
            "9. IMPACT ENVIRONNEMENTAL & SOCIO-URBAIN",
            "CO2 évité, équivalences parlantes et bénéfices qualitatifs",
        )

        total_m = int(city_df["megots"].sum())
        total_kg = city_df["dechets_kg"].sum()
        eau = total_m * IMPACT_CONSTANTS["EAU_PROTEGEE_PER_MEGOT_L"]
        co2 = total_m * IMPACT_CONSTANTS["CO2_PER_MEGOT_KG"]
        bancs = int(total_kg / IMPACT_CONSTANTS["PLASTIQUE_POUR_BANC_KG"])
        pulls = int(total_kg / IMPACT_CONSTANTS.get("PLASTIQUE_POUR_PULL_KG", 0.5))

        self.set_fill_color(*COLORS["light_bg"])
        self.rect(10, self.get_y(), 190, 65, "F")
        self.set_xy(15, self.get_y() + 5)
        self.set_font("Helvetica", "B", 14)
        self.set_text_color(*COLORS["primary"])
        self.cell(0, 10, "INFOGRAPHIE DES EQUIVALENCES", ln=True)
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            0,
            7,
            safe_text(
                f"- EAU : {eau:,} litres protégés (équivalent "
                    f"{eau / 1000000:.1f} million de litres).\n"
                f"- CARBONE : {co2:.1f} kg CO2e évités "
                    f"(équivalent {co2 / 0.12:.0f} km en voiture).\n"
                f"- RECYCLAGE : {bancs} bancs publics ou "
                    f"{pulls:,} pulls en polyester recyclé.\n"
                f"- ARBRES : capacité d'absorption annuelle "
                    f"équivalente à {co2 / 25:.1f} arbres (source ADEME)."
            ),
        )
        self.ln(4)
        self.set_font("Helvetica", "B", 11)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 8, safe_text("Bénéfices urbains qualitatifs"), ln=True)
        self.set_font("Helvetica", "", 10)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            0,
            6,
            safe_text(
                "- Propreté perçue améliorée dans les zones traitees.\n"
                "- Cadre de vie et appropriation "
                    "citoyenne de l'espace public renforcés.\n"
                "- Sensibilisation locale et dynamique "
                    "cooperative associations-habitants."
            ),
        )
    def create_action_plan(self, city_df):
        self.add_page()
        link = self.add_to_toc(
            "10) Plan d'action et recommandations a la Mairie", is_sub=False
        )
        self.set_link(link)

        self.section_header(
            "PARTIE 4 - PRÉCONISATIONS & PLAN D'ACTION",
            "10) Recommandations actionnables, coûts/effets attendus et objectifs N+1",
        )
        recos = [
            (
                "Interventions hotspots",
                "Hebdomadaire",
                "Moyen",
                "Baisse des points chauds",
            ),
            ("Dispositifs anti-megots", "Permanent", "Moyen", "Reduction des megots"),
            (
                "Signalétique / prévention",
                "Mensuel",
                "Faible",
                "Sensibilisation locale",
            ),
            (
                "Coordination associations-mairie",
                "Mensuel",
                "Faible",
                "Pilotage unifié",
            ),
        ]
        self.set_font(self._font_family, "B", 10)
        self.set_fill_color(*COLORS["secondary"])
        self.set_text_color(255, 255, 255)
        self.set_draw_color(*COLORS["secondary"])
        self.set_line_width(0.25)
        self.cell(70, 10, "Action", 1, 0, "C", True)
        self.cell(35, 10, "Fréquence", 1, 0, "C", True)
        self.cell(30, 10, "Coût", 1, 0, "C", True)
        self.cell(55, 10, "Effet attendu", 1, 1, "C", True)
        self.set_draw_color(*COLORS["border"])
        self.set_line_width(0.15)
        self.set_font(self._font_family, "", 9)
        self.set_text_color(*COLORS["text"])
        for idx, (a, freq, cost, e) in enumerate(recos):
            self.set_fill_color(*COLORS["zebra"] if idx % 2 == 0 else COLORS["white"])
            self.cell(70, 10, safe_text(a), 1, 0, "L", True)
            self.cell(35, 10, safe_text(freq), 1, 0, "C", True)
            self.cell(30, 10, safe_text(cost), 1, 0, "C", True)
            self.cell(55, 10, safe_text(e), 1, 1, "L", True)

        # Objectifs N+1
        total_actions = (
            int(
                (
                    ~city_df.get("est_propre", pd.Series(False, index=city_df.index))
                    .fillna(False)
                    .astype(bool)
                ).sum()
            )
            if len(city_df)
            else 0
        )
        total_megots = int(city_df["megots"].sum()) if len(city_df) else 0
        total_kg = float(city_df["dechets_kg"].sum()) if len(city_df) else 0.0

        prudent_actions = int(total_actions * 1.10)
        prudent_megots = int(total_megots * 1.10)
        prudent_kg = total_kg * 1.10

        ambitious_actions = int(total_actions * 1.30)
        ambitious_megots = int(total_megots * 1.30)
        ambitious_kg = total_kg * 1.30

        self.ln(4)
        self.set_font(self._font_family, "B", 11)
        self.cell(0, 8, safe_text("Objectifs chiffrés N+1"), ln=True)
        self.set_font(self._font_family, "", 10)
        self.multi_cell(
            0,
            6,
            safe_text(
                f"Scénario prudent : {prudent_actions} actions, "
                    f"{prudent_megots:,} megots, {prudent_kg:.1f} kg.\n"
                f"Scénario ambitieux : {ambitious_actions} actions, "
                    f"{ambitious_megots:,} megots, {ambitious_kg:.1f} kg."
            ),
        )
    def create_annex_separator(self):
        self.add_page()
        link = self.add_to_toc("11) Annexes (documentation technique)", is_sub=False)
        self.set_link(link)
        self.section_header(
            "PARTIE 5 - ANNEXES",
            "Documentation détaillée (hors récit principal décideur)",
        )
        self._render_insight_box(
            "Pourquoi cette séparation ?",
            [
                "Le récit principal garde une lecture décisionnelle rapide.",
                (
                    "Les annexes regroupent les détails techniques, le "
                    "registre exhaustif et le glossaire."
                ),
                (
                    "Cette structure facilite la diffusion grand public sans "
                    "perdre la profondeur d'audit."
                ),
            ],
        )
    def create_detailed_registry(self, city_df):
        self.add_page()
        link = self.add_to_toc("11.1) Registre complet des actions", is_sub=True)
        self.set_link(link)

        self.section_header(
            "11.1 REGISTRE COMPLET DES ACTIONS",
            "Table de reference pour audit et contrôle",
        )
        self.set_font(self._font_family, "B", 7)
        self.set_fill_color(*COLORS["secondary"])
        self.set_text_color(255, 255, 255)
        self.set_draw_color(*COLORS["secondary"])
        self.set_line_width(0.2)
        h = [
            ("ID", 16),
            ("Date", 14),
            ("Lieu", 42),
            ("Arr", 10),
            ("Asso", 20),
            ("Mgt", 10),
            ("Kg", 10),
            ("Dur", 10),
            ("Ben", 10),
            ("M/B", 10),
            ("Kg/B", 10),
            ("M/H/B", 12),
            ("Statut", 16),
        ]
        for t, w in h:
            self.cell(w, 8, safe_text(t), 1, 0, "C", True)
        self.ln()
        self.set_draw_color(*COLORS["accent"])
        self.set_line_width(0.4)
        self.line(10, self.get_y(), 200, self.get_y())
        self.set_draw_color(*COLORS["border"])
        self.set_line_width(0.15)
        self.set_font(self._font_family, "", 6)
        self.set_text_color(*COLORS["text"])
        for i, (_, r) in enumerate(
            city_df.sort_values("date", ascending=False).iterrows()
        ):
            if i >= 220:
                break
            if self.get_y() > 270:
                self.add_page()
                self.set_font(self._font_family, "B", 7)
                self.set_fill_color(*COLORS["secondary"])
                self.set_text_color(255, 255, 255)
                self.set_draw_color(*COLORS["secondary"])
                self.set_line_width(0.2)
                for t, w in h:
                    self.cell(w, 8, safe_text(t), 1, 0, "C", True)
                self.ln()
                self.set_draw_color(*COLORS["accent"])
                self.set_line_width(0.4)
                self.line(10, self.get_y(), 200, self.get_y())
                self.set_draw_color(*COLORS["border"])
                self.set_line_width(0.15)
                self.set_font(self._font_family, "", 6)
                self.set_text_color(*COLORS["text"])
            fill = i % 2 == 0  # Alterne True/False
            if fill:
                self.set_fill_color(*COLORS["zebra"])
            else:
                self.set_fill_color(*COLORS["white"])
            date_val = (
                r["date"].strftime("%d/%m/%y") if pd.notna(r.get("date")) else "n/a"
            )
            arr = r.get("arrondissement", "")
            if not arr:
                arr_match = re.search(
                    r"\b([1-9]|1[0-9]|20)(?:e|eme|er)?\b",
                    str(r.get("lieu_complet", "")).lower(),
                )
                arr = f"{arr_match.group(1)}e" if arr_match else "-"
            ben = max(float(r.get("nb_benevoles", 0) or 0), 1.0)
            hours = max((float(r.get("temps_min", 0) or 0) * ben) / 60.0, 1e-6)
            m_per_b = float(r.get("megots", 0) or 0) / ben
            kg_per_b = float(r.get("dechets_kg", 0) or 0) / ben
            m_per_hb = float(r.get("megots", 0) or 0) / hours

            self.cell(
                16, 6, safe_text(str(r.get("id", f"A-{i + 1}"))[:10]), 1, 0, "C", fill
            )
            self.cell(14, 6, safe_text(date_val), 1, 0, "C", fill)
            self.cell(
                42, 6, safe_text(str(r.get("lieu_complet", ""))[:28]), 1, 0, "L", fill
            )
            self.cell(10, 6, safe_text(str(arr)[:8]), 1, 0, "C", fill)
            self.cell(
                20, 6, safe_text(str(r.get("association", "N/A"))[:12]), 1, 0, "L", fill
            )
            self.cell(10, 6, str(int(r.get("megots", 0) or 0)), 1, 0, "C", fill)
            self.cell(
                10, 6, f"{float(r.get('dechets_kg', 0) or 0):.1f}", 1, 0, "C", fill
            )
            self.cell(
                10, 6, f"{float(r.get('temps_min', 0) or 0):.0f}", 1, 0, "C", fill
            )
            self.cell(10, 6, str(int(ben)), 1, 0, "C", fill)
            self.cell(10, 6, f"{m_per_b:.1f}", 1, 0, "C", fill)
            self.cell(10, 6, f"{kg_per_b:.2f}", 1, 0, "C", fill)
            self.cell(12, 6, f"{m_per_hb:.1f}", 1, 0, "C", fill)
            status = "ZONE PROPRE" if bool(r.get("est_propre", False)) else "ACTION"
            stat_color = (
                COLORS["primary_dark"] if status.startswith("ZONE") else COLORS["text"]
            )
            self.set_text_color(*stat_color)
            self.cell(16, 6, safe_text(status[:12]), 1, 1, "C", fill)
            self.set_text_color(*COLORS["text"])
    def create_glossary(self):
        self.add_page()
        link = self.add_to_toc("11.3) Glossaire simplifié", is_sub=True)
        self.set_link(link)

        self.section_header(
            "11.3 GLOSSAIRE SIMPLIFIÉ", "Définitions en langage clair (1 à 2 lignes)"
        )

        data = [
            (
                "Action",
                "Intervention de nettoyage réalisée sur le terrain par des benevoles.",
            ),
            ("Spot", "Point signalé comme sale ou prioritaire, à vérifier ou traiter."),
            ("Clean place", "Lieu confirme comme propre après verification terrain."),
            (
                "Moderation",
                (
                    "Validation des signalements avant publication dans les "
                    "vues publiques."
                ),
            ),
            (
                "Géocouverture",
                "Part des zones de la ville effectivement couvertes par les données.",
            ),
            (
                "Trace cartographique",
                "Dessin de parcours ou de zone (point, ligne, polygone) dans la carte.",
            ),
            (
                "KPI",
                (
                    "Indicateur de pilotage qui permet de suivre les résultats "
                    "dans le temps."
                ),
            ),
            (
                "Proxy d'impact",
                (
                    "Estimation utile pour decision, sans remplacer une mesure "
                    "scientifique."
                ),
            ),
            ("RSVP", "Réponse à un événement : oui, peut-être, non."),
            ("Leaderboard", "Classement des contributeurs selon leur activité."),
            ("Badge", "Palier de progression qui valorise l'engagement d'un benevole."),
            (
                "Benchmark inter-zones",
                "Comparaison des quartiers pour prioriser les actions futures.",
            ),
        ]

        for t, d in data:
            self.set_font("Helvetica", "B", 10)
            self.set_text_color(*COLORS["primary"])
            self.cell(54, 7, safe_text(t))
            self.set_font("Helvetica", "", 9)
            self.set_text_color(*COLORS["text"])
            self.multi_cell(0, 7, safe_text(d))
            self.ln(2)
    def create_technical_annex(self):
        self.add_page()
        link = self.add_to_toc("11.2) Annexes techniques", is_sub=True)
        self.set_link(link)

        self.section_header(
            "11.2 ANNEXES TECHNIQUES", "Dictionnaire, formules, seuils, logs qualité"
        )
        self.set_font("Helvetica", "", 11)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            0,
            7,
            safe_text(
                "Dictionnaire des variables (extrait):\n"
                "- id, date, lieu_complet, arrondissement, association, "
                    "megots, dechets_kg, temps_min, nb_benevoles, est_propre.\n\n"
                "Formules de calcul:\n"
                "- score_salet = megots + (dechets_kg x 100)\n"
                "- efficacite = score_salet / heures_benevoles\n"
                "- ratios: mégots/benevole, kg/benevole, megots/h/benevole\n\n"
                "Seuils de criticité:\n"
                "- <150: faible | 150-399: modéré | >=400: élevé\n\n"
                "Logs qualité des données:\n"
                "- vérifier valeurs manquantes date/lieu\n"
                "- vérifier outliers (megots, kg, durée, effectifs)\n"
                "- tracer toute correction dans le journal de contrôle\n\n"
                "Remerciements:\n"
                "Merci aux benevoles, associations et partenaires institutionnels."
            ),
        )
