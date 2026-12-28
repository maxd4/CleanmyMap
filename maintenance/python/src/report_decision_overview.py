class ReportDecisionOverview:
    def _render_decision_overview_blocks(self, context):
        actions_total = context["actions_total"]
        total_hours = context["total_hours"]
        traces_count = context["traces_count"]
        completeness_score = context["completeness_score"]
        coherence_score = context["coherence_score"]
        geoloc_rate = context["geoloc_rate"]
        volume_period = context["volume_period"]
        volume_prev_period = context["volume_prev_period"]
        recurrence_score = context["recurrence_score"]
        trend_pct = context["trend_pct"]
        unique_volunteers = context["unique_volunteers"]
        geo_coverage_ratio = context["geo_coverage_ratio"]
        top_areas = context["top_areas"]
        moderation_conversion = context["moderation_conversion"]
        kg_series = context["kg_series"]
        freshness_days = context["freshness_days"]
        moderation_delay_days = context["moderation_delay_days"]
        megots_series = context["megots_series"]
        pending_mask = context["pending_mask"]
        approved_mask = context["approved_mask"]
        rejected_mask = context["rejected_mask"]
        benevoles_series = context["benevoles_series"]
        est_distance_km = context["est_distance_km"]
        recycled_kg = context["recycled_kg"]
        recyclable_index = context["recyclable_index"]
        points_count = context["points_count"]
        polyline_count = context["polyline_count"]
        polygon_count = context["polygon_count"]
        spatial_coverage_indicator = context["spatial_coverage_indicator"]
        top_route_labels = context["top_route_labels"]
        spot_mask = context["spot_mask"]
        clean_place_mask = context["clean_place_mask"]
        record_type_series = context["record_type_series"]
        weather_window_rate = context["weather_window_rate"]
        weather_security_reco = context["weather_security_reco"]
        compare_rank_labels = context["compare_rank_labels"]
        climate_water_l = context["climate_water_l"]
        climate_co2_kg = context["climate_co2_kg"]
        climate_6m_actions = context["climate_6m_actions"]
        climate_6m_kg = context["climate_6m_kg"]
        climate_6m_megots = context["climate_6m_megots"]
        climate_12m_actions = context["climate_12m_actions"]
        climate_12m_kg = context["climate_12m_kg"]
        climate_12m_megots = context["climate_12m_megots"]
        compare_table = context["compare_table"]
        events_created = context["events_created"]
        events_upcoming = context["events_upcoming"]
        events_past = context["events_past"]
        rsvp_yes = context["rsvp_yes"]
        rsvp_maybe = context["rsvp_maybe"]
        rsvp_no = context["rsvp_no"]
        participation_rate = context["participation_rate"]
        leaderboard_txt = context["leaderboard_txt"]
        progression_badges = context["progression_badges"]
        partner_like_count = context["partner_like_count"]
        actor_type_txt = context["actor_type_txt"]
        actor_zones_txt = context["actor_zones_txt"]
        badge_confirmed = context["badge_confirmed"]
        next_badge_count = context["next_badge_count"]
        badge_expert = context["badge_expert"]
        self._render_decision_block(
            "Bloc Pilotage (dashboard/reports/admin/elus)",
            [
                (
                    "KPI coeur: "
                    f"actions={actions_total}, kg={kg_series.sum():.1f}, "
                        f"megots={int(megots_series.sum())}, "
                    f"benevoles={max(unique_volunteers, int(benevoles_series.sum()))}, "
                        f"heures={total_hours:.1f}, "
                    f"geocouverture={geo_coverage_ratio * 100:.1f}%, "
                        f"traces={traces_count}."
                ),
                (
                    "Qualité de données: "
                    f"complétude={completeness_score:.1f}%, "
                        f"coherence={coherence_score:.1f}%, "
                    f"""fraîcheur_mediane={(
                            f'{freshness_days:.0f} j'
                            if freshness_days is not None
                            else 'n/a'
                        )}, """
                    f"taux_geolocalisation={geoloc_rate:.1f}%."
                ),
                (
                    "Moderation: "
                    f"pending={int(pending_mask.sum())} -> "
                        f"approved={int(approved_mask.sum())} "
                        f"/ rejected={int(rejected_mask.sum())}, "
                    f"""delai_moyen={(
                            f'{moderation_delay_days:.1f} j'
                            if moderation_delay_days is not None
                            else 'n/a'
                        )}, """
                    f"volume_periode={volume_period} (prev={volume_prev_period})."
                ),
                (
                    "Vue elus: "
                    f"""top_zones={(
                            ', '.join(top_areas)
                            if top_areas
                            else 'non renseignees'
                        )}, """
                    f"score_recurrence={recurrence_score:.1f}, "
                        f"tendance_vs_periode_precedente={trend_pct:+.1f}%."
                ),
            ],
            [
                (
                    "Prioriser les moyens sur les zones a recurrence élevée et "
                    "suivre la tendance sur des périodes glissantes de 30 "
                    "jours."
                ),
                (
                    "Industrialiser la data-quality (contrôles automatiques de "
                    "complétude/coherence/fraîcheur) avant publication aux "
                    "elus."
                ),
                (
                    f"Piloter le funnel de moderation avec un objectif de "
                    f"conversion > {max(moderation_conversion, 80.0):.0f}% et "
                    f"delai moyen < 3 jours."
                ),
            ],
            kpis=[
                ("Actions", str(actions_total)),
                ("Qualité", f"{completeness_score:.0f}%"),
                ("Géoloc", f"{geoloc_rate:.0f}%"),
                ("Moderation", f"{moderation_conversion:.0f}%"),
            ],
            summary_rows=[
                (
                    "KPI coeur",
                    f"{kg_series.sum():.1f} kg / {int(megots_series.sum())} mgt",
                    (
                        f"{total_hours:.1f} h ; "
                        f"{max(unique_volunteers, int(benevoles_series.sum()))} ben"
                    ),
                ),
                (
                    "Qualité données",
                    f"C {completeness_score:.1f}% | Co {coherence_score:.1f}%",
                    (
                        f"Fraicheur "
                        f"""{(
                            f'{freshness_days:.0f} j'
                            if freshness_days is not None
                            else 'n/a'
                        )}"""
                    ),
                ),
                (
                    "Moderation",
                    (
                        f"{int(pending_mask.sum())} -> "
                        f"{int(approved_mask.sum())}/{int(rejected_mask.sum())}"
                    ),
                    f"""Delai {(
                            f'{moderation_delay_days:.1f} j'
                            if moderation_delay_days is not None
                            else 'n/a'
                        )}""",
                ),
                (
                    "Vue elus",
                    f"Récurrence {recurrence_score:.1f}",
                    f"Tendance {trend_pct:+.1f}%",
                ),
            ],
        )
        self._render_decision_block(
            "Bloc Terrain (new/map/history/route/recycling/trash-spotter)",
            [
                (
                    "Traçabilité opérationnelle: "
                    f"action={int((record_type_series == 'action').sum())}, "
                    f"spot={int(spot_mask.sum())}, "
                        f"clean_place={int(clean_place_mask.sum())}, "
                    f"conversion_modérée={moderation_conversion:.1f}%."
                ),
                (
                    "Itineraire: "
                    f"circuit "
                        f"""recommande={(
                            ', '.join(top_route_labels)
                            if top_route_labels
                            else 'a definir'
                        )}, """
                    f"distance_estimee={est_distance_km:.1f} "
                        f"km, hotspots={len(top_route_labels)}."
                ),
                (
                    "Recyclage: "
                    f"flux triés={recycled_kg:.1f} kg, "
                        f"indice_tri_propre={recyclable_index:.1f}%, "
                    f"volume exploitable={kg_series.sum():.1f} kg."
                ),
                (
                    "Cartographie avancee: "
                    f"points={points_count}, polylines={polyline_count}, "
                        f"polygones={polygon_count}, "
                    f"couverture_spatiale={spatial_coverage_indicator:.1f}%."
                ),
            ],
            [
                (
                    "Transformer chaque campagne en parcours terrain operable "
                    "(etapes, distance, hotspots) pour reduire le temps "
                    "improductif."
                ),
                (
                    "Relier trash-spotter et moderation pour accelerer la "
                    "conversion des signalements en actions planifiees."
                ),
                (
                    "Structurer le suivi recyclage pour valoriser les flux "
                    "tries et le volume reellement exploitable."
                ),
            ],
            kpis=[
                ("Spots", str(int(spot_mask.sum()))),
                ("Clean place", str(int(clean_place_mask.sum()))),
                ("Distance", f"{est_distance_km:.1f} km"),
                ("Couverture", f"{spatial_coverage_indicator:.0f}%"),
            ],
            summary_rows=[
                (
                    "Traçabilité",
                    (
                        f"a:{int((record_type_series == 'action').sum())} "
                        f"s:{int(spot_mask.sum())} c:{int(clean_place_mask.sum())}"
                    ),
                    f"Conversion {moderation_conversion:.1f}%",
                ),
                (
                    "Itineraire",
                    f"{len(top_route_labels)} etapes",
                    f"Hotspots {len(top_route_labels)} ; {est_distance_km:.1f} km",
                ),
                (
                    "Recyclage",
                    f"{recycled_kg:.1f} kg tries",
                    f"Indice {recyclable_index:.1f}% ; volume {kg_series.sum():.1f} kg",
                ),
                (
                    "Cartographie",
                    f"{points_count}/{polyline_count}/{polygon_count}",
                    "Points / polylines / polygones",
                ),
            ],
        )
        self._render_decision_block(
            "Bloc Analyse contexte (climate/weather/compare)",
            [
                (
                    "Climate: impacts estimes="
                    f"eau_protegee~{climate_water_l:,} L, "
                        f"CO2e_evite~{climate_co2_kg:.1f} kg; "
                    f"serie_6_mois(actions={climate_6m_actions}, "
                        f"kg={climate_6m_kg:.1f}, megots={climate_6m_megots}) ; "
                    f"serie_12_mois(actions={climate_12m_actions}, "
                        f"kg={climate_12m_kg:.1f}, megots={climate_12m_megots})."
                ).replace(",", " "),
                (
                    "Weather: conditions_fenetre_operationnelle="
                    f"{weather_window_rate:.1f}% ; "
                        f"recommandation_securite={weather_security_reco}"
                ),
                (
                    "Compare: benchmark inter-zones="
                    f"""{(
                            ' | '.join(compare_rank_labels)
                            if compare_rank_labels
                            else 'données insuffisantes'
                        )}."""
                ),
            ],
            [
                (
                    "Publier une serie glissante 6/12 mois pour relier "
                    "volumetrie terrain et impacts climatiques estimes."
                ),
                (
                    "Operer en mode securite: GO/NO-GO meteo, check EPI et "
                    "adaptation du parcours selon conditions."
                ),
                (
                    "Utiliser le classement inter-zones (actions, kg, megots, "
                    "kg/action) pour arbitrer les priorites hebdomadaires."
                ),
            ],
            kpis=[
                ("Eau protegee", f"{climate_water_l:,} L".replace(",", " ")),
                ("CO2e evite", f"{climate_co2_kg:.1f} kg"),
                ("Fenetre meteo", f"{weather_window_rate:.1f}%"),
                ("Zones comparees", str(len(compare_table))),
            ],
            summary_rows=[
                (
                    "Climate 6 mois",
                    f"{climate_6m_actions} act.",
                    f"{climate_6m_kg:.1f} kg ; {climate_6m_megots} mgt",
                ),
                (
                    "Climate 12 mois",
                    f"{climate_12m_actions} act.",
                    f"{climate_12m_kg:.1f} kg ; {climate_12m_megots} mgt",
                ),
                (
                    "Weather",
                    f"Fenetre {weather_window_rate:.1f}%",
                    weather_security_reco,
                ),
                (
                    "Compare",
                    f"{len(compare_table)} zones",
                    compare_rank_labels[0]
                    if compare_rank_labels
                    else "données insuffisantes",
                ),
            ],
        )
        self._render_decision_block(
            "Bloc Communauté (community/gamification/actors)",
            [
                (
                    "Events: "
                    f"créés={events_created}, "
                        f"a_venir={events_upcoming}, passés={events_past}, "
                    f"RSVP yes/maybe/no={rsvp_yes}/{rsvp_maybe}/{rsvp_no}, "
                    f"taux_participation={participation_rate:.1f}%."
                ),
                (
                    "Gamification: "
                    f"leaderboard={leaderboard_txt}; "
                        f"paliers_badges={progression_badges}."
                ),
                (
                    "Actors: "
                    f"partenaires_actifs={partner_like_count}, "
                        f"contribution_par_type={actor_type_txt}, "
                    f"zones_d_engagement={actor_zones_txt}."
                ),
            ],
            [
                (
                    "Caler le calendrier community sur les zones a plus fort "
                    "potentiel de participation RSVP."
                ),
                (
                    "Activer des paliers de progression visibles pour "
                    "augmenter retention et fréquence de contribution."
                ),
                (
                    "Suivre la contribution par type d'acteur pour equilibrer "
                    "l'effort associations/citoyens/partenaires."
                ),
            ],
            kpis=[
                ("Events", str(events_created)),
                ("Participation", f"{participation_rate:.1f}%"),
                ("Partenaires", str(partner_like_count)),
                ("Badges 5+", str(badge_confirmed)),
            ],
            summary_rows=[
                (
                    "Events",
                    f"{events_created}/{events_upcoming}/{events_past}",
                    "Crees / a venir / passes",
                ),
                (
                    "RSVP",
                    f"{rsvp_yes}/{rsvp_maybe}/{rsvp_no}",
                    f"Taux yes {participation_rate:.1f}%",
                ),
                (
                    "Gamification",
                    f"3+:{next_badge_count} 5+:{badge_confirmed} 10+:{badge_expert}",
                    leaderboard_txt,
                ),
                (
                    "Actors",
                    actor_type_txt,
                    actor_zones_txt,
                ),
            ],
        )
