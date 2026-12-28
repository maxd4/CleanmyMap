from .report_support import (
    datetime,
    np,
    pd,
)


class ReportDecisionContext:
    def _build_rubrique_decision_context(self, city_df):
        records = city_df.copy()
        location_series = self._series_str(
            records, ["lieu_complet", "location_label", "adresse"]
        )
        area_series = location_series.apply(self._extract_arrondissement_label)
        source_series = self._series_str(records, ["source"]).str.lower()
        type_series = self._series_str(records, ["type_lieu", "type"]).str.lower()
        record_type_series = self._series_str(records, ["record_type"]).str.lower()
        status_series = self._series_str(records, ["status"]).str.lower()
        actor_series = self._series_str(
            records, ["actor_name", "nom", "created_by_clerk_id"]
        )
        association_series = self._series_str(records, ["association"])
        lat_series = pd.to_numeric(
            records.get(
                "latitude", records.get("lat", pd.Series(np.nan, index=records.index))
            ),
            errors="coerce",
        )
        lon_series = pd.to_numeric(
            records.get(
                "longitude", records.get("lon", pd.Series(np.nan, index=records.index))
            ),
            errors="coerce",
        )
        def _numeric_series(*columns: str) -> pd.Series:
            for column in columns:
                if column in records.columns:
                    return pd.to_numeric(records[column], errors="coerce").fillna(0)
            return pd.Series(0.0, index=records.index, dtype="float64")
        kg_series = _numeric_series("dechets_kg")
        megots_series = _numeric_series("megots")
        benevoles_series = _numeric_series("nb_benevoles", "benevoles")
        temps_series = _numeric_series("temps_min")
        date_candidates = [
            "created_at",
            "submitted_at",
            "updated_at",
            "approved_at",
            "date",
        ]
        date_series = pd.Series(pd.NaT, index=records.index, dtype="datetime64[ns]")
        for col in date_candidates:
            if col in records.columns:
                parsed = pd.to_datetime(records[col], errors="coerce")
                date_series = date_series.where(date_series.notna(), parsed)
        if date_series.notna().any():
            now_date = datetime.now()
            age_days = (now_date - date_series).dt.days
            freshness_days = (
                float(age_days.median()) if age_days.notna().any() else None
            )
        else:
            freshness_days = None
        records_with_metrics = records.assign(
            __area=area_series,
            dechets_kg=kg_series,
            megots=megots_series,
        )
        by_area = records_with_metrics.groupby("__area").agg(
            actions=("__area", "size"),
            kg=("dechets_kg", "sum"),
            megots=("megots", "sum"),
        )
        by_area = by_area.sort_values(["actions", "kg"], ascending=False)
        top_areas = [idx for idx in by_area.head(3).index.tolist() if idx]
        route_candidates = records[(lat_series.notna()) & (lon_series.notna())].copy()
        if not route_candidates.empty:
            route_candidates["route_score"] = (
                kg_series[(lat_series.notna()) & (lon_series.notna())] * 10
                + megots_series[(lat_series.notna()) & (lon_series.notna())] * 0.05
            )
            route_top = route_candidates.sort_values("route_score", ascending=False)
            top_route_labels = (
                route_top.get(
                    "lieu_complet",
                    route_top.get("location_label", pd.Series(dtype=str)),
                )
                .fillna("")
                .astype(str)
                .head(3)
                .tolist()
            )
        else:
            top_route_labels = []
        community_metrics = self._compute_web_rubrique_metrics(records)
        spot_mask = (record_type_series == "spot") | type_series.str.contains(
            "spot", na=False
        )
        clean_place_mask = (
            record_type_series == "clean_place"
        ) | type_series.str.contains("clean", na=False)
        pending_mask = status_series.isin({"pending", "new"})
        approved_mask = status_series.isin({"approved", "validated", "cleaned"})
        rejected_mask = status_series.isin({"rejected", "refused", "dismissed"})
        geoloc_mask = (lat_series.notna()) & (lon_series.notna())
        actions_total = len(records)
        total_hours = float(((temps_series * benevoles_series) / 60.0).sum())
        unique_volunteers = int(actor_series[actor_series != ""].nunique())
        geo_coverage_ratio = (
            float(by_area.index.nunique() / 20.0) if len(by_area.index) else 0.0
        )
        geoloc_rate = float(geoloc_mask.mean() * 100.0) if len(records) else 0.0
        traces_count = int(community_metrics["drawing_count"])
        completeness_cols = [
            "date",
            "lieu_complet",
            "dechets_kg",
            "megots",
            "nb_benevoles",
            "temps_min",
        ]
        available_completeness_cols = [
            c for c in completeness_cols if c in records.columns
        ]
        if available_completeness_cols and len(records):
            completeness_score = float(
                records[available_completeness_cols].notna().mean().mean() * 100.0
            )
        else:
            completeness_score = 0.0
        coherent_rows = (
            (kg_series >= 0)
            & (megots_series >= 0)
            & (benevoles_series >= 0)
            & (temps_series >= 0)
        )
        coherence_score = float(coherent_rows.mean() * 100.0) if len(records) else 0.0
        moderation_total = int((pending_mask | approved_mask | rejected_mask).sum())
        moderated_done = int((approved_mask | rejected_mask).sum())
        moderation_conversion = (
            (moderated_done / moderation_total * 100.0) if moderation_total else 0.0
        )
        moderation_delay_days = None
        created_candidates = ["created_at", "submitted_at", "date"]
        done_candidates = ["approved_at", "reviewed_at", "updated_at"]
        created_series = pd.Series(pd.NaT, index=records.index, dtype="datetime64[ns]")
        done_series = pd.Series(pd.NaT, index=records.index, dtype="datetime64[ns]")
        for col in created_candidates:
            if col in records.columns:
                created_series = created_series.where(
                    created_series.notna(),
                    pd.to_datetime(records[col], errors="coerce"),
                )
        for col in done_candidates:
            if col in records.columns:
                done_series = done_series.where(
                    done_series.notna(), pd.to_datetime(records[col], errors="coerce")
                )
        delay_days = (done_series - created_series).dt.total_seconds() / 86400.0
        if delay_days.notna().any():
            moderation_delay_days = (
                float(delay_days[delay_days >= 0].mean())
                if (delay_days >= 0).any()
                else None
            )
        if date_series.notna().any():
            latest_date = date_series.max()
            period_start = latest_date - pd.Timedelta(days=29)
            prev_start = latest_date - pd.Timedelta(days=59)
            period_mask = date_series.between(
                period_start, latest_date, inclusive="both"
            )
            prev_mask = date_series.between(
                prev_start, period_start - pd.Timedelta(days=1), inclusive="both"
            )
            volume_period = int(period_mask.sum())
            volume_prev_period = int(prev_mask.sum())
            trend_pct = (
                (volume_period - volume_prev_period) / max(volume_prev_period, 1)
            ) * 100.0
        else:
            volume_period = actions_total
            volume_prev_period = 0
            trend_pct = 0.0
        recurrence_score = (
            float(by_area["actions"].head(3).mean()) if not by_area.empty else 0.0
        )
        route_steps = route_candidates.copy()
        if not route_steps.empty:
            route_steps = (
                route_steps.sort_values("route_score", ascending=False).head(5).copy()
            )
            route_steps["lat"] = pd.to_numeric(
                route_steps.get("latitude", route_steps.get("lat")), errors="coerce"
            )
            route_steps["lon"] = pd.to_numeric(
                route_steps.get("longitude", route_steps.get("lon")), errors="coerce"
            )
            route_steps = route_steps.dropna(subset=["lat", "lon"])
            if len(route_steps) >= 2:
                coords = route_steps[["lat", "lon"]].to_numpy(dtype=float)
                deltas = np.diff(coords, axis=0)
                # Approximation locale: 1 deg ~111 km
                est_distance_km = float(
                    np.sqrt(
                        (deltas[:, 0] * 111.0) ** 2 + (deltas[:, 1] * 78.0) ** 2
                    ).sum()
                )
            else:
                est_distance_km = 0.0
        else:
            est_distance_km = 0.0
        recycled_cols = [
            c
            for c in ["recyclable_kg", "kg_recyclable", "dechets_recycles_kg"]
            if c in records.columns
        ]
        if recycled_cols:
            recycled_kg = float(
                sum(
                    pd.to_numeric(records[c], errors="coerce").fillna(0).sum()
                    for c in recycled_cols
                )
            )
            recyclable_index = (recycled_kg / max(float(kg_series.sum()), 1e-6)) * 100.0
        else:
            recycled_kg = 0.0
            recyclable_index = 0.0
        points_count = int(geoloc_mask.sum())
        polyline_count = 0
        polygon_count = 0
        for col in ["geometry_kind", "manual_drawing_kind"]:
            if col in records.columns:
                kinds = records[col].fillna("").astype(str).str.lower().str.strip()
                polyline_count = max(polyline_count, int((kinds == "polyline").sum()))
                polygon_count = max(polygon_count, int((kinds == "polygon").sum()))
        spatial_coverage_indicator = (
            (points_count + polyline_count + polygon_count) / max(actions_total, 1)
        ) * 100.0
        actor_counts = actor_series[actor_series != ""].value_counts()
        badge_confirmed = int((actor_counts >= 5).sum())
        badge_expert = int((actor_counts >= 10).sum())
        top_actors = actor_counts.head(3).index.tolist()
        top_associations = (
            association_series[association_series != ""]
            .value_counts()
            .head(3)
            .index.tolist()
        )
        partner_like_count = int(
            type_series.str.contains("engag|partenaire|commerce", na=False).sum()
        )
        if date_series.notna().any():
            end_date = date_series.max()
            climate_6m_start = end_date - pd.DateOffset(months=6)
            climate_12m_start = end_date - pd.DateOffset(months=12)
            climate_6m_mask = date_series >= climate_6m_start
            climate_12m_mask = date_series >= climate_12m_start
            climate_6m_actions = int(climate_6m_mask.sum())
            climate_12m_actions = int(climate_12m_mask.sum())
            climate_6m_kg = float(kg_series[climate_6m_mask].sum())
            climate_12m_kg = float(kg_series[climate_12m_mask].sum())
            climate_6m_megots = int(megots_series[climate_6m_mask].sum())
            climate_12m_megots = int(megots_series[climate_12m_mask].sum())
        else:
            climate_6m_actions = actions_total
            climate_12m_actions = actions_total
            climate_6m_kg = float(kg_series.sum())
            climate_12m_kg = float(kg_series.sum())
            climate_6m_megots = int(megots_series.sum())
            climate_12m_megots = int(megots_series.sum())
        climate_water_l = int(megots_series.sum() * 500)
        climate_co2_kg = float(megots_series.sum() * 0.0014)
        weather_operable_mask = (temps_series >= 30) & (benevoles_series >= 2)
        weather_window_rate = (
            float(weather_operable_mask.mean() * 100.0) if len(records) else 0.0
        )
        weather_security_reco = (
            "Fenetre favorable majoritaire; conserver verification meteo H-24 et H-2."
            if weather_window_rate >= 70
            else (
                "Fenetre instable; renforcer filtrage meteo, EPI "
                "pluie/chaleur et plan de repli."
            )
        )
        compare_table = records_with_metrics.groupby("__area").agg(
            actions=("__area", "size"),
            kg=("dechets_kg", "sum"),
            megots=("megots", "sum"),
        )
        if not compare_table.empty:
            compare_table["kg_action"] = compare_table["kg"] / compare_table[
                "actions"
            ].clip(lower=1)
            compare_rank = compare_table.sort_values(
                ["actions", "kg"], ascending=False
            ).head(3)
            compare_rank_labels = [
                (
                    f"{idx} (actions={int(row['actions'])}, "
                    f"kg={float(row['kg']):.1f}, megots={int(row['megots'])}, "
                    f"kg/action={float(row['kg_action']):.2f})"
                )
                for idx, row in compare_rank.iterrows()
            ]
        else:
            compare_rank_labels = []
        community_mask = source_series.str.contains("community", na=False)
        events_created = int(community_mask.sum())
        if date_series.notna().any():
            now_ts = pd.Timestamp(datetime.now())
            events_upcoming = int((community_mask & (date_series >= now_ts)).sum())
            events_past = int((community_mask & (date_series < now_ts)).sum())
        else:
            events_upcoming = 0
            events_past = events_created
        def _extract_rsvp(series_name: str) -> int:
            if series_name in records.columns:
                return int(
                    pd.to_numeric(records[series_name], errors="coerce").fillna(0).sum()
                )
            return 0
        rsvp_yes = _extract_rsvp("rsvp_yes")
        rsvp_maybe = _extract_rsvp("rsvp_maybe")
        rsvp_no = _extract_rsvp("rsvp_no")
        rsvp_total = rsvp_yes + rsvp_maybe + rsvp_no
        participation_rate = (rsvp_yes / rsvp_total * 100.0) if rsvp_total else 0.0
        leaderboard = actor_counts.head(5)
        leaderboard_txt = (
            ", ".join([f"{name} ({int(cnt)})" for name, cnt in leaderboard.items()])
            if not leaderboard.empty
            else "non disponible"
        )
        next_badge_count = int((actor_counts >= 3).sum())
        progression_badges = (
            f"paliers_3+={next_badge_count}, 5+={badge_confirmed}, 10+={badge_expert}"
        )
        actor_type_series = self._series_str(
            records, ["actor_type", "type_acteur", "acteur_type"]
        ).str.lower()
        if actor_type_series.eq("").all():
            actor_type_series = pd.Series(
                np.where(
                    association_series.str.strip().ne(""),
                    "association",
                    np.where(
                        type_series.str.contains(
                            "commerce|entreprise|partenaire", na=False
                        ),
                        "partenaire",
                        "citoyen",
                    ),
                ),
                index=records.index,
                dtype="object",
            )
        actor_type_counts = actor_type_series.value_counts().head(4)
        actor_type_txt = (
            ", ".join([f"{k}={int(v)}" for k, v in actor_type_counts.items()])
            if not actor_type_counts.empty
            else "n/a"
        )
        actor_zone_counts = (
            records_with_metrics.groupby("__area")
            .size()
            .sort_values(ascending=False)
            .head(3)
        )
        actor_zones_txt = (
            ", ".join([f"{idx} ({int(v)})" for idx, v in actor_zone_counts.items()])
            if not actor_zone_counts.empty
            else "n/a"
        )
        return locals()
