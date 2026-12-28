class ReportDecisionRubriques:
    def _render_decision_rubrique_blocks(self, context):
        records = context["records"]
        top_areas = context["top_areas"]
        kg_series = context["kg_series"]
        top_route_labels = context["top_route_labels"]
        lat_series = context["lat_series"]
        lon_series = context["lon_series"]
        by_area = context["by_area"]
        community_metrics = context["community_metrics"]
        badge_confirmed = context["badge_confirmed"]
        badge_expert = context["badge_expert"]
        actor_counts = context["actor_counts"]
        top_actors = context["top_actors"]
        partner_like_count = context["partner_like_count"]
        top_associations = context["top_associations"]
        spot_mask = context["spot_mask"]
        clean_place_mask = context["clean_place_mask"]
        pending_mask = context["pending_mask"]
        approved_mask = context["approved_mask"]
        self._render_decision_block(
            "Rubrique elus (collectivités)",
            [
                f"{len(records)} action(s) analysée(s) sur la periode.",
                (
                    f"Zones les plus sollicitees: "
                    f"""{(
                            ', '.join(top_areas)
                            if top_areas
                            else 'non renseignees'
                        )}."""
                ),
                f"Volume total collecte: {kg_series.sum():.1f} kg.",
            ],
            [
                (
                    "Concentrer les prochains moyens municipaux sur les 3 "
                    "zones prioritaires."
                ),
                (
                    "Suivre mensuellement le ratio actions/zone pour mesurer "
                    "la recurrence."
                ),
            ],
        )
        self._render_decision_block(
            "Rubrique route (itineraires terrain)",
            [
                (
                    f"Points geolocalises exploitables: "
                    f"{int(((lat_series.notna()) & (lon_series.notna())).sum())}."
                ),
                (
                    f"Étapes conseillées: "
                    f"""{(
                            ', '.join(top_route_labels)
                            if top_route_labels
                            else 'données géographiques insuffisantes'
                        )}."""
                ),
            ],
            [
                (
                    "Construire les prochaines missions autour de 3 a 5 etapes "
                    "geolocalisees."
                ),
                (
                    "Prioriser les zones a fort score (kg + megots) pour "
                    "maximiser l'impact."
                ),
            ],
        )
        self._render_decision_block(
            "Rubrique weather (meteo terrain)",
            [
                "La planification meteo est un prerequis securite avant sortie.",
                (
                    "Le module web depend d'une API meteo externe "
                    "(verification en temps réel conseillee)."
                ),
            ],
            [
                "Valider la fenetre meteo H-24 et H-2 avant chaque intervention.",
                "Ajuster durée, matériel et taille d'equipe selon pluie/vent/chaleur.",
            ],
        )
        self._render_decision_block(
            "Rubrique compare (benchmark territorial)",
            [
                f"Comparaison disponible sur {len(by_area)} zone(s).",
                (
                    f"Top zones comparees: "
                    f"{', '.join(top_areas) if top_areas else 'non disponible'}."
                ),
            ],
            [
                (
                    "Utiliser le benchmark pour affecter les equipes aux zones "
                    "les moins performantes."
                ),
                "Suivre l'evolution kg/action par zone pour arbitrer les priorites.",
            ],
        )
        self._render_decision_block(
            "Rubrique community (rassemblements)",
            [
                (
                    f"Signal community source: "
                    f"{community_metrics['community_source_count']} "
                    f"enregistrement(s)."
                ),
                (
                    f"événements à venir: "
                    f"""{(
                            community_metrics['upcoming_events_count']
                            if community_metrics['upcoming_events_count'] is not None
                            else 'n/a'
                        )}."""
                ),
                (
                    f"RSVP oui cumules: "
                    f"""{(
                            community_metrics['upcoming_rsvp_yes']
                            if community_metrics['upcoming_rsvp_yes'] is not None
                            else 'n/a'
                        )}."""
                ),
            ],
            [
                (
                    "Programmer les actions de terrain autour des événements a "
                    "plus fort RSVP."
                ),
                (
                    "Relancer la mobilisation sur les zones a forte recurrence "
                    "la semaine precedente."
                ),
            ],
        )
        self._render_decision_block(
            "Rubrique gamification (classement)",
            [
                f"Contributeurs identifies: {len(actor_counts)}.",
                (
                    f"Badges confirmes: {badge_confirmed} | badges experts: "
                    f"{badge_expert}."
                ),
                (
                    f"Top contributeurs: "
                    f"""{(
                            ', '.join(top_actors)
                            if top_actors
                            else 'anonymes/non renseignes'
                        )}."""
                ),
            ],
            [
                (
                    "Valoriser publiquement les contributeurs recurrents pour "
                    "soutenir la retention."
                ),
                "Fixer un objectif de progression badge par campagne locale.",
            ],
        )
        self._render_decision_block(
            "Rubrique actors (partenaires)",
            [
                f"Partenaires identifies via typologie: {partner_like_count}.",
                (
                    f"Associations les plus actives: "
                    f"""{(
                            ', '.join(top_associations)
                            if top_associations
                            else 'non renseignees'
                        )}."""
                ),
            ],
            [
                (
                    "Animer un comite mensuel associations/collectivités sur "
                    "indicateurs partages."
                ),
                "Prioriser les partenariats sur les zones de récidive forte.",
            ],
        )
        self._render_decision_block(
            "Rubrique trash-spotter (spots / clean_place)",
            [
                (
                    f"Spots detectes: {int(spot_mask.sum())} | lieux propres: "
                    f"{int(clean_place_mask.sum())}."
                ),
                (
                    f"Statuts en attente: {int(pending_mask.sum())} | valides: "
                    f"{int(approved_mask.sum())}."
                ),
                (
                    f"Traces cartographiques (zones dessinees): "
                    f"{community_metrics['drawing_count']}."
                ),
            ],
            [
                (
                    "Accelerer la moderation des signalements en attente pour "
                    "fiabiliser la carte."
                ),
                (
                    "Utiliser les traces geographiques pour piloter la "
                    "recurrence par micro-zone."
                ),
            ],
        )
