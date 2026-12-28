from .report_support import (
    COLORS,
    IMPACT_CONSTANTS,
    datetime,
    log_exception,
    pd,
    safe_text,
)


class ReportCover:
    def create_cover(self, city_name, city_df):
        self.add_page()
        self.set_fill_color(*COLORS["light_bg"])
        self.rect(0, 0, 210, 297, "F")
        self.set_fill_color(*COLORS["secondary"])
        self.rect(0, 0, 210, 118, "F")
        self.set_fill_color(*COLORS["secondary_soft"])
        self.rect(0, 86, 210, 32, "F")
        self.set_fill_color(*COLORS["accent"])
        self.rect(0, 116, 210, 2, "F")

        self.set_fill_color(255, 255, 255)
        self.rect(15, 14, 55, 10, "F")
        self.set_xy(15, 16)
        self.set_font(self._font_family, "B", 7)
        self.set_text_color(*COLORS["secondary"])
        self.cell(55, 6, safe_text("RAPPORT INSTITUTIONNEL"), 0, 1, "C")

        self.set_xy(15, 34)
        self.set_font(self._font_family, "B", 22)
        self.set_text_color(255, 255, 255)
        self.multi_cell(180, 10, safe_text("CleanMyMap"), 0, "L")
        self.set_x(15)
        self.set_font(self._font_family, "B", 14)
        self.multi_cell(
            180, 8, safe_text("Rapport annuel de dépollution citoyenne"), 0, "L"
        )
        self.set_x(15)
        self.set_font(self._font_family, "", 11)
        self.set_text_color(231, 237, 246)
        self.multi_cell(
            180, 6, safe_text(f"Périmètre territorial : {city_name}"), 0, "L"
        )

        self.set_fill_color(255, 255, 255)
        self.set_draw_color(*COLORS["border"])
        self.rect(15, 78, 180, 31, "DF")
        self.set_fill_color(*COLORS["accent"])
        self.rect(15, 78, 180, 3, "F")

        try:
            d_min = city_df["date"].min().strftime("%d/%m/%Y")
            d_max = city_df["date"].max().strftime("%d/%m/%Y")
            period_line = f"Période couverte : {d_min} au {d_max}"
        except (AttributeError, TypeError, ValueError) as exc:
            log_exception(
                component="report_generator",
                action="cover_period_range",
                exc=exc,
                message="Unable to compute report period range",
                severity="warning",
            )
            period_line = "Période couverte : non renseignée"

        associations = city_df["association"].dropna().astype(str).str.strip()
        assos = (
            ", ".join([a for a in associations.unique() if a][:6]) or "Non renseigné"
        )
        assos_line = assos if len(assos) <= 96 else assos[:93].rstrip() + "..."

        self.set_xy(20, 84)
        self.set_font(self._font_family, "B", 9)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 5, safe_text(period_line), ln=True, align="L")
        self.set_x(20)
        self.set_font(self._font_family, "", 8.5)
        self.set_text_color(*COLORS["text"])
        self.multi_cell(
            170,
            4.6,
            safe_text(f"Structure porteuse / associations partenaires : {assos_line}"),
            0,
            "L",
        )
        self.set_xy(20, 101.5)
        self.set_font(self._font_family, "", 8.5)
        self.cell(
            0,
            4.6,
            safe_text(f"Date d'édition : {datetime.now().strftime('%Y-%m-%d')}"),
            ln=True,
            align="L",
        )
        self.set_x(20)
        self.cell(
            0,
            4.6,
            safe_text(f"Version du rapport : {self.version}"),
            ln=True,
            align="L",
        )

        clean_series = city_df.get("est_propre")
        if clean_series is None:
            clean_series = pd.Series(False, index=city_df.index)
        else:
            clean_series = clean_series.fillna(False).astype(bool)
        total_megots = int(city_df["megots"].sum())
        total_kg = float(city_df["dechets_kg"].sum())
        total_benevoles = int(
            city_df.get("nb_benevoles", city_df.get("benevoles", 0)).sum()
        )
        total_hours = float((city_df["temps_min"] * city_df["nb_benevoles"]).sum() / 60)
        total_actions = int((~clean_series).sum())
        total_co2 = total_megots * IMPACT_CONSTANTS.get("CO2_PER_MEGOT_KG", 0.014)

        stats = [
            (str(total_actions), "Actions"),
            (f"{total_megots:,}".replace(",", " "), "Mégots"),
            (f"{total_kg:.1f} kg", "Déchets"),
            (str(total_benevoles), "Bénévoles"),
            (f"{total_hours:.1f} h", "Heures"),
            (f"{total_co2:.1f} kg", "CO2e estimé"),
        ]

        self.set_xy(15, 124)
        self.set_font(self._font_family, "B", 10)
        self.set_text_color(*COLORS["secondary"])
        self.cell(180, 6, safe_text("Indicateurs clés consolidés"), 0, 1, "L")
        self.set_x(15)
        self.set_font(self._font_family, "", 8.5)
        self.set_text_color(*COLORS["text_light"])
        self.cell(
            180,
            5,
            safe_text(
                "Lecture rapide pour pilotage territorial et présentation "
                "institutionnelle"
            ),
            0,
            1,
            "L",
        )

        self.set_y(138)
        for i, (value, label) in enumerate(stats):
            col = i % 3
            row = i // 3
            x = 15 + col * 61
            y = 138 + row * 36
            self.set_fill_color(*COLORS["shadow"])
            self.rect(x + 1, y + 1, 57, 29, "F")
            self.set_fill_color(*COLORS["card_bg"])
            self.set_draw_color(*COLORS["border"])
            self.rect(x, y, 57, 29, "DF")
            self.set_fill_color(*COLORS["primary"])
            self.rect(x, y, 57, 3, "F")
            self.set_xy(x + 1.5, y + 5)
            self.set_font(self._font_family, "B", 8)
            self.set_text_color(*COLORS["text_light"])
            self.cell(54, 5, safe_text(label.upper()), 0, 1, "C")
            self.set_x(x + 1.5)
            self.set_font(self._font_family, "B", 14)
            self.set_text_color(*COLORS["secondary"])
            self.cell(54, 9, safe_text(value), 0, 1, "C")
    def create_dynamic_toc(self):
        self.add_page()
        link_id = self.add_link()  # Special link for TOC itself
        self.set_link(link_id)

        self.section_header("SOMMAIRE EXÉCUTIF", "Navigation et structure du rapport")
        self.ln(5)

        for item in self.toc_data:
            if item["title"] == "SOMMAIRE":
                continue

            indent = 15 if item["is_sub"] else 0
            self.set_x(15 + indent)  # Better margin

            font_style = "" if item["is_sub"] else "B"
            font_size = 11 if item["is_sub"] else 13
            color = COLORS["text"] if item["is_sub"] else COLORS["secondary"]

            self.set_font("Helvetica", font_style, font_size)
            self.set_text_color(*color)

            title_w = 160 - indent
            # Use link to make it clickable
            self.cell(
                title_w, 10, safe_text(item["title"]), 0, 0, "L", link=item["link"]
            )

            self.set_text_color(*COLORS["primary"])
            self.cell(0, 10, f"{item['page']}", 0, 1, "R", link=item["link"])

            if not item["is_sub"]:
                self.set_draw_color(*COLORS["border"])
                self.set_line_width(0.1)
                self.line(15, self.get_y(), 195, self.get_y())
            self.ln(1)
