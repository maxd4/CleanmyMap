from .report_support import (
    COLORS,
    OUTPUT_DIR,
    np,
    os,
    pd,
    plt,
    qrcode,
    safe_text,
)


class ReportPerformance:
    def create_performance_analysis(self, city_name, city_df):
        self.add_page()
        link = self.add_to_toc(
            "4) Bilan mensuel et performance opérationnelle", is_sub=False
        )
        self.set_link(link)

        self.section_header(
            "PARTIE 3 - ANALYSES STATISTIQUES & SPATIALES",
            f"4) Bilan mensuel et performance opérationnelle - {city_name}",
        )

        city_df["month_yr"] = city_df["date"].dt.strftime("%Y-%m")
        monthly = (
            city_df.groupby("month_yr")
            .agg(
                {
                    "megots": "sum",
                    "dechets_kg": "sum",
                    "nb_benevoles": "sum",
                    "temps_min": "sum",
                }
            )
            .sort_index()
        )
        monthly["actions"] = city_df.groupby("month_yr").size()
        monthly["hours"] = (monthly["temps_min"] * monthly["nb_benevoles"]) / 60
        monthly["score"] = monthly["megots"] + (monthly["dechets_kg"] * 100)
        monthly["efficacite"] = monthly["score"] / np.maximum(monthly["hours"], 1e-6)

        def label_perf(v):
            if v >= 400:
                return "Excellent"
            if v >= 180:
                return "Bon"
            return "À améliorer"

        monthly["performance"] = monthly["efficacite"].apply(label_perf)

        self.set_font("Helvetica", "B", 8)
        self.set_fill_color(*COLORS["secondary"])
        self.set_text_color(255, 255, 255)
        cols = [
            ("Mois", 24),
            ("Act.", 16),
            ("Mégots", 28),
            ("Kg", 18),
            ("Bén.", 16),
            ("Heures", 20),
            ("Perf.", 24),
        ]
        for c, w in cols:
            self.cell(w, 7, safe_text(c), 1, 0, "C", True)
        self.ln()
        self.set_font("Helvetica", "", 8)
        self.set_text_color(*COLORS["text"])
        for idx, row in monthly.tail(12).iterrows():
            self.cell(24, 6, safe_text(str(idx)), 1, 0, "C")
            self.cell(16, 6, safe_text(str(int(row["actions"]))), 1, 0, "C")
            self.cell(
                28, 6, safe_text(f"{int(row['megots']):,}".replace(",", " ")), 1, 0, "C"
            )
            self.cell(18, 6, safe_text(f"{row['dechets_kg']:.1f}"), 1, 0, "C")
            self.cell(16, 6, safe_text(str(int(row["nb_benevoles"]))), 1, 0, "C")
            self.cell(20, 6, safe_text(f"{row['hours']:.1f}"), 1, 0, "C")
            self.cell(24, 6, safe_text(row["performance"]), 1, 1, "C")

        if not monthly.empty:
            # Style ADEME/GIEC
            plt.style.use("seaborn-v0_8-muted")
            _fig, ax1 = plt.subplots(figsize=(10, 5))

            ax1.bar(
                monthly.index,
                monthly["megots"],
                color="#10b981",
                alpha=0.3,
                label="Mégots collectes",
            )
            ax1.set_ylabel("Mégots", color="#059669", fontsize=10, fontweight="bold")
            ax1.tick_params(axis="y", colors="#059669")

            ax2 = ax1.twinx()
            ax2.plot(
                monthly.index,
                monthly["dechets_kg"],
                color="#1e293b",
                marker="o",
                markersize=6,
                linewidth=3,
                label="Masse déchets (kg)",
            )
            ax2.set_ylabel(
                "Déchets (kg)", color="#1e293b", fontsize=10, fontweight="bold"
            )
            ax2.grid(False)

            # Annotation du mois pic
            if len(monthly) > 1:
                peak_idx = monthly["megots"].idxmax()
                peak_val = monthly.loc[peak_idx, "megots"]
                peak_pos = list(monthly.index).index(peak_idx)
                ax1.annotate(
                    f"Pic : {peak_val:,}".replace(",", " "),
                    xy=(peak_pos, peak_val),
                    xytext=(peak_pos + 0.5, peak_val * 1.08),
                    arrowprops={"arrowstyle": "->", "color": "#059669", "lw": 1.5},
                    fontsize=9,
                    color="#059669",
                    fontweight="bold",
                )

            plt.title(
                f"Dynamique Temporelle - {city_name.upper()}",
                fontsize=14,
                pad=20,
                fontweight="bold",
                color="#1e293b",
            )
            ax1.tick_params(axis="x", rotation=0)

            path = os.path.join(OUTPUT_DIR, f"perf_{city_name}.png")
            plt.tight_layout()
            plt.savefig(path, dpi=200, transparent=True)
            plt.close()
            self.image(path, x=15, w=180)
            if (not self.is_dummy) and os.path.exists(path):
                os.remove(path)

        trend_note = "Données insuffisantes pour établir une tendance robuste."
        if len(monthly) >= 2:
            first_megots = float(monthly["megots"].iloc[0] or 0.0)
            last_megots = float(monthly["megots"].iloc[-1] or 0.0)
            first_kg = float(monthly["dechets_kg"].iloc[0] or 0.0)
            last_kg = float(monthly["dechets_kg"].iloc[-1] or 0.0)
            megots_delta = (
                (last_megots - first_megots) / max(first_megots, 1.0)
            ) * 100.0
            kg_delta = ((last_kg - first_kg) / max(first_kg, 1.0)) * 100.0
            trend_note = (
                f"Évolution période observée - Mégots: {megots_delta:+.1f}% ; "
                f"Déchets (kg): {kg_delta:+.1f}%."
            )

        self.ln(10)
        self.set_font("Helvetica", "B", 12)
        self.cell(
            0, 10, "LECTURE SAISONNALITÉ (pics printemps/été à vérifier)", ln=True
        )
        self.set_font("Helvetica", "", 11)
        self.multi_cell(
            0,
            7,
            safe_text(
                "L'analyse met en évidence la dynamique "
                    "mensuelle observée sur la période. "
                f"{trend_note}"
            ),
        )
    def create_trends_analysis(self, city_name, city_df):
        self.add_page()
        link = self.add_to_toc("5) évolution temporelle et projection", is_sub=False)
        self.set_link(link)

        self.section_header(
            "5. ÉVOLUTION TEMPORELLE & PROJECTION",
            "Courbes de tendance, regression simple, IC95 et projection prudente",
        )

        work = city_df.copy()
        work["date"] = pd.to_datetime(work.get("date"), errors="coerce")
        work = work.dropna(subset=["date"])
        work["month_yr"] = work["date"].dt.strftime("%Y-%m")
        monthly = (
            work.groupby("month_yr", as_index=False)
            .agg(megots=("megots", "sum"), dechets_kg=("dechets_kg", "sum"))
            .sort_values("month_yr")
        )

        projection_text = "Données insuffisantes pour proposer une projection fiable."
        if len(monthly) >= 3:
            x = np.arange(len(monthly), dtype=float)
            y = monthly["megots"].to_numpy(dtype=float)
            slope, intercept = np.polyfit(x, y, 1)
            yhat = slope * x + intercept
            resid = y - yhat
            sigma = float(np.sqrt(np.sum(resid**2) / max(len(y) - 2, 1)))
            ci95 = 1.96 * sigma

            next_idx = float(len(monthly))
            next3_idx = np.array(
                [len(monthly), len(monthly) + 1, len(monthly) + 2], dtype=float
            )
            pred_m1 = (slope * next_idx) + intercept
            pred_trim = float(np.mean((slope * next3_idx) + intercept))

            projection_text = (
                "Régression linéaire simple (série mensuelle mégots): "
                f"pente={slope:+.2f} / mois, IC95 approx. +/- {ci95:.1f}. "
                f"Projection prudente M+1: {pred_m1:.0f} megots. "
                f"Projection prudente trimestre suivant "
                    f"(moyenne): {pred_trim:.0f} megots/mois."
            )
        elif len(monthly) >= 2:
            prev_val = float(monthly["megots"].iloc[-2] or 0.0)
            last_val = float(monthly["megots"].iloc[-1] or 0.0)
            delta = ((last_val - prev_val) / max(prev_val, 1.0)) * 100.0
            projection_text = (
                "Projection préliminaire (signal faible): "
                f"variation mensuelle récente de {delta:+.1f}% sur les megots."
            )

        self.set_font("Helvetica", "", 11)
        self.multi_cell(0, 7, safe_text(projection_text))

        self.set_fill_color(254, 242, 242)
        self.set_draw_color(*COLORS["danger"])
        self.rect(10, self.get_y() + 5, 190, 30, "FD")
        self.set_xy(15, self.get_y() + 10)
        self.set_font("Helvetica", "B", 10)
        self.set_text_color(*COLORS["danger"])
        self.cell(0, 5, "PRUDENCE D'INTERPRETATION :", ln=True)
        self.set_font("Helvetica", "", 9)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            180,
            5,
            safe_text(
                "Ces modèles mathématiques ne prennent pas en compte les "
                "variations météorologiques exceptionnelles ou les "
                "changements de législation locale."
            ),
        )
    def create_spatial_analysis(self, city_name, city_df):
        self.add_page()
        self.add_to_toc("6) Analyse spatiale et cartographie", is_sub=False)
        self.section_header(
            "6. ANALYSE SPATIALE & CARTOGRAPHIE",
            "Capture/lien carte interactive, hotspots et lecture territoriale",
        )

        # QR Code
        if not self.is_dummy:
            qr_url = f"{self.map_base_url}/actions/map"
            qr = qrcode.make(qr_url)
            path = os.path.join(OUTPUT_DIR, f"qr_{city_name}.png")
            qr.save(path)
            self.image(path, x=150, y=self.get_y(), w=40)
            if os.path.exists(path):
                os.remove(path)

        self.set_font("Helvetica", "B", 12)
        self.cell(0, 10, "CAPTURE ET LIEN VERS CARTE INTERACTIVE", ln=True)
        self.set_font("Helvetica", "", 10)
        self.multi_cell(
            130,
            5,
            safe_text(
                "Scannez ce QR code pour visualiser les points d'action, "
                    "les zones propres et les points chauds en temps réel. "
                "Presets partageables inclus: pollution, zones "
                    "propres, partenaires, recentes et prioritaires."
            ),
        )

        self.ln(20)
        self.add_to_toc("6.1 Typologie des lieux", is_sub=True)
        self.set_font("Helvetica", "B", 14)
        self.cell(0, 10, "6.1 TYPOLOGIE DES LIEUX IMPACTÉS", ln=True)
        if "type_lieu" in city_df.columns:
            counts = city_df["type_lieu"].value_counts()
            for t, v in counts.items():
                self.set_font("Helvetica", "B", 10)
                self.cell(40, 8, safe_text(t))
                self.set_font("Helvetica", "", 10)
                self.cell(0, 8, f"{v} interventions", ln=True)

        self.ln(4)
        self.set_font("Helvetica", "B", 12)
        self.cell(0, 8, "LECTURE TERRITORIALE (ARRONDISSEMENTS / HOTSPOTS)", ln=True)
        self.set_font("Helvetica", "", 10)
        if "arrondissement" in city_df.columns:
            arr = (
                city_df["arrondissement"]
                .fillna("Non renseigné")
                .astype(str)
                .value_counts()
                .head(5)
            )
            for a, n in arr.items():
                self.cell(0, 6, safe_text(f"- {a}: {int(n)} point(s)"), ln=True)
        else:
            self.cell(
                0,
                6,
                safe_text("- Arrondissements non renseignes dans la source."),
                ln=True,
            )
