class ReportDecisionBlocks:
    def create_rubrique_decision_chapters(self, city_df):
        self.add_page()
        link = self.add_to_toc("8ter) Blocs décisionnels par rubrique", is_sub=False)
        self.set_link(link)
        self.section_header(
            "8ter. BLOCS DÉCISIONNELS PAR RUBRIQUE",
            (
                "Traduction opérationnelle des rubriques web (1 rubrique = "
                "1 bloc decisionnel)"
            ),
        )
        context = self._build_rubrique_decision_context(city_df)
        self._render_decision_overview_blocks(context)
        self._render_decision_rubrique_blocks(context)
