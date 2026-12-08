"""SQLite database management for CNC PCB Studio."""
from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import DB_PATH, DEFAULT_MACHINE_PROFILES, PROJECTS_DIR


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = get_connection()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            machine_profile_id TEXT DEFAULT 'arduino-nano-pen',
            status TEXT DEFAULT 'draft',
            pcb_width REAL DEFAULT 0.0,
            pcb_height REAL DEFAULT 0.0,
            layer_count INTEGER DEFAULT 0,
            confidence REAL DEFAULT 0.0,
            files_json TEXT DEFAULT '[]',
            geometry_json TEXT DEFAULT '{}',
            analysis_json TEXT DEFAULT '{}',
            toolpath_config_json TEXT DEFAULT '{}',
            last_gcode TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS machine_profiles (
            id TEXT PRIMARY KEY,
            data_json TEXT NOT NULL,
            is_default INTEGER DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS processing_history (
            id TEXT PRIMARY KEY,
            project_id TEXT,
            action TEXT NOT NULL,
            status TEXT NOT NULL,
            details TEXT DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """
    )

    # Seed default machine profiles if missing
    for profile in DEFAULT_MACHINE_PROFILES:
        cur.execute("SELECT id FROM machine_profiles WHERE id = ?", (profile["id"],))
        if cur.fetchone() is None:
            cur.execute(
                "INSERT INTO machine_profiles (id, data_json, is_default, updated_at) VALUES (?, ?, 1, ?)",
                (profile["id"], json.dumps(profile), _now_iso()),
            )

    conn.commit()
    conn.close()


def log_history(project_id: Optional[str], action: str, status: str, details: str = "") -> Dict[str, Any]:
    conn = get_connection()
    entry = {
        "id": str(uuid.uuid4()),
        "project_id": project_id,
        "action": action,
        "status": status,
        "details": details,
        "created_at": _now_iso(),
    }
    conn.execute(
        "INSERT INTO processing_history (id, project_id, action, status, details, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (entry["id"], entry["project_id"], entry["action"], entry["status"], entry["details"], entry["created_at"]),
    )
    conn.commit()
    conn.close()
    return entry


def get_history(limit: int = 50) -> List[Dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM processing_history ORDER BY created_at DESC LIMIT ?", (limit,)
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def create_project(name: str, description: str = "", machine_profile_id: str = "arduino-nano-pen") -> Dict[str, Any]:
    conn = get_connection()
    pid = str(uuid.uuid4())
    now = _now_iso()
    project_dir = PROJECTS_DIR / pid
    project_dir.mkdir(parents=True, exist_ok=True)
    conn.execute(
        """
        INSERT INTO projects (
            id, name, description, machine_profile_id, status,
            files_json, geometry_json, analysis_json, toolpath_config_json,
            last_gcode, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'draft', '[]', '{}', '{}', '{}', '', ?, ?)
        """,
        (pid, name, description, machine_profile_id, now, now),
    )
    conn.commit()
    conn.close()
    log_history(pid, "Project Created", "success", f"Created project '{name}'")
    return get_project(pid)  # type: ignore


def _row_to_project(row: sqlite3.Row) -> Dict[str, Any]:
    d = dict(row)
    return {
        "id": d["id"],
        "name": d["name"],
        "description": d["description"],
        "machine_profile_id": d["machine_profile_id"],
        "status": d["status"],
        "pcb_width": d["pcb_width"],
        "pcb_height": d["pcb_height"],
        "layer_count": d["layer_count"],
        "confidence": d["confidence"],
        "files": json.loads(d["files_json"] or "[]"),
        "geometry": json.loads(d["geometry_json"] or "{}"),
        "analysis": json.loads(d["analysis_json"] or "{}"),
        "toolpath_config": json.loads(d["toolpath_config_json"] or "{}"),
        "last_gcode": d["last_gcode"] or "",
        "created_at": d["created_at"],
        "updated_at": d["updated_at"],
    }


def list_projects() -> List[Dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute("SELECT * FROM projects ORDER BY updated_at DESC").fetchall()
    conn.close()
    return [_row_to_project(r) for r in rows]


def get_project(project_id: str) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    conn.close()
    if row is None:
        return None
    return _row_to_project(row)


def update_project(project_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    existing = get_project(project_id)
    if existing is None:
        return None
    conn = get_connection()
    fields = []
    values: List[Any] = []
    mapping = {
        "name": "name",
        "description": "description",
        "machine_profile_id": "machine_profile_id",
        "status": "status",
        "pcb_width": "pcb_width",
        "pcb_height": "pcb_height",
        "layer_count": "layer_count",
        "confidence": "confidence",
        "last_gcode": "last_gcode",
    }
    for k, col in mapping.items():
        if k in updates and updates[k] is not None:
            fields.append(f"{col} = ?")
            values.append(updates[k])

    json_mapping = {
        "files": "files_json",
        "geometry": "geometry_json",
        "analysis": "analysis_json",
        "toolpath_config": "toolpath_config_json",
    }
    for k, col in json_mapping.items():
        if k in updates and updates[k] is not None:
            fields.append(f"{col} = ?")
            values.append(json.dumps(updates[k]))

    fields.append("updated_at = ?")
    values.append(_now_iso())
    values.append(project_id)

    conn.execute(f"UPDATE projects SET {', '.join(fields)} WHERE id = ?", values)
    conn.commit()
    conn.close()
    return get_project(project_id)


def duplicate_project(project_id: str) -> Optional[Dict[str, Any]]:
    orig = get_project(project_id)
    if orig is None:
        return None
    dup = create_project(
        name=f"{orig['name']} (Copy)",
        description=orig["description"],
        machine_profile_id=orig["machine_profile_id"],
    )
    update_project(
        dup["id"],
        {
            "status": orig["status"],
            "pcb_width": orig["pcb_width"],
            "pcb_height": orig["pcb_height"],
            "layer_count": orig["layer_count"],
            "confidence": orig["confidence"],
            "files": orig["files"],
            "geometry": orig["geometry"],
            "analysis": orig["analysis"],
            "toolpath_config": orig["toolpath_config"],
            "last_gcode": orig["last_gcode"],
        },
    )
    log_history(dup["id"], "Project Duplicated", "success", f"Duplicated from '{orig['name']}'")
    return get_project(dup["id"])


def delete_project(project_id: str) -> bool:
    conn = get_connection()
    cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    conn.commit()
    conn.close()
    project_dir = PROJECTS_DIR / project_id
    if project_dir.exists():
        import shutil
        shutil.rmtree(project_dir, ignore_errors=True)
    log_history(project_id, "Project Deleted", "info", f"Deleted project {project_id}")
    return cur.rowcount > 0


def list_machine_profiles() -> List[Dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute("SELECT data_json FROM machine_profiles ORDER BY is_default DESC, id ASC").fetchall()
    conn.close()
    return [json.loads(r["data_json"]) for r in rows]


def save_machine_profile(profile: Dict[str, Any]) -> Dict[str, Any]:
    conn = get_connection()
    pid = profile.get("id") or str(uuid.uuid4())
    profile["id"] = pid
    conn.execute(
        """
        INSERT INTO machine_profiles (id, data_json, is_default, updated_at)
        VALUES (?, ?, 0, ?)
        ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at
        """,
        (pid, json.dumps(profile), _now_iso()),
    )
    conn.commit()
    conn.close()
    return profile


def get_settings() -> Dict[str, Any]:
    conn = get_connection()
    rows = conn.execute("SELECT key, value_json FROM app_settings").fetchall()
    conn.close()
    result = {
        "default_units": "mm",
        "default_machine_profile": "arduino-nano-pen",
        "auto_fit_canvas": True,
        "safety_confirm_required": True,
        "grid_spacing_mm": 5.0,
    }
    for r in rows:
        result[r["key"]] = json.loads(r["value_json"])
    return result


def update_settings(payload: Dict[str, Any]) -> Dict[str, Any]:
    conn = get_connection()
    now = _now_iso()
    for k, v in payload.items():
        conn.execute(
            """
            INSERT INTO app_settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
            """,
            (k, json.dumps(v), now),
        )
    conn.commit()
    conn.close()
    return get_settings()
