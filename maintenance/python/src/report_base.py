from .report_support import (
    COLORS,
    FPDF,
    datetime,
    os,
    pd,
    re,
    safe_text,
)


class ReportBase(FPDF):
    def __init__(self, df: pd.DataFrame):
        super().__init__()
        self.full_df = df
        self.set_auto_page_break(auto=True, margin=20)
        self.report_date = datetime.now().strftime("%d/%m/%Y")
        self.version = "v1.0"
        self.is_rse = False  # Nouveau mode RSE
        self.map_base_url = os.getenv(
            "CLEANMYMAP_PUBLIC_WEB_URL", "https://cleanmymap.fr"
        ).rstrip("/")
        self.feature_flags = {}
        self.toc_data = []
        self.is_dummy = False
        self.section_links = {}  # Stores link IDs for internal navigation
        self.report_author = os.getenv("CLEANMYMAP_REPORT_AUTHOR", "Equipe CleanMyMap")
        self.report_scope = "Rapport territorial annuel"
        self._font_family = "ReportSans"
        self._unicode_font_enabled = False
        self._configure_fonts()
    def _configure_fonts(self):
        font_dir = r"C:\Windows\Fonts"
        font_files = {
            "": os.path.join(font_dir, "DejaVuSans.ttf"),
            "B": os.path.join(font_dir, "DejaVuSans-Bold.ttf"),
            "I": os.path.join(font_dir, "DejaVuSans-Oblique.ttf"),
            "BI": os.path.join(font_dir, "DejaVuSans-BoldOblique.ttf"),
        }
        try:
            for style, path in font_files.items():
                if os.path.exists(path):
                    self.add_font(self._font_family, style, path, uni=True)
                else:
                    raise FileNotFoundError(path)
            self._unicode_font_enabled = True
        except Exception:
            self._unicode_font_enabled = False
            self._font_family = "Helvetica"
            # fpdf 1.x expects this flag to exist when a built-in font is used.
            self.unifontsubset = False
    def set_font(self, family=None, style="", size=0):
        requested = (family or self._font_family or "Helvetica").lower()
        if requested in {"helvetica", "arial", "reportsans"}:
            family = self._font_family
        return super().set_font(family, style, size)
    def cell(self, *args, **kwargs):
        """Sanitize text payloads before delegating to FPDF."""
        if "txt" in kwargs and isinstance(kwargs["txt"], str):
            kwargs["txt"] = safe_text(kwargs["txt"])
        elif len(args) >= 3 and isinstance(args[2], str):
            args = list(args)
            args[2] = safe_text(args[2])
            args = tuple(args)
        return super().cell(*args, **kwargs)
    def multi_cell(self, *args, **kwargs):
        """Sanitize text payloads and tolerate legacy kwargs."""
        # fpdf<=1.x does not support `ln` for multi_cell
        kwargs.pop("ln", None)
        if "txt" in kwargs and isinstance(kwargs["txt"], str):
            kwargs["txt"] = safe_text(kwargs["txt"])
        elif len(args) >= 3 and isinstance(args[2], str):
            args = list(args)
            args[2] = safe_text(args[2])
            args = tuple(args)
        return super().multi_cell(*args, **kwargs)
    def add_to_toc(self, title, is_sub=False):
        # Create an internal link for this section
        link_id = self.add_link()
        self.section_links[title] = link_id
        self.toc_data.append(
            {"title": title, "page": self.page_no(), "is_sub": is_sub, "link": link_id}
        )
        return link_id
    def header(self):
        if self.page_no() > 1:
            self.set_fill_color(*COLORS["secondary"])
            self.rect(0, 0, 210, 16, "F")
            self.set_draw_color(*COLORS["accent"])
            self.set_line_width(0.7)
            self.line(0, 16, 210, 16)

            self.set_y(4)
            self.set_font(self._font_family, "B", 8)
            self.set_text_color(255, 255, 255)
            self.cell(
                0,
                6,
                safe_text("CLEANMYMAP  |  RAPPORT D'IMPACT TERRITORIAL"),
                0,
                0,
                "L",
            )
            self.set_text_color(235, 239, 247)
            self.cell(
                0,
                6,
                safe_text(f"Généré le {self.report_date}  |  Page {self.page_no()}"),
                0,
                1,
                "R",
            )
            self.ln(7)
    def footer(self):
        self.set_y(-14)
        self.set_draw_color(*COLORS["border"])
        self.set_line_width(0.25)
        self.line(10, self.get_y(), 200, self.get_y())
        self.set_y(-11)
        self.set_font(self._font_family, "", 8)
        self.set_text_color(*COLORS["text_light"])
        self.cell(
            0, 6, safe_text(f"{self.report_scope} · Version {self.version}"), 0, 0, "L"
        )
        self.cell(
            0, 6, safe_text(f"{self.report_author} · {self.page_no()}"), 0, 0, "R"
        )
    def section_header(self, title, subtitle):
        self._ensure_vertical_space(30)
        y = self.get_y()
        self.set_fill_color(*COLORS["card_bg"])
        self.set_draw_color(*COLORS["border"])
        self.rect(10, y, 190, 24, "DF")
        self.set_fill_color(*COLORS["accent"])
        self.rect(10, y, 4, 24, "F")
        self.set_xy(17, y + 3)
        self.set_font(self._font_family, "B", 16)
        self.set_text_color(*COLORS["secondary"])
        self.cell(180, 7, safe_text(title), ln=True)
        self.set_x(17)
        self.set_font(self._font_family, "", 10)
        self.set_text_color(*COLORS["secondary_soft"])
        self.cell(180, 6, safe_text(subtitle), ln=True)
        self.set_y(y + 28)
    def _ensure_vertical_space(self, required_height: float = 30.0):
        if self.get_y() + required_height > 270:
            self.add_page()
    def _series_str(self, df: pd.DataFrame, candidates: list[str]) -> pd.Series:
        for col in candidates:
            if col in df.columns:
                return df[col].fillna("").astype(str).str.strip()
        return pd.Series("", index=df.index, dtype="object")
    def _extract_arrondissement_label(self, value: str) -> str:
        s = str(value).strip().lower()
        if not s:
            return "Non renseigné"
        match = re.search(r"\b([1-9]|1[0-9]|20)(?:e|eme|er)?\b", s)
        if not match:
            return "Non renseigné"
        return f"{match.group(1)}e"
    def _render_kpi_cartouches(self, items: list[tuple[str, str]]):
        if not items:
            return
        count = max(1, min(4, len(items)))
        values = items[:count]
        gap = 3
        width = (190 - (gap * (count - 1))) / count
        height = 20
        self._ensure_vertical_space(height + 6)
        y = self.get_y()
        for idx, (label, value) in enumerate(values):
            x = 10 + idx * (width + gap)
            self.set_fill_color(*COLORS["shadow"])
            self.rect(x + 0.8, y + 0.8, width, height, "F")
            self.set_fill_color(*COLORS["card_bg"])
            self.set_draw_color(*COLORS["border"])
            self.rect(x, y, width, height, "DF")
            self.set_fill_color(*COLORS["primary"])
            self.rect(x, y, width, 2.5, "F")
            self.set_xy(x + 1.6, y + 4)
            self.set_font(self._font_family, "B", 7)
            self.set_text_color(*COLORS["text_light"])
            self.cell(width - 3.2, 4, safe_text(str(label).upper()), 0, 2, "C")
            self.set_x(x + 1.6)
            self.set_font(self._font_family, "B", 13)
            self.set_text_color(*COLORS["secondary"])
            self.cell(width - 3.2, 9, safe_text(str(value)), 0, 1, "C")
        self.set_y(y + height + 3)
    def _render_summary_table(self, title: str, cols, rows: list[tuple[str, str, str]]):
        if not rows:
            return
        estimated_height = 12 + (len(rows) * 8)
        self._ensure_vertical_space(estimated_height + 4)
        self.set_fill_color(*COLORS["secondary_soft"])
        self.set_text_color(255, 255, 255)
        self.set_font(self._font_family, "B", 9)
        self.set_x(10)
        self.cell(190, 7, safe_text(title), 0, 1, "L", True)
        self.ln(0.5)
        self._table_header(cols)
        for idx, row in enumerate(rows):
            self._table_row(row, cols, row_index=idx, truncate=True)
        self.ln(2)
    def _render_decision_block(
        self,
        rubrique: str,
        observations: list[str],
        decisions: list[str],
        kpis: list[tuple[str, str]] | None = None,
        summary_rows: list[tuple[str, str, str]] | None = None,
    ):
        self._ensure_vertical_space(24)
        y = self.get_y()
        self.set_fill_color(*COLORS["shadow"])
        self.rect(11, y + 1, 189, 10, "F")
        self.set_fill_color(*COLORS["secondary"])
        self.set_draw_color(*COLORS["secondary"])
        self.rect(10, y, 190, 10, "DF")
        self.set_fill_color(*COLORS["accent"])
        self.rect(10, y, 3, 10, "F")
        self.set_xy(15, y + 2)
        self.set_font(self._font_family, "B", 10)
        self.set_text_color(255, 255, 255)
        self.cell(182, 6, safe_text(rubrique), 0, 1, "L")
        self.set_y(y + 13)

        if kpis:
            self._render_kpi_cartouches(kpis)
        self._render_insight_box("Constats clés", observations)
        self._render_insight_box("Orientations recommandées", decisions)
        if summary_rows:
            cols = [
                ("Indicateur", 74, "L"),
                ("Valeur", 38, "C"),
                ("Lecture", 78, "L"),
            ]
            self._render_summary_table(
                "Tableau de synthèse par rubrique", cols, summary_rows
            )
        self.ln(2)
    def _render_insight_box(self, title: str, lines: list[str]):
        height = 13 + max(1, len(lines)) * 5.5
        self._ensure_vertical_space(height + 4)
        y = self.get_y()
        self.set_fill_color(*COLORS["shadow"])
        self.rect(11, y + 1, 189, height, "F")
        self.set_fill_color(*COLORS["card_bg"])
        self.set_draw_color(*COLORS["border"])
        self.rect(10, y, 190, height, "DF")
        self.set_fill_color(*COLORS["primary_dark"])
        self.rect(10, y, 4, height, "F")
        self.set_xy(17, y + 3)
        self.set_font(self._font_family, "B", 10)
        self.set_text_color(*COLORS["secondary"])
        self.cell(0, 5, safe_text(title), ln=True)
        self.set_font(self._font_family, "", 9)
        self.set_text_color(*COLORS["text"])
        for line in lines:
            self.set_x(19)
            self.multi_cell(180, 5, safe_text(f"- {line}"))
        self.ln(2)
    def _table_header(self, cols):
        self.set_font(self._font_family, "B", 9)
        self.set_fill_color(*COLORS["secondary"])
        self.set_draw_color(*COLORS["secondary"])
        self.set_line_width(0.25)
        self.set_text_color(255, 255, 255)
        for title, width, align in cols:
            self.cell(width, 8.5, safe_text(title), 1, 0, align, True)
        self.ln()
        self.set_draw_color(*COLORS["accent"])
        self.set_line_width(0.45)
        self.line(10, self.get_y(), 200, self.get_y())
        self.set_draw_color(*COLORS["border"])
        self.set_line_width(0.15)
    def _table_row(self, values, cols, row_index=0, truncate=False):
        fill = row_index % 2 == 0
        self.set_fill_color(*COLORS["zebra"] if fill else COLORS["white"])
        self.set_draw_color(*COLORS["border"])
        self.set_text_color(*COLORS["text"])
        self.set_font(self._font_family, "", 9)
        for value, (_, width, align) in zip(values, cols, strict=False):
            text = str(value)
            if truncate:
                max_chars = max(8, int(width / 1.85))
                if len(text) > max_chars:
                    text = text[: max_chars - 1].rstrip() + "…"
            self.cell(width, 7.5, safe_text(text), 1, 0, align, fill)
        self.ln()
    def _compute_web_rubrique_metrics(self, city_df: pd.DataFrame) -> dict:
        record_type_col = (
            city_df.get("record_type", pd.Series(index=city_df.index, dtype="object"))
            .fillna("")
            .astype(str)
            .str.lower()
        )
        source_col = (
            city_df.get("source", pd.Series(index=city_df.index, dtype="object"))
            .fillna("")
            .astype(str)
            .str.lower()
        )
        type_lieu_col = (
            city_df.get("type_lieu", pd.Series(index=city_df.index, dtype="object"))
            .fillna("")
            .astype(str)
            .str.lower()
        )
        clean_col = (
            city_df.get("est_propre", pd.Series(False, index=city_df.index))
            .fillna(False)
            .astype(bool)
        )

        clean_places_count = int(((record_type_col == "clean_place") | clean_col).sum())
        spots_count = int(
            (
                (record_type_col == "spot")
                | (type_lieu_col.str.contains("spot", na=False))
            ).sum()
        )
        spots_source_count = int(source_col.str.contains("spot", na=False).sum())
        community_source_count = int(
            source_col.str.contains("community", na=False).sum()
        )

        geometry_cols = [
            "geometry_geojson",
            "manual_drawing_geojson",
            "manual_drawing_coordinates_json",
        ]
        drawing_count = 0
        for col in geometry_cols:
            if col in city_df.columns:
                drawing_count = max(
                    drawing_count,
                    int(city_df[col].fillna("").astype(str).str.strip().ne("").sum()),
                )
        if "geometry_kind" in city_df.columns:
            drawing_count = max(
                drawing_count,
                int(
                    city_df["geometry_kind"]
                    .fillna("")
                    .astype(str)
                    .str.strip()
                    .str.lower()
                    .isin({"polyline", "polygon"})
                    .sum()
                ),
            )
        if "manual_drawing_kind" in city_df.columns:
            drawing_count = max(
                drawing_count,
                int(
                    city_df["manual_drawing_kind"]
                    .fillna("")
                    .astype(str)
                    .str.strip()
                    .str.lower()
                    .isin({"polyline", "polygon"})
                    .sum()
                ),
            )

        active_spots_count = None
        upcoming_events_count = None
        upcoming_rsvp_yes = None
        db_note = None
        if not self.is_dummy:
            try:
                from src.database import (
                    get_active_spots,
                    get_community_events,
                    get_event_rsvp_summary,
                )

                active_spots = get_active_spots()
                upcoming_events = get_community_events(limit=200, past=False)
                active_spots_count = len(active_spots)
                upcoming_events_count = len(upcoming_events)
                upcoming_rsvp_yes = int(
                    sum(
                        int(get_event_rsvp_summary(evt["id"]).get("yes", 0))
                        for evt in upcoming_events
                        if evt.get("id")
                    )
                )
            except Exception as exc:
                db_note = (
                    f"Données community/spot sqlite indisponibles "
                    f"({type(exc).__name__})."
                )

        return {
            "clean_places_count": clean_places_count,
            "spots_count": spots_count,
            "spots_source_count": spots_source_count,
            "community_source_count": community_source_count,
            "drawing_count": drawing_count,
            "active_spots_count": active_spots_count,
            "upcoming_events_count": upcoming_events_count,
            "upcoming_rsvp_yes": upcoming_rsvp_yes,
            "db_note": db_note,
        }
    def _add_core_sections(self, ville, city_df):
        self.create_dynamic_toc()
        self.create_executive_summary(city_df)
        self.create_economic_vision(city_df)
        self.create_methodology(city_df)
        self.create_governance_block(city_df)
        self.create_product_updates(city_df)
        self.create_performance_analysis(ville, city_df)
        self.create_trends_analysis(ville, city_df)
        self.create_spatial_analysis(ville, city_df)
        self.create_waste_typology(city_df)
        self.create_prioritization(city_df)
        self.create_volunteer_analysis(city_df)
        self.create_web_rubriques_summary(city_df)
    def _add_thematic_sections(self, city_df):
        self.create_rubrique_decision_chapters(city_df)
        self.create_gamification_section()
        self.create_partners_summary()
        if self.is_rse:
            self.create_rse_metrics(city_df)
        self.create_guide_summary()
        self.create_impact_infographic(city_df)
        self.create_action_plan(city_df)
    def _add_annex_sections(self, city_df):
        self.create_annex_separator()
        self.create_detailed_registry(city_df)
        self.create_technical_annex()
        self.create_glossary()
    def _add_all_content(self, ville, city_df):
        self._add_core_sections(ville, city_df)
        self._add_thematic_sections(city_df)
        self._add_annex_sections(city_df)
