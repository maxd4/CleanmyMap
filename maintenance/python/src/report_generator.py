from .report_annexes import ReportAnnexes
from .report_base import ReportBase
from .report_cover import ReportCover
from .report_decision_blocks import ReportDecisionBlocks
from .report_decision_context import ReportDecisionContext
from .report_decision_overview import ReportDecisionOverview
from .report_decision_rubriques import ReportDecisionRubriques
from .report_performance import ReportPerformance
from .report_summary import ReportSummary
from .report_support import (
    COLORS,
    FPDF,
    IMPACT_CONSTANTS,
    MOJIBAKE_MARKERS,
    OUTPUT_DIR,
    _repair_mojibake,
    datetime,
    log_exception,
    np,
    os,
    pd,
    plt,
    qrcode,
    re,
    safe_text,
)
from .report_web_sections import ReportWebSections


class PDFReport(
    ReportBase,
    ReportCover,
    ReportSummary,
    ReportPerformance,
    ReportWebSections,
    ReportDecisionContext,
    ReportDecisionBlocks,
    ReportDecisionOverview,
    ReportDecisionRubriques,
    ReportAnnexes,
):
    """Public compatibility facade for the territorial PDF report renderer."""

    def generate(
        self, filename="Rapport_Annuel_Depollution_Citoyenne_Paris.pdf", dest="F"
    ):
        """Génération ordonnée avec sommaire dynamique automatisé."""
        work_df = self.full_df.copy()

        # Compatibilité legacy: schema historique -> schema courant
        rename_map = {
            "nbr megots": "megots",
            "kg dechets": "dechets_kg",
            "nom d'association": "association",
            "temps en min": "temps_min",
            "nombre benevoles": "nb_benevoles",
            "adresse precise ou coordo GPS": "adresse",
            "type": "type_lieu",
        }
        for old, new in rename_map.items():
            if old in work_df.columns and new not in work_df.columns:
                work_df = work_df.rename(columns={old: new})

        # Sélection ville
        if "ville" in work_df.columns:
            villes = [
                v for v in work_df["ville"].dropna().astype(str).unique() if v.strip()
            ] or ["Paris"]
        else:
            villes = ["Paris"]
        ville = villes[0]
        if "ville" in work_df.columns:
            city_df = work_df[work_df["ville"] == ville].copy()
        else:
            city_df = work_df.copy()

        # Colonnes textes minimales
        if "adresse" not in city_df.columns and "lieu_complet" in city_df.columns:
            city_df["adresse"] = city_df["lieu_complet"]
        if "adresse" not in city_df.columns:
            city_df["adresse"] = "Lieu inconnu"
        if "lieu_complet" not in city_df.columns:
            city_df["lieu_complet"] = city_df["adresse"]
        if "association" not in city_df.columns:
            city_df["association"] = "Non renseigné"
        else:
            city_df["association"] = (
                city_df["association"].fillna("Non renseigné").astype(str)
            )
        if "type_lieu" not in city_df.columns:
            city_df["type_lieu"] = "Non renseigné"
        else:
            city_df["type_lieu"] = (
                city_df["type_lieu"].fillna("Non renseigné").astype(str)
            )

        # Alias benevoles + colonnes numeriques
        if "nb_benevoles" not in city_df.columns and "benevoles" in city_df.columns:
            city_df["nb_benevoles"] = city_df["benevoles"]
        for col in ["megots", "dechets_kg", "nb_benevoles", "temps_min"]:
            if col not in city_df.columns:
                city_df[col] = 0
            city_df[col] = pd.to_numeric(city_df[col], errors="coerce").fillna(0)
        city_df["nb_benevoles"] = city_df["nb_benevoles"].astype(int)
        city_df["benevoles"] = city_df["nb_benevoles"]

        # Normaliser est_propre en bool
        if "est_propre" in city_df.columns:
            est = city_df["est_propre"]
            if est.dtype == bool:
                city_df["est_propre"] = est.fillna(False)
            else:
                city_df["est_propre"] = (
                    est.astype(str)
                    .str.strip()
                    .str.lower()
                    .isin({"true", "1", "yes", "oui", "vrai", "zone propre"})
                )
        else:
            city_df["est_propre"] = False

        # Dates
        if "date" not in city_df.columns and "action_date" in city_df.columns:
            city_df["date"] = city_df["action_date"]
        if "date" not in city_df.columns:
            city_df["date"] = pd.Timestamp.now()
        city_df["date"] = pd.to_datetime(city_df["date"], errors="coerce")
        city_df = city_df.dropna(subset=["date"])

        if city_df.empty:
            city_df = work_df.copy()
            city_df["date"] = pd.Timestamp.now()
            if "lieu_complet" not in city_df.columns:
                city_df["lieu_complet"] = city_df.get("adresse", "Lieu inconnu")
            for col in ["megots", "dechets_kg", "nb_benevoles", "temps_min"]:
                if col not in city_df.columns:
                    city_df[col] = 0
                city_df[col] = pd.to_numeric(city_df[col], errors="coerce").fillna(0)
            city_df["nb_benevoles"] = city_df["nb_benevoles"].astype(int)
            if "association" not in city_df.columns:
                city_df["association"] = "Non renseigné"
            if "type_lieu" not in city_df.columns:
                city_df["type_lieu"] = "Non renseigné"
            if "est_propre" not in city_df.columns:
                city_df["est_propre"] = False

        # --- PASSE 1 : Collecte des numéros de page réels ---
        dummy = self.__class__(work_df)
        dummy.is_dummy = True
        dummy.map_base_url = self.map_base_url
        dummy.feature_flags = self.feature_flags
        dummy.add_page()  # Placeholder for Cover (P1)
        dummy._add_all_content(ville, city_df)
        self.toc_data = dummy.toc_data

        # --- PASSE 2 : Génération réelle ---
        self.create_cover(ville, city_df)
        self._add_all_content(ville, city_df)

        if dest == "S":
            out = self.output(dest="S")
            return out if isinstance(out, bytes) else out.encode("latin-1", "replace")

        output_path = os.path.join(OUTPUT_DIR, filename)
        self.output(output_path)
        return output_path



__all__ = [
    "COLORS",
    "FPDF",
    "IMPACT_CONSTANTS",
    "MOJIBAKE_MARKERS",
    "OUTPUT_DIR",
    "PDFReport",
    "_repair_mojibake",
    "datetime",
    "log_exception",
    "np",
    "os",
    "pd",
    "plt",
    "qrcode",
    "re",
    "safe_text",
]
