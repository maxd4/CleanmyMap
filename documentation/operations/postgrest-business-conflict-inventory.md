# Inventaire des conflits PostgREST

Inventaire du catalogue public de production au 15 décembre 2026. Les exceptions explicites ci-dessous représentent des refus de préconditions métier, des versions périmées, des transitions interdites ou des invariants de rejeu. Les erreurs transactionnelles natives restent propagées par PostgreSQL. Les signatures incluent les fonctions de trigger et les fonctions sans droit direct pour service_role, afin de couvrir les appels indirects.

| Fonction | Classe | Accès service_role |
|---|---|---|
| `append_personal_ai_scientific_revision_for_owner(text,uuid,uuid,jsonb,text,text,jsonb)` | Révision scientifique ou idempotence | Oui |
| `assign_action_attendance_structure_with_count_sync(uuid,text,uuid,uuid,integer,uuid)` | Révision ou transition de participation | Oui |
| `assign_action_attendance_structure(uuid,text,uuid,uuid,integer,uuid)` | Révision ou transition de participation | Oui |
| `consolidate_spogomi_event_to_action(uuid,text,text,text,jsonb,jsonb,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `create_action_with_relations_legacy(jsonb,jsonb,jsonb,text,text,text,boolean)` | Invariant de création ou rejeu | Non |
| `guard_spogomi_admission_transition()` | Transition ou invariant de trigger | Oui |
| `link_action_attendance_entry_and_reconcile_coorganizer(uuid,text,text,uuid,uuid,text,integer)` | Révision ou transition de participation | Oui |
| `mutate_action_attendance_demographic_batch(uuid,text,uuid,jsonb)` | Révision ou transition de participation | Oui |
| `mutate_action_attendance_entry_coorganizer(uuid,text,text,uuid,uuid,boolean,integer)` | Révision ou transition de participation | Oui |
| `mutate_action_attendance_entry(uuid,text,uuid,text,uuid,integer,jsonb)` | Révision ou transition de participation | Oui |
| `mutate_action_attendance_team_batch(uuid,text,uuid,jsonb,jsonb)` | Révision ou transition de participation | Oui |
| `mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb)` | Révision ou transition de participation | Oui |
| `mutate_action_attendance_team(uuid,text,uuid,text,uuid,uuid,uuid,jsonb,jsonb)` | Révision ou transition de participation | Oui |
| `prevent_spogomi_regulation_change_after_submission()` | Transition ou invariant de trigger | Oui |
| `prevent_spogomi_rule_or_measure_change_after_submission()` | Transition ou invariant de trigger | Oui |
| `publish_spogomi_official_rankings_checked(uuid,text,text,jsonb,text,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `publish_spogomi_official_rankings_for_division_checked_closure(uuid,uuid,text,text,jsonb,text,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `publish_spogomi_official_rankings_for_division(uuid,uuid,text,text,jsonb,text,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `reconcile_spogomi_collection_awards_for_divisions(uuid,jsonb,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `set_action_attendance_entry_field_roles(uuid,uuid,integer,text[],text,uuid)` | Révision ou transition de participation | Oui |
| `set_action_attendance_entry_forecast_coorganizer(uuid,text,text,uuid,uuid,boolean,integer)` | Révision ou transition de participation | Oui |
| `set_action_attendance_team_member_leader(uuid,text,uuid,uuid,uuid,boolean,integer)` | Révision ou transition de participation | Oui |
| `set_action_equipment_received(uuid,uuid,integer,integer,text)` | Révision ou transition de participation | Oui |
| `set_action_equipment_received(uuid,uuid,integer,integer)` | Révision ou transition de participation | Non |
| `spogomi_configure_field_operation(uuid,uuid,text,text,timestamp with time zone,timestamp with time zone,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,text,text,timestamp with time zone)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_confirm_measurement_import(uuid,uuid,uuid,integer[],text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_confirm_team_composition_v2(uuid,bigint,jsonb,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_create_manual_place_for_division(uuid,uuid,bigint,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_create_team_for_division(uuid,uuid,bigint,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_decide_team_application(uuid,uuid,text,text,text,bigint,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_decide_team_challenge(uuid,uuid,uuid,uuid,text,text,text,bigint)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_ensure_parent_divisions(uuid,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_lock_team_composition_for_division(uuid,uuid,bigint,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_lock_team_composition(uuid,bigint,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_move_participant_to_team(uuid,uuid,uuid,bigint,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_open_registration(uuid,bigint,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_reconcile_cachan_ticket_rows_legacy(uuid,uuid,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_reconcile_cachan_ticket_rows(uuid,uuid,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_rename_team_public_name(uuid,uuid,text,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_review_team_submission_for_division(uuid,uuid,uuid,uuid,text,text,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_review_team_submission(uuid,uuid,uuid,text,text,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_save_team_composition_draft_for_division(uuid,uuid,bigint,jsonb,jsonb,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_save_team_submission_for_division(uuid,uuid,uuid,uuid,text,text,text,uuid,text,jsonb,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_save_team_submission(uuid,uuid,uuid,text,text,text,uuid,text,jsonb,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_set_attendance_status(uuid,uuid,uuid,text,text,text,text,timestamp with time zone)` | Révision ou transition de participation | Oui |
| `spogomi_set_team_closure_decision(uuid,uuid,uuid,text,boolean,text,text,integer,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_submit_referee_quiz(uuid,uuid,text,text,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_submit_registration_quiz_legacy(uuid,uuid,text,text,jsonb,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_submit_registration_quiz(uuid,uuid,text,text,jsonb,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_transition_event(uuid,text,bigint,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_update_division_regulation_apply(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Non |
| `spogomi_update_division_regulation(uuid,uuid,bigint,text,text,text,text,jsonb,jsonb,jsonb,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_update_event_metadata(uuid,bigint,text,text,text,timestamp with time zone,timestamp with time zone,text,jsonb,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_update_participant_private_label(uuid,uuid,uuid,bigint,text,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_update_registration_policy(uuid,bigint,text,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_update_team_selection_config(uuid,text,bigint,boolean,integer,jsonb)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_upsert_planned_route(uuid,uuid,bigint,text,text,integer,numeric,text,jsonb,text,uuid,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `spogomi_validate_route_snapshot_before_consolidation()` | Transition ou invariant de trigger | Oui |
| `transition_action_need_offer(uuid,uuid,text,text)` | Révision ou transition de participation | Oui |
| `transition_spogomi_admission_request(uuid,uuid,text,text,text,text,uuid,text,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `transition_spogomi_identity_assistance_request(uuid,uuid,text,text,text,uuid,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |
| `transition_spogomi_volunteer_help_proposal(uuid,uuid,text,text,text)` | Précondition, transition ou rejeu SPOGOMI | Oui |

La migration additive remplace uniquement les codes des exceptions explicites. Les signatures, attributs de sécurité, droits et verrous sont conservés par `CREATE OR REPLACE FUNCTION`. La mise en service SQL exige une version Web de production compatible et vérifiée. Le préflight et les preuves PostgreSQL restent obligatoires.
