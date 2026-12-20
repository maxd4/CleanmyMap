import logging
import os
import sqlite3
from pathlib import Path

from src import logging_utils
from src.repositories import admin_repo, community_repo, submissions_repo

# --- CORE DATABASE SETUP & CONFIGURATION ---
DB_FILENAME = "cleanmymap.db"


def resolve_db_path(
    env: dict[str, str] | None = None,
    *,
    home: Path | None = None,
    platform_name: str | None = None,
) -> Path:
    """Resolve runtime DB path with env override and OS fallback."""
    env_map = env if env is not None else os.environ
    env_path = env_map.get("CLEANMYMAP_DB_PATH") or env_map.get("SQLITE_DB_PATH")
    if env_path:
        return Path(env_path).expanduser()

    normalized_platform = (platform_name or os.name).lower()
    home_path = home if home is not None else Path.home()

    if normalized_platform in {"nt", "windows"}:
        local_app_data = env_map.get("LOCALAPPDATA")
        if local_app_data:
            return Path(local_app_data) / "CleanMyMap" / "runtime" / DB_FILENAME
        return home_path / "AppData" / "Local" / "CleanMyMap" / "runtime" / DB_FILENAME

    xdg_state_home = env_map.get("XDG_STATE_HOME")
    if xdg_state_home:
        return Path(xdg_state_home) / "cleanmymap" / "runtime" / DB_FILENAME
    return home_path / ".local" / "state" / "cleanmymap" / "runtime" / DB_FILENAME


DB_PATH = str(resolve_db_path())


def get_db_path():
    return str(Path(DB_PATH))


def _close_after_failure(conn):
    """Keep the original failure if closing the connection also fails."""
    try:
        conn.close()
    except Exception:
        logging.getLogger(__name__).exception("Unable to close SQLite connection")


def get_connection():
    """Cree une connexion SQLite vers la base de donnees."""
    db_path = Path(get_db_path())
    db_path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute("PRAGMA foreign_keys = ON")
    except BaseException:
        _close_after_failure(conn)
        raise

    logged_db_path = getattr(get_connection, "_logged_db_path", None)
    if logged_db_path != str(db_path):
        try:
            logging_utils.log_event(
                event="db_path_resolved",
                severity="info",
                component="database",
                context={"path": str(db_path)},
            )
        except Exception:
            # Logging must not prevent callers from receiving a usable connection.
            logging.getLogger(__name__).exception(
                "Unable to log database path resolution"
            )
        vars(get_connection)["_logged_db_path"] = str(db_path)

    return conn


def _alter_table_add_column(cursor, sql, column_id):
    """Ajout sécurisé de colonne (évite les erreurs si la colonne existe déjà)."""
    try:
        cursor.execute(sql)
    except sqlite3.OperationalError as e:
        expected = f"duplicate column name: {column_id.rsplit('.', 1)[-1]}"
        if str(e).lower() == expected.lower():
            return
        from src.logging_utils import log_exception

        try:
            log_exception(
                component="database",
                action="migration",
                exc=e,
                message=f"Migration error for {column_id}",
            )
        except Exception:
            logging.getLogger(__name__).exception(
                "Unable to log SQLite migration error"
            )
        raise


def init_db():
    """Initialise le schéma de la base de données et applique les migrations."""
    conn = get_connection()
    try:
        # SQLite's legacy transaction mode does not start a transaction for DDL.
        conn.execute("BEGIN IMMEDIATE")
        _initialize_schema(conn)
        conn.commit()
    except BaseException:
        try:
            conn.rollback()
        except Exception:
            logging.getLogger(__name__).exception(
                "Unable to roll back SQLite migration"
            )
        finally:
            _close_after_failure(conn)
        raise
    else:
        conn.close()


def _initialize_schema(conn):
    c = conn.cursor()

    # Table principale des signalements/nettoyages (Submissions)
    c.execute("""
        CREATE TABLE IF NOT EXISTS submissions (
            id TEXT PRIMARY KEY,
            nom TEXT,
            association TEXT,
            type_lieu TEXT,
            adresse TEXT,
            adresse_depart TEXT,
            adresse_arrivee TEXT,
            date TEXT,
            benevoles INTEGER,
            temps_min INTEGER,
            megots INTEGER,
            dechets_kg REAL,
            plastique_kg REAL,
            verre_kg REAL,
            metal_kg REAL,
            gps TEXT,
            lat REAL,
            lon REAL,
            lat_depart REAL,
            lon_depart REAL,
            lat_arrivee REAL,
            lon_arrivee REAL,
            commentaire TEXT,
            est_propre BOOLEAN,
            source TEXT,
            tags TEXT,
            status TEXT DEFAULT 'pending',
            description TEXT,
            website_url TEXT,
            eco_points INTEGER DEFAULT 0,
            validated_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # Migrations incrémentales
    cols = [
        ("description", "TEXT"),
        ("website_url", "TEXT"),
        ("tags", "TEXT"),
        ("adresse_depart", "TEXT"),
        ("adresse_arrivee", "TEXT"),
        ("lat_depart", "REAL"),
        ("lon_depart", "REAL"),
        ("lat_arrivee", "REAL"),
        ("lon_arrivee", "REAL"),
        ("eco_points", "INTEGER DEFAULT 0"),
        ("validated_at", "TIMESTAMP"),
        ("is_real", "BOOLEAN DEFAULT 1"),
    ]

    for col, ctype in cols:
        _alter_table_add_column(
            c, f"ALTER TABLE submissions ADD COLUMN {col} {ctype}", f"submissions.{col}"
        )

    # Autres tables (Admin, Community, Spots)
    c.execute(
        "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, "
        "email TEXT UNIQUE, role TEXT, created_at TIMESTAMP "
        "DEFAULT CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY "
        "KEY AUTOINCREMENT, author TEXT, content TEXT, image_url "
        "TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS subscribers (id INTEGER "
        "PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, "
        "subscribed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS spots (id TEXT PRIMARY KEY, "
        "lat REAL, lon REAL, adresse TEXT, type_dechet TEXT, "
        "photo_url TEXT, reporter_name TEXT, status TEXT DEFAULT "
        "'active', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS community_events (id TEXT "
        "PRIMARY KEY, title TEXT NOT NULL, event_date TEXT NOT "
        "NULL, location TEXT NOT NULL, description TEXT, organizer "
        "TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS event_rsvps (id INTEGER "
        "PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, "
        "participant_name TEXT NOT NULL, status TEXT NOT NULL "
        "DEFAULT 'yes', created_at TIMESTAMP DEFAULT "
        "CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT "
        "CURRENT_TIMESTAMP, UNIQUE(event_id, participant_name))"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS admin_audit_log (id INTEGER "
        "PRIMARY KEY AUTOINCREMENT, actor TEXT, action TEXT NOT "
        "NULL, submission_id TEXT, before_snapshot TEXT, "
        "after_snapshot TEXT, created_at TIMESTAMP DEFAULT "
        "CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS ux_events (id INTEGER PRIMARY "
        "KEY AUTOINCREMENT, event_type TEXT NOT NULL, tab_id TEXT, "
        "action_name TEXT, field_name TEXT, message TEXT, payload "
        "TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS volunteer_feedback (id INTEGER "
        "PRIMARY KEY AUTOINCREMENT, author TEXT, category TEXT NOT "
        "NULL DEFAULT 'suggestion', content TEXT NOT NULL, "
        "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS mission_validations (id "
        "INTEGER PRIMARY KEY AUTOINCREMENT, submission_id TEXT NOT "
        "NULL, voter_name TEXT NOT NULL, vote INTEGER NOT NULL, "
        "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, "
        "UNIQUE(submission_id, voter_name))"
    )

# --- REPOSITORIES PROXY (FACADE) ---


# Submissions
def insert_submission(data, status="pending"):
    return submissions_repo.insert_submission(get_connection, data, status)


def update_submission_status(sub_id, status):
    return submissions_repo.update_submission_status(get_connection, sub_id, status)


def get_submissions_by_status(status=None):
    return submissions_repo.get_submissions_by_status(get_connection, status)


def get_total_approved_stats():
    return submissions_repo.get_total_approved_stats(get_connection)


def get_user_impact_stats(user):
    return submissions_repo.get_user_impact_stats(get_connection, user)


def get_leaderboard(limit=10):
    return submissions_repo.get_leaderboard(get_connection, limit)


# Community
def add_message(author, content, img=None):
    return community_repo.add_message(get_connection, author, content, img)


def get_messages(limit=50):
    return community_repo.get_messages(get_connection, limit)


def add_spot(lat, lon, adr, typ, rep, img=None):
    return community_repo.add_spot(get_connection, lat, lon, adr, typ, rep, img)


def get_active_spots():
    return community_repo.get_active_spots(get_connection)


def update_spot_status(sid, status):
    return community_repo.update_spot_status(get_connection, sid, status)


def add_community_event(t, d, l, desc="", org=""):  # noqa: E741 # Preserve the public keyword parameter.
    return community_repo.add_community_event(get_connection, t, d, l, desc, org)


def get_community_events(limit=50, past=False):
    return community_repo.get_community_events(get_connection, limit, past)


def upsert_event_rsvp(eid, pname, status):
    return community_repo.upsert_event_rsvp(get_connection, eid, pname, status)


def get_event_rsvp_summary(eid):
    return community_repo.get_event_rsvp_summary(get_connection, eid)


def add_mission_validation(sid, vname, vote):
    return community_repo.add_mission_validation(get_connection, sid, vname, vote)


def get_mission_validation_summary(sid):
    return community_repo.get_mission_validation_summary(get_connection, sid)


# Admin
def add_admin_audit_log(actor, action, sid=None, b="", a=""):
    return admin_repo.add_admin_audit_log(get_connection, actor, action, sid, b, a)


def get_admin_audit_logs(limit=150):
    return admin_repo.get_admin_audit_logs(get_connection, limit)


def add_ux_event(t, tid="", an="", fn="", msg="", pl=""):
    return admin_repo.add_ux_event(get_connection, t, tid, an, fn, msg, pl)


def get_ux_error_stats(days=30):
    return admin_repo.get_ux_error_stats(get_connection, days)


def get_ux_events_raw(limit=100):
    return admin_repo.get_ux_events_raw(get_connection, limit)


def delete_test_data():
    return admin_repo.delete_test_data(get_connection)


def add_subscriber(email):
    return admin_repo.add_subscriber(get_connection, email)


def get_all_subscribers():
    return admin_repo.get_all_subscribers(get_connection)


def get_top_contributors(limit=3):
    return submissions_repo.get_top_contributors(get_connection, limit)
