"""Local owner control plane. SQLite write transactions arbitrate every approval decision."""

import json
import re
import secrets
import sqlite3
import time
import uuid
from contextlib import closing, contextmanager
from pathlib import Path

from .command_policy import command_allow_options, command_prefix, valid_prefixes
from .i18n import load_ui_lang_pref, resolve_lang, t
from .note_routing import NoteRouting, Problem, stamp

MODES = {"allow", "ask", "deny"}
SESSION_MODES = {"inherit", "readonly", "ask", "disabled"}
KEYS = {"read", "write", "delete", "push", "power"}
TTL = 600


def _is_sqlite_busy(exc: sqlite3.OperationalError) -> bool:
    msg = str(exc).lower()
    return "locked" in msg or "busy" in msg


def _ensure_wal_mode(path, *, retries: int = 25) -> None:
    """Switch SQLite DB to WAL mode safely under concurrent initialization."""
    for attempt in range(retries):
        try:
            with closing(sqlite3.connect(path, timeout=5, isolation_level=None)) as db:
                db.execute("PRAGMA busy_timeout=5000")
                mode = db.execute("PRAGMA journal_mode").fetchone()
                if not mode or str(mode[0]).lower() != "wal":
                    db.execute("PRAGMA journal_mode=WAL")
                db.execute("PRAGMA synchronous=NORMAL")
            return
        except sqlite3.OperationalError as exc:
            if not _is_sqlite_busy(exc) or attempt + 1 >= retries:
                raise
            time.sleep(min(0.01 * (attempt + 1), 0.1))


class Store(NoteRouting):
    def __init__(self, path, *, note_instance=""):
        self.note_instance = note_instance
        self.path = path
        self.directory = Path(path).parent
        _ensure_wal_mode(self.path)
        for attempt in range(25):
            try:
                self._init_schema()
                break
            except sqlite3.OperationalError as exc:
                if not _is_sqlite_busy(exc) or attempt + 1 >= 25:
                    raise
                time.sleep(min(0.01 * (attempt + 1), 0.1))

    def _init_schema(self):
        ddl = (
            "CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY,label TEXT NOT NULL)",
            "CREATE TABLE IF NOT EXISTS catalogs(instance TEXT PRIMARY KEY,data TEXT NOT NULL)",
            "CREATE TABLE IF NOT EXISTS current_links(instance TEXT,cid TEXT,PRIMARY KEY(instance,cid))",
            "CREATE TABLE IF NOT EXISTS chat_sessions("
            "cid TEXT NOT NULL, chat_path TEXT NOT NULL, token TEXT NOT NULL UNIQUE,"
            "mode TEXT NOT NULL DEFAULT 'inherit', project TEXT, revision INTEGER NOT NULL DEFAULT 1,"
            "PRIMARY KEY(cid,chat_path))",
            "CREATE TABLE IF NOT EXISTS policies(cid TEXT,project TEXT,revision INTEGER,data TEXT,"
            "PRIMARY KEY(cid,project))",
            "CREATE TABLE IF NOT EXISTS approvals("
            "id TEXT PRIMARY KEY, instance TEXT, cid TEXT, project TEXT, action TEXT,"
            "targets TEXT, impact TEXT, diff TEXT, args TEXT, snapshot TEXT, revision INTEGER,"
            "created REAL, expires REAL, status TEXT, result TEXT, session_token TEXT)",
            "CREATE INDEX IF NOT EXISTS approvals_state ON approvals(instance,status)",
            "CREATE TABLE IF NOT EXISTS owner_notes("
            "id TEXT PRIMARY KEY, cid TEXT NOT NULL, text TEXT NOT NULL, mode TEXT NOT NULL,"
            "status TEXT NOT NULL, created_at REAL NOT NULL, delivered_at REAL, delivered_tool TEXT,"
            "sender TEXT NOT NULL DEFAULT 'owner')",
            "CREATE INDEX IF NOT EXISTS owner_notes_queue ON owner_notes(status,created_at)",
            "CREATE TABLE IF NOT EXISTS activity("
            "seq INTEGER PRIMARY KEY AUTOINCREMENT, aid TEXT, cid TEXT, project TEXT,"
            "action TEXT, status TEXT, created REAL, summary TEXT, log TEXT)",
            "CREATE TABLE IF NOT EXISTS active_tool_calls("
            "instance TEXT NOT NULL, id TEXT NOT NULL, project TEXT NOT NULL,"
            "action TEXT NOT NULL, started REAL NOT NULL, summary TEXT, chat_path TEXT,"
            "PRIMARY KEY(instance,id))",
            "CREATE TABLE IF NOT EXISTS local_job_controls("
            "instance TEXT, id TEXT, approval_id TEXT, cid TEXT, requested INTEGER DEFAULT 0,"
            "finished REAL, outcome TEXT, PRIMARY KEY(instance,id))",
            "CREATE TABLE IF NOT EXISTS last_tool_calls("
            "instance TEXT PRIMARY KEY, id TEXT NOT NULL, project TEXT NOT NULL,"
            "action TEXT NOT NULL, status TEXT NOT NULL, finished REAL NOT NULL, summary TEXT, chat_path TEXT)",
            "CREATE TABLE IF NOT EXISTS handles("
            "id TEXT, kind TEXT, cid TEXT, project TEXT, permission TEXT, target TEXT,"
            "session_token TEXT, PRIMARY KEY(id,kind))",
            "CREATE TABLE IF NOT EXISTS window_captures("
            "path TEXT PRIMARY KEY, cid TEXT NOT NULL, project TEXT NOT NULL, expires REAL NOT NULL)",
            "CREATE TABLE IF NOT EXISTS usage_ledger("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, chat_path TEXT NOT NULL,"
            "action TEXT NOT NULL, in_chars INTEGER NOT NULL, out_chars INTEGER NOT NULL,"
            "in_tokens INTEGER NOT NULL, out_tokens INTEGER NOT NULL,"
            "usd REAL NOT NULL, created REAL NOT NULL)",
            "CREATE INDEX IF NOT EXISTS usage_ledger_scope ON usage_ledger(cid,chat_path,created)",
            "CREATE TABLE IF NOT EXISTS usage_snapshots("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, five_h REAL, weekly REAL,"
            "resets_five INTEGER, resets_weekly INTEGER, created REAL NOT NULL)",
            "CREATE INDEX IF NOT EXISTS usage_snapshots_cid ON usage_snapshots(cid,created)",
        )
        with self.tx() as db:
            for stmt in ddl:
                db.execute(stmt)
            self.migrate_notes(db)
            cols = {row["name"] for row in db.execute("PRAGMA table_info(chat_sessions)").fetchall()}
            if "mode" not in cols:
                db.execute("ALTER TABLE chat_sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'inherit'")
            if "project" not in cols:
                db.execute("ALTER TABLE chat_sessions ADD COLUMN project TEXT")
            if "revision" not in cols:
                db.execute("ALTER TABLE chat_sessions ADD COLUMN revision INTEGER NOT NULL DEFAULT 1")
            for tbl in ("approvals", "handles"):
                scols = {row["name"] for row in db.execute(f"PRAGMA table_info({tbl})").fetchall()}
                if "session_token" not in scols:
                    db.execute(f"ALTER TABLE {tbl} ADD COLUMN session_token TEXT")
            for tbl in ("active_tool_calls", "last_tool_calls"):
                tcols = {row["name"] for row in db.execute(f"PRAGMA table_info({tbl})").fetchall()}
                if "summary" not in tcols:
                    db.execute(f"ALTER TABLE {tbl} ADD COLUMN summary TEXT")
                if "chat_path" not in tcols:
                    db.execute(f"ALTER TABLE {tbl} ADD COLUMN chat_path TEXT")

    def _connect(self):
        db = sqlite3.connect(self.path, timeout=5)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA busy_timeout=5000")
        db.execute("PRAGMA synchronous=NORMAL")
        return db

    @contextmanager
    def tx(self):
        db = self._connect()
        try:
            with db:
                db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    @contextmanager
    def read_tx(self):
        db = self._connect()
        try:
            db.execute("PRAGMA query_only=ON")
            yield db
        finally:
            db.close()

    def language(self):
        return resolve_lang(load_ui_lang_pref(self.directory))

    def _text(self, key, **kwargs):
        return t(key, directory=self.directory, **kwargs)

    @staticmethod
    def _generate_session_ticket() -> str:
        raw = secrets.token_hex(6).upper()
        return f"GB-{raw[0:4]}-{raw[4:8]}-{raw[8:12]}"

    @staticmethod
    def _migrate_session_owner(db, instance, old_cid, new_cid, token):
        if old_cid == new_cid:
            return
        db.execute(
            "UPDATE owner_notes SET cid=? WHERE instance=? AND session_token=?",
            (new_cid, instance, token),
        )
        db.execute(
            "UPDATE reply_bindings SET cid=? WHERE instance=? AND session_token=?",
            (new_cid, instance, token),
        )

    @staticmethod
    def is_gemini_sibling(db, cid_a, cid_b, *, instance=None):
        if not isinstance(cid_a, str) or not isinstance(cid_b, str):
            return False
        if cid_a == cid_b:
            return True
        if instance is not None:
            return bool(db.execute(
                "SELECT 1 FROM connections a "
                "JOIN current_links cla ON cla.cid = a.id AND cla.instance = ? "
                "JOIN current_links clb ON clb.cid = ? AND clb.instance = ? "
                "JOIN connections b ON b.id = clb.cid "
                "WHERE a.id = ? AND a.label LIKE 'Gemini%' AND b.label LIKE 'Gemini%' LIMIT 1",
                (instance, cid_b, instance, cid_a),
            ).fetchone())
        return bool(db.execute(
            "SELECT 1 FROM connections a "
            "JOIN current_links cla ON cla.cid = a.id "
            "JOIN current_links clb ON clb.cid = ? AND clb.instance = cla.instance "
            "JOIN connections b ON b.id = clb.cid "
            "WHERE a.id = ? AND a.label LIKE 'Gemini%' AND b.label LIKE 'Gemini%' LIMIT 1",
            (cid_b, cid_a),
        ).fetchone())

    @classmethod
    def approval_accessible(cls, db, row, cid, *, session=None):
        if row["cid"] == cid:
            return True
        if not session or not session.get("token"):
            return False
        row_token = row["session_token"]
        if row_token is None and row["snapshot"]:
            try:
                snap = json.loads(row["snapshot"])
            except ValueError:
                snap = None
            if isinstance(snap, dict) and isinstance(snap.get("session"), dict):
                row_token = snap["session"].get("token")
        if not row_token or row_token != session["token"]:
            return False
        return (
            cls.is_gemini_sibling(db, cid, row["cid"], instance=row["instance"])
            and cls.resolve_chat_session(db, cid, row_token) is not None
        )

    def chat_ticket(self, instance, cid, path, draft_token=None, *, lookup_only=False):
        """Local control plane only. The first registration opts this connection into ticket checks."""
        permanent = isinstance(path, str) and re.fullmatch(r"/(?:u/\d+/)?app/[\w-]{1,160}", path)
        if not permanent and not (isinstance(path, str) and re.fullmatch(r"draft:[0-9a-f-]{36}", path)):
            raise Problem("invalid_request", self._text("session.invalid_path"))
        if not isinstance(cid, str) or (draft_token is not None and not isinstance(draft_token, str)):
            raise Problem("invalid_request", self._text("session.invalid_connection_or_draft"))
        with self.tx() as db:
            if not db.execute("SELECT 1 FROM current_links WHERE instance=? AND cid=?", (instance, cid)).fetchone():
                raise Problem("not_found", self._text("session.connection_unavailable"))
            row = db.execute(
                "SELECT token, mode, project, revision FROM chat_sessions WHERE cid=? AND chat_path=?", (cid, path)
            ).fetchone()
            if row:
                if draft_token and row["token"] != draft_token:
                    raise Problem("conflict", self._text("session.draft_mismatch"))
                return {
                    "sessionToken": row["token"],
                    "mode": row["mode"],
                    "project": row["project"],
                    "revision": row["revision"],
                }
            if lookup_only:
                return {"sessionToken": None}
            is_gemini_target = bool(
                db.execute("SELECT 1 FROM connections WHERE id=? AND label LIKE 'Gemini%'", (cid,)).fetchone()
            )
            if draft_token:
                draft = self.get_chat_session(db, cid, draft_token)
                if draft and draft["path"].startswith("draft:"):
                    if permanent:
                        db.execute("UPDATE chat_sessions SET chat_path=? WHERE cid=? AND token=?", (path, cid, draft_token))
                        for tbl in ("active_tool_calls", "last_tool_calls"):
                            db.execute(f"UPDATE {tbl} SET chat_path=? WHERE instance=? AND chat_path=?",
                                       (path, instance, draft["path"]))
                    return {
                        "sessionToken": draft_token,
                        "mode": draft["mode"],
                        "project": draft["project"],
                        "revision": draft["revision"],
                    }
                if permanent and is_gemini_target:
                    prior = db.execute(
                        "SELECT cs.cid, cs.chat_path, cs.token, cs.mode, cs.project, cs.revision, src.label "
                        "FROM chat_sessions cs "
                        "LEFT JOIN connections src ON src.id = cs.cid "
                        "WHERE cs.token = ? LIMIT 1",
                        (draft_token,),
                    ).fetchone()
                    if prior is None:
                        # Token is unknown in local DB (e.g. after DB reset / reinstall);
                        # mint a fresh server-generated ticket instead of deadlocking the chat.
                        token = self._generate_session_ticket()
                        db.execute(
                            "INSERT INTO chat_sessions(cid,chat_path,token,mode,revision) VALUES (?,?,?,'inherit',1)",
                            (cid, path, token),
                        )
                        return {"sessionToken": token, "mode": "inherit", "project": None, "revision": 1}
                    src_is_gemini = isinstance(prior["label"], str) and prior["label"].startswith("Gemini")
                    if src_is_gemini and (prior["chat_path"] == path or prior["chat_path"].startswith("draft:")):
                        prior_active = bool(
                            db.execute(
                                "SELECT 1 FROM current_links WHERE instance=? AND cid=?",
                                (instance, prior["cid"]),
                            ).fetchone()
                        )
                        if prior_active:
                            # Keep active same-instance sibling ownership consistent; only promote draft paths.
                            if prior["chat_path"].startswith("draft:"):
                                existing_perm = db.execute(
                                    "SELECT token FROM chat_sessions WHERE cid=? AND chat_path=?",
                                    (prior["cid"], path),
                                ).fetchone()
                                if existing_perm and existing_perm["token"] != draft_token:
                                    raise Problem("conflict", self._text("session.draft_mismatch"))
                                db.execute(
                                    "UPDATE chat_sessions SET chat_path=? WHERE cid=? AND token=?",
                                    (path, prior["cid"], draft_token),
                                )
                                for tbl in ("active_tool_calls", "last_tool_calls"):
                                    db.execute(
                                        f"UPDATE {tbl} SET chat_path=? WHERE instance=? AND chat_path=?",
                                        (path, instance, prior["chat_path"]),
                                    )
                            return {
                                "sessionToken": draft_token,
                                "mode": prior["mode"],
                                "project": prior["project"],
                                "revision": prior["revision"],
                            }
                        # Explicit local owner recovery (e.g. after Quick Tunnel restart / re-pair):
                        # rebind this chat's existing Gemini ticket, session mode & bound project to the active connection.
                        db.execute(
                            "UPDATE chat_sessions SET cid=?, chat_path=? WHERE token=?",
                            (cid, path, draft_token),
                        )
                        self._migrate_session_owner(db, instance, prior["cid"], cid, draft_token)
                        if prior["chat_path"].startswith("draft:"):
                            for tbl in ("active_tool_calls", "last_tool_calls"):
                                db.execute(
                                    f"UPDATE {tbl} SET chat_path=? WHERE instance=? AND chat_path=?",
                                    (path, instance, prior["chat_path"]),
                                )
                        return {
                            "sessionToken": draft_token,
                            "mode": prior["mode"],
                            "project": prior["project"],
                            "revision": prior["revision"],
                        }
                key = "session.ticket_mismatch" if permanent else "session.draft_wrong_connection"
                raise Problem("conflict", self._text(key))
            if permanent and is_gemini_target:
                stale = db.execute(
                    "SELECT cs.cid, cs.token, cs.mode, cs.project, cs.revision "
                    "FROM chat_sessions cs "
                    "JOIN connections src ON src.id = cs.cid "
                    "WHERE cs.chat_path = ? AND src.label LIKE 'Gemini%' "
                    "AND cs.cid NOT IN (SELECT cid FROM current_links WHERE instance = ?) "
                    "ORDER BY cs.rowid DESC LIMIT 1",
                    (path, instance),
                ).fetchone()
                if stale:
                    db.execute("UPDATE chat_sessions SET cid=? WHERE token=?", (cid, stale["token"]))
                    self._migrate_session_owner(db, instance, stale["cid"], cid, stale["token"])
                    return {
                        "sessionToken": stale["token"],
                        "mode": stale["mode"],
                        "project": stale["project"],
                        "revision": stale["revision"],
                    }
            token = self._generate_session_ticket()
            db.execute(
                "INSERT INTO chat_sessions(cid,chat_path,token,mode,revision) VALUES (?,?,?,'inherit',1)",
                (cid, path, token),
            )
            return {"sessionToken": token, "mode": "inherit", "project": None, "revision": 1}

    @staticmethod
    def get_chat_session(db, cid, token):
        if not isinstance(token, str):
            return None
        row = db.execute(
            "SELECT cid, chat_path, token, mode, project, revision FROM chat_sessions WHERE cid=? AND token=?", (cid, token)
        ).fetchone()
        if not row:
            return None
        return {
            "cid": row["cid"],
            "path": row["chat_path"],
            "token": row["token"],
            "mode": row["mode"],
            "project": row["project"],
            "revision": row["revision"],
        }

    @classmethod
    def resolve_chat_session(cls, db, cid, token):
        if session := cls.get_chat_session(db, cid, token):
            return session
        if isinstance(token, str) and token:
            row = db.execute(
                "SELECT cs.cid, cs.chat_path, cs.token, cs.mode, cs.project, cs.revision "
                "FROM chat_sessions cs "
                "JOIN connections target ON target.id=? "
                "JOIN current_links cl_target ON cl_target.cid=target.id "
                "JOIN current_links cl_src ON cl_src.cid=cs.cid AND cl_src.instance=cl_target.instance "
                "JOIN connections src ON src.id=cs.cid "
                "WHERE cs.token=? AND target.label LIKE 'Gemini%' AND src.label LIKE 'Gemini%' "
                "LIMIT 1",
                (cid, token),
            ).fetchone()
            if row:
                return {
                    "cid": row["cid"],
                    "path": row["chat_path"],
                    "token": row["token"],
                    "mode": row["mode"],
                    "project": row["project"],
                    "revision": row["revision"],
                }
        return None

    @staticmethod
    def get_chat_session_any(db, cid, token):
        """Like get_chat_session but tolerates the ticket living under a sibling
        Gemini link: prefer exact (cid, token), then fall back to any Gemini link
        holding the same token. Non-Gemini links stay isolated."""
        exact = Store.get_chat_session(db, cid, token)
        if exact:
            return exact
        if not isinstance(token, str) or not token:
            return None
        row = db.execute(
            "SELECT cs.chat_path, cs.token, cs.mode, cs.revision "
            "FROM chat_sessions cs JOIN connections src ON src.id=cs.cid "
            "JOIN connections target ON target.id=? "
            "WHERE cs.token=? AND src.label LIKE 'Gemini%' AND target.label LIKE 'Gemini%' "
            "LIMIT 1",
            (cid, token),
        ).fetchone()
        if not row:
            return None
        return {"path": row["chat_path"], "token": row["token"], "mode": row["mode"], "revision": row["revision"]}

    def check_chat_ticket(self, cid, token):
        with self.read_tx() as db:
            if token is None and not db.execute("SELECT 1 FROM chat_sessions WHERE cid=? LIMIT 1", (cid,)).fetchone():
                return None
            if session := self.resolve_chat_session(db, cid, token):
                return session
        raise PermissionError(self._text("session.ticket_required"))

    def _stale_session_approvals(self, db, instance, token):
        for apr in db.execute(
            "SELECT * FROM approvals WHERE instance=? AND status IN ('pending','approved')", (instance,)
        ).fetchall():
            if apr["session_token"] == token:
                self.finish(db, apr, "stale", self._text("activity.session_changed"))
                continue
            try:
                snap = json.loads(apr["snapshot"]) if apr["snapshot"] else None
            except ValueError:
                snap = None
            if isinstance(snap, dict) and isinstance(snap.get("session"), dict) and snap["session"].get("token") == token:
                self.finish(db, apr, "stale", self._text("activity.session_changed"))

    def set_chat_mode(self, instance, cid, path, mode):
        if not isinstance(cid, str) or not isinstance(path, str) or mode not in SESSION_MODES:
            raise Problem("invalid_request", self._text("session.invalid_mode"))
        with self.tx() as db:
            if not db.execute("SELECT 1 FROM current_links WHERE instance=? AND cid=?", (instance, cid)).fetchone():
                raise Problem("not_found", self._text("session.connection_unavailable"))
            row = db.execute(
                "UPDATE chat_sessions SET mode=?, revision=revision+1 WHERE cid=? AND chat_path=? "
                "RETURNING token, mode, project, revision",
                (mode, cid, path),
            ).fetchone()
            if not row:
                raise Problem("not_found", self._text("session.no_ticket"))
            self._stale_session_approvals(db, instance, row["token"])
            return {
                "cid": cid,
                "path": path,
                "mode": row["mode"],
                "project": row["project"],
                "revision": row["revision"],
            }

    def set_chat_project(self, instance, cid, path, project, *, projects=None):
        if not isinstance(cid, str) or not isinstance(path, str) or (project is not None and not isinstance(project, str)):
            raise Problem("invalid_request", self._text("session.invalid_project"))
        bound = project.strip() if isinstance(project, str) else None
        if not bound:
            bound = None
        if bound is not None and projects is not None and bound not in projects:
            raise Problem("not_found", self._text("workspace.not_found", project_id=bound))
        with self.tx() as db:
            if not db.execute("SELECT 1 FROM current_links WHERE instance=? AND cid=?", (instance, cid)).fetchone():
                raise Problem("not_found", self._text("session.connection_unavailable"))
            row = db.execute(
                "UPDATE chat_sessions SET project=?, revision=revision+1 WHERE cid=? AND chat_path=? "
                "RETURNING token, mode, project, revision",
                (bound, cid, path),
            ).fetchone()
            if not row:
                raise Problem("not_found", self._text("session.no_ticket"))
            self._stale_session_approvals(db, instance, row["token"])
            return {
                "cid": cid,
                "path": path,
                "mode": row["mode"],
                "project": row["project"],
                "revision": row["revision"],
            }

    def list_chat_sessions(self, instance, chat_path: str | None = None):
        with self.read_tx() as db:
            select = (
                "SELECT cid, chat_path, mode, project, revision FROM chat_sessions "
                "WHERE cid IN (SELECT cid FROM current_links WHERE instance=?) "
                "AND chat_path NOT LIKE 'draft:%'"
            )
            rows = list(db.execute(select + " ORDER BY rowid DESC LIMIT 50", (instance,)).fetchall())
            if isinstance(chat_path, str) and chat_path and not chat_path.startswith("draft:"):
                seen = {(r["cid"], r["chat_path"]) for r in rows}
                extra = db.execute(
                    select + " AND chat_path=? ORDER BY rowid DESC",
                    (instance, chat_path),
                ).fetchall()
                for r in extra:
                    key = (r["cid"], r["chat_path"])
                    if key not in seen:
                        rows.append(r)
                        seen.add(key)
            return [
                {
                    "cid": r["cid"],
                    "path": r["chat_path"],
                    "mode": r["mode"],
                    "project": r["project"],
                    "revision": r["revision"],
                }
                for r in rows
            ]

    # === 用量计量（估算 + 校准）===
    # Gemini 网页/订阅不暴露 token 计数，这里按公开 API 价格做等价估算：
    # 字符数 / CHARS_PER_TOKEN 估 token，再按 Hydrogen 官方价换算美元。
    CHARS_PER_TOKEN = 3.5
    USD_PER_M_INPUT = 1.50
    USD_PER_M_OUTPUT = 7.50

    @classmethod
    def _estimate_usage(cls, arguments, result):
        def serial(value):
            try:
                return json.dumps(value, ensure_ascii=False, default=str)
            except Exception:
                return str(value)

        in_chars = len(serial(arguments))
        out_chars = len(serial(result))
        in_tokens = max(1, round(in_chars / cls.CHARS_PER_TOKEN))
        out_tokens = max(1, round(out_chars / cls.CHARS_PER_TOKEN))
        usd = (in_tokens / 1_000_000 * cls.USD_PER_M_INPUT +
               out_tokens / 1_000_000 * cls.USD_PER_M_OUTPUT)
        return in_chars, out_chars, in_tokens, out_tokens, round(usd, 6)

    def record_usage(self, cid, chat_path, action, arguments, result):
        if not isinstance(cid, str) or not isinstance(action, str):
            return
        in_chars, out_chars, in_tokens, out_tokens, usd = self._estimate_usage(arguments, result)
        with self.tx() as db:
            db.execute(
                "INSERT INTO usage_ledger(cid,chat_path,action,in_chars,out_chars,in_tokens,out_tokens,usd,created) "
                "VALUES (?,?,?,?,?,?,?,?,?)",
                (cid, chat_path or "", action, in_chars, out_chars, in_tokens, out_tokens, usd, time.time()),
            )

    def add_usage_snapshot(self, cid, five_h, weekly, resets_five=None, resets_weekly=None):
        if not isinstance(cid, str):
            return
        def pct(v):
            return v if isinstance(v, (int, float)) and 0 <= v <= 1 else None
        with self.tx() as db:
            db.execute(
                "INSERT INTO usage_snapshots(cid,five_h,weekly,resets_five,resets_weekly,created) "
                "VALUES (?,?,?,?,?,?)",
                (cid, pct(five_h), pct(weekly), resets_five, resets_weekly, time.time()),
            )

    def usage_calibration(self, cid):
        """用额度百分比的真实涨幅 ÷ 同期估算美元，学出 k（每 $1 等价对应的百分比涨幅）。
        只取两次快照间有 Bridge 活动且百分比单调上升的窗口，避免噪声。"""
        with self.tx() as db:
            snaps = db.execute(
                "SELECT five_h, weekly, created FROM usage_snapshots "
                "WHERE cid=? ORDER BY created", (cid,)
            ).fetchall()
            if len(snaps) < 2:
                return None
            ks = []
            for prev, cur in zip(snaps, snaps[1:]):
                if prev["five_h"] is None or cur["five_h"] is None:
                    continue
                delta = cur["five_h"] - prev["five_h"]
                # 重置（新 5h 窗口）时百分比会回落，跳过
                if delta <= 0:
                    continue
                usd = db.execute(
                    "SELECT COALESCE(SUM(usd),0) AS s, COUNT(*) AS n FROM usage_ledger "
                    "WHERE cid=? AND created>? AND created<=?",
                    (cid, prev["created"], cur["created"]),
                ).fetchone()
                if not usd or usd["n"] == 0 or usd["s"] <= 0:
                    continue
                ks.append((delta / usd["s"], delta, usd["s"]))
            if not ks:
                return None
            vals = sorted(k for k, _, _ in ks)
            k = vals[len(vals) // 2]  # 中位数，抗离群
            return {"k": k, "windows": len(ks),
                    "pct_per_usd": round(k * 100, 3), "usd_per_pct": round(1 / k / 100, 6) if k else None}

    def usage_report(self, cid=None, since=None):
        """按账号/会话汇总用量，含估算、API 等价美元、校准后的百分比与周期当量。"""
        with self.tx() as db:
            params = []
            where = []
            if cid:
                where.append("cid=?")
                params.append(cid)
            if since:
                where.append("created>=?")
                params.append(since)
            clause = (" WHERE " + " AND ".join(where)) if where else ""
            rows = db.execute(
                "SELECT cid, chat_path, action, COUNT(*) AS calls, "
                "SUM(in_chars) AS in_chars, SUM(out_chars) AS out_chars, "
                "SUM(in_tokens) AS in_tokens, SUM(out_tokens) AS out_tokens, "
                "SUM(usd) AS usd FROM usage_ledger" + clause +
                " GROUP BY cid, chat_path, action ORDER BY cid, usd DESC",
                params,
            ).fetchall()
        result = []
        cal_cache = {}
        for r in rows:
            key = r["cid"]
            if key not in cal_cache:
                cal_cache[key] = self.usage_calibration(key)
            cal = cal_cache[key]
            k = cal["k"] if cal else None
            usd = r["usd"] or 0
            pct = usd * k if k else None
            result.append({
                "cid": r["cid"],
                "session": r["chat_path"],
                "action": r["action"],
                "calls": r["calls"],
                "in_chars": r["in_chars"], "out_chars": r["out_chars"],
                "in_tokens": r["in_tokens"], "out_tokens": r["out_tokens"],
                "usd_equiv": round(usd, 4),
                "pct_5h_est": round(pct * 100, 2) if pct is not None else None,
                "cycles_5h_est": round(pct, 4) if pct is not None else None,
                "calibrated": bool(cal),
            })
        return result

    @staticmethod
    def _previous_week_window(week_reset=None):
        """上一完整额度周的 [start, end) 时间戳（秒）。

        Gemini 的每周额度有固定重置时间，前端把下次重置时间传进来；
        没有则用本地周一 00:00 作为边界。
        """
        try:
            end = float(week_reset) if week_reset else 0.0
        except (TypeError, ValueError):
            end = 0.0
        if not end or end <= 0:
            now = time.time()
            lt = time.localtime(now)
            end = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1))
            end -= lt.tm_wday * 86400
        return end - 14 * 86400, end - 7 * 86400

    def usage_summary(self, cid, chat_path=None, week_reset=None):
        """Compact totals for the island tooltip: account-wide and per-session.

        Tool calls and quota snapshots can land on different Gemini OAuth links
        of the same account (re-links / multi-account). Aggregate across all
        Gemini links so the numbers match what the island shows; CLI and other
        non-Gemini links are excluded by the label filter.
        """
        with self.tx() as db:
            gemini_scope = ("cid IN (SELECT id FROM connections WHERE label LIKE 'Gemini%')")
            def total(where, params):
                r = db.execute(
                    "SELECT COALESCE(SUM(calls),0) AS calls, COALESCE(SUM(in_tokens),0) AS in_tokens, "
                    "COALESCE(SUM(out_tokens),0) AS out_tokens, COALESCE(SUM(usd),0) AS usd "
                    "FROM (SELECT COUNT(*) AS calls, SUM(in_tokens) AS in_tokens, "
                    "SUM(out_tokens) AS out_tokens, SUM(usd) AS usd FROM usage_ledger WHERE " + where + ")",
                    params,
                ).fetchone()
                return {
                    "calls": r["calls"], "in_tokens": r["in_tokens"],
                    "out_tokens": r["out_tokens"], "usd": round(r["usd"], 4),
                }
            account = total(gemini_scope, ())
            session = total(gemini_scope + " AND chat_path=?", (chat_path,)) if chat_path else {
                "calls": 0, "in_tokens": 0, "out_tokens": 0, "usd": 0.0,
            }
            week_start, week_end = self._previous_week_window(week_reset)
            previous_week = total(
                gemini_scope + " AND created>=? AND created<?",
                (week_start, week_end),
            )
            return {
                "account": account,
                "session": session,
                "previous_week": previous_week,
                "previous_week_window": {"from": week_start, "to": week_end},
            }

    def usage_telemetry(self, cid, chat_path=None, days=182, week_reset=None):
        """只读遥测汇总（供 prism-web 仪表盘与近 6 个月热力图使用）。

        只返回数据库真实存在的统计值；缺失指标（如缓存命中率、最近模型）显式返回 None。
        """
        summary = self.usage_summary(cid, chat_path=chat_path, week_reset=week_reset)
        try:
            span_days = max(1, min(366, int(days)))
        except (TypeError, ValueError):
            span_days = 182
        since_ts = time.time() - span_days * 86400
        with self.tx() as db:
            gemini_scope = "cid IN (SELECT id FROM connections WHERE label LIKE 'Gemini%')"
            agg = db.execute(
                "SELECT COUNT(DISTINCT CASE WHEN chat_path <> '' THEN chat_path END) AS sessions, "
                "COUNT(*) AS calls, "
                "COALESCE(SUM(in_tokens + out_tokens), 0) AS total_tokens, "
                "COUNT(DISTINCT date(created, 'unixepoch', 'localtime')) AS active_days "
                "FROM usage_ledger WHERE " + gemini_scope
            ).fetchone()
            daily_rows = db.execute(
                "SELECT date(created, 'unixepoch', 'localtime') AS day, "
                "COUNT(*) AS calls, "
                "COALESCE(SUM(in_tokens + out_tokens), 0) AS tokens, "
                "COALESCE(SUM(usd), 0) AS usd "
                "FROM usage_ledger WHERE " + gemini_scope + " AND created>=? "
                "GROUP BY day ORDER BY day ASC",
                (since_ts,),
            ).fetchall()
            snap = db.execute(
                "SELECT five_h, weekly, resets_five, resets_weekly, created "
                "FROM usage_snapshots WHERE " + gemini_scope + " ORDER BY created DESC LIMIT 1"
            ).fetchone()
        daily = [
            {
                "date": r["day"],
                "calls": int(r["calls"] or 0),
                "tokens": int(r["tokens"] or 0),
                "usd": round(float(r["usd"] or 0.0), 4),
            }
            for r in daily_rows
            if r["day"]
        ]
        quota = (
            {
                "fiveH": snap["five_h"],
                "weekly": snap["weekly"],
                "resetsFive": snap["resets_five"],
                "resetsWeekly": snap["resets_weekly"],
                "updatedAt": snap["created"],
            }
            if snap
            else None
        )
        return {
            **summary,
            "sessions": int(agg["sessions"] or 0) if agg else 0,
            "messages": int(agg["calls"] or 0) if agg else 0,
            "totalTokens": int(agg["total_tokens"] or 0) if agg else 0,
            "activeDays": int(agg["active_days"] or 0) if agg else 0,
            "cacheHitRate": None,
            "recentModel": None,
            "quota": quota,
            "daily": daily,
            "days": span_days,
        }

    def register_catalog(self, instance, config, links):
        with self.tx() as db:
            # A previous server could have exited during an invocation.
            db.execute("DELETE FROM active_tool_calls WHERE instance=?", (instance,))
            db.execute("DELETE FROM local_job_controls WHERE instance=?", (instance,))
            db.execute("DELETE FROM current_links WHERE instance<>?", (instance,))
            for row in db.execute(
                "SELECT * FROM approvals WHERE instance<>? AND status IN ('pending','approved')",
                (instance,),
            ).fetchall():
                self.finish(db, row, "stale", self._text("activity.connection_changed"))
            previous = db.execute("SELECT data FROM catalogs WHERE instance=?", (instance,)).fetchone()
            if previous:
                old = json.loads(previous["data"])
                if old.get("plugins", []) != config.get("plugins", []):
                    self.reset_plugin_grants(db, links)
                for project, spec in old["projects"].items():
                    if spec != config["projects"].get(project):
                        for cid in links:
                            policy = {key: "deny" for key in KEYS}
                            policy.update(
                                connectionId=cid,
                                tasks={},
                                plugins={},
                                command="deny",
                                commandAllowPrefixes=[],
                            )
                            db.execute(
                                "UPDATE policies SET revision=revision+1,data=? WHERE cid=? AND project=?",
                                (json.dumps(policy), cid, project),
                            )
                        rows = db.execute(
                            "SELECT * FROM approvals WHERE instance=? AND project=? AND status IN ('pending','approved')",
                            (instance, project),
                        ).fetchall()
                        for row in rows:
                            self.finish(db, row, "stale", self._text("activity.project_changed"))
            db.execute("INSERT OR REPLACE INTO catalogs VALUES (?,?)", (instance, json.dumps(config)))

    def reset_plugin_grants(self, db, links):
        for cid in links:
            for row in db.execute("SELECT * FROM policies WHERE cid=?", (cid,)).fetchall():
                policy = json.loads(row["data"])
                if policy.get("plugins"):
                    policy["plugins"] = {}
                    db.execute(
                        "UPDATE policies SET revision=revision+1,data=? WHERE cid=? AND project=?",
                        (json.dumps(policy), cid, row["project"]),
                    )
                    self.stale_approvals(db, cid, row["project"])

    def catalog(self, instance):
        with self.read_tx() as db:
            row = db.execute("SELECT data FROM catalogs WHERE instance=?", (instance,)).fetchone()
        if not row:
            raise Problem("unavailable", self._text("approval.catalog_unavailable"))
        return json.loads(row[0])

    def sync_links(self, instance, links):
        with self.tx() as db:
            db.execute("DELETE FROM current_links WHERE instance=?", (instance,))
            db.executemany("INSERT OR REPLACE INTO connections VALUES (?,?)", links.items())
            db.executemany("INSERT INTO current_links VALUES (?,?)", ((instance, cid) for cid in links))

    @staticmethod
    def policy(db, cid, project):
        row = db.execute(
            "SELECT revision,data FROM policies WHERE cid=? AND project=?", (cid, project)
        ).fetchone()
        return (row[0], json.loads(row[1])) if row else (0, {})

    def save(self, project, policy, revision, projects, plugins, *, commands=False):
        if not isinstance(project, str) or project not in projects or not isinstance(policy, dict):
            raise Problem("invalid_policy", self._text("approval.invalid_policy"))
        tasks = policy.get("tasks")
        plugin_modes = policy.get("plugins")
        required = KEYS | {"tasks", "plugins", "connectionId"}
        allowed = required | ({"command", "commandAllowPrefixes"} if commands else set())
        if (
            not required <= set(policy) <= allowed
            or type(revision) is not int
            or not isinstance(policy["connectionId"], str)
            or any(policy[k] not in MODES for k in KEYS)
            or ("command" in policy and policy["command"] not in MODES)
            or ("commandAllowPrefixes" in policy and not valid_prefixes(policy["commandAllowPrefixes"]))
            or not isinstance(tasks, dict)
            or set(tasks) - set(projects[project]["tasks"])
            or any(v not in MODES for v in tasks.values())
            or not isinstance(plugin_modes, dict)
            or set(plugin_modes) - plugins
            or any(v not in MODES for v in plugin_modes.values())
        ):
            raise Problem("invalid_policy", self._text("approval.invalid_policy_options"))
        cid = policy["connectionId"]
        with self.tx() as db:
            if not db.execute("SELECT 1 FROM current_links WHERE cid=?", (cid,)).fetchone():
                raise Problem("unknown_connection", self._text("approval.unknown_connection"))
            saved_revision, previous = self.policy(db, cid, project)
            if saved_revision != revision:
                raise Problem("revision_conflict", self._text("approval.policy_revision_conflict"))
            policy = dict(policy)
            if commands:
                policy.setdefault("command", previous.get("command", "ask"))
                policy.setdefault("commandAllowPrefixes", previous.get("commandAllowPrefixes", []))
            db.execute(
                "INSERT OR REPLACE INTO policies VALUES (?,?,?,?)",
                (cid, project, revision + 1, json.dumps(policy)),
            )
            self.event(
                db,
                None,
                cid,
                project,
                "policy.save",
                "succeeded",
                self._text("activity.policy_saved", revision=revision + 1),
            )
            self.stale_approvals(db, cid, project)
        return {"projectId": project, "policy": policy, "revision": revision + 1}

    def stale_approvals(self, db, cid, project, keep=None):
        for row in db.execute(
            """SELECT * FROM approvals
            WHERE cid=? AND project=? AND status IN ('pending','approved') AND id IS NOT ?""",
            (cid, project, keep),
        ).fetchall():
            self.finish(db, row, "stale", self._text("approval.policy_changed"))

    @staticmethod
    def event(db, aid, cid, project, action, status, summary, log=None):
        db.execute(
            "INSERT INTO activity(aid,cid,project,action,status,created,summary,log) VALUES (?,?,?,?,?,?,?,?)",
            (aid, cid, project, action, status, time.time(), summary, log),
        )

    def finish(self, db, row, status, summary, result=None, log=None):
        db.execute(
            """UPDATE approvals SET status=?,result=?,
               impact=coalesce(json_extract(snapshot,'$.displayImpact'),impact),
               args=NULL,snapshot=NULL WHERE id=?""",
            (status, result, row["id"]),
        )
        self.event(db, row["id"], row["cid"], row["project"], row["action"], status, summary, log)

    def expire(self, db):
        for row in db.execute(
            "SELECT * FROM approvals WHERE expires<=? AND status IN ('pending','approved')",
            (time.time(),),
        ).fetchall():
            self.finish(db, row, "expired", self._text("activity.expired"))

    def expire_if_needed(self):
        with self.read_tx() as db:
            has_expired = db.execute(
                "SELECT 1 FROM approvals WHERE expires<=? AND status IN ('pending','approved') LIMIT 1",
                (time.time(),),
            ).fetchone() is not None
        if has_expired:
            with self.tx() as db:
                self.expire(db)

    def enqueue(
        self, db, instance, cid, project, action, targets, impact, diff, args, signature, revision,
        *, project_asks=True, display_impact=None, lang=None,
    ):
        self.expire(db)
        if (
            db.execute(
                "SELECT count(*) FROM approvals WHERE status IN ('pending','approved','running')"
            ).fetchone()[0]
            >= 64
        ):
            raise Problem("queue_full", self._text("approval.queue_full"))
        if isinstance(signature, dict) and signature.get("permissions"):
            lang = lang or self.language()
            options = []
            if project_asks:
                if action == "run_command":
                    _, policy = self.policy(db, cid, project)
                    options = command_allow_options(
                        command_prefix(args["command"]), policy.get("commandAllowPrefixes", []), lang=lang,
                    )
                else:
                    options = [{
                        "decision": "allow_all",
                        "label": t("approval.allow_all.label", lang=lang),
                        "hint": t("approval.allow_all.hint", lang=lang),
                    }]
            signature = dict(signature, allowOptions=options)
            if display_impact is not None and display_impact != impact:
                # Keep impact itself stable for execution revalidation, including older approvals.
                signature["displayImpact"] = display_impact
        aid, now = uuid.uuid4().hex, time.time()
        sess_token = (
            signature["session"].get("token")
            if isinstance(signature, dict) and isinstance(signature.get("session"), dict)
            else None
        )
        db.execute(
            "INSERT INTO approvals"
            "(id,instance,cid,project,action,targets,impact,diff,args,snapshot,revision,created,expires,status,result,session_token) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?)",
            (
                aid,
                instance,
                cid,
                project,
                action,
                json.dumps(targets),
                impact,
                diff,
                json.dumps(args),
                json.dumps(signature),
                revision,
                now,
                now + TTL,
                "pending",
                sess_token,
            ),
        )
        self.event(db, aid, cid, project, action, "pending", display_impact if display_impact is not None else impact)
        return aid

    @staticmethod
    def item(row):
        item = {
            "id": row["id"],
            "connectionId": row["cid"],
            "source": row["label"],
            "action": row["action"],
            "projectId": row["project"],
            "targets": json.loads(row["targets"]),
            "diff": row["diff"],
            "impact": row["display_impact"] if row["display_impact"] is not None else row["impact"],
            "createdAt": stamp(row["created"]),
            "expiresAt": stamp(row["expires"]),
            "status": "running" if row["status"] == "approved" else row["status"],
        }
        if row["status"] == "pending":
            item["allowOptions"] = json.loads(row["allow_options"] or "[]")
        if row["action"] == "run_command" and row["args"]:
            command = json.loads(row["args"])["command"]
            item.update(command=command, cwd=item["targets"][0], risk="normal" if command_prefix(command) else "high")
            if row["reply_notice"]:
                item["impact"] += " · " + row["reply_notice"]
        return item

    def decide(self, aid, decision, cid=None, *, instance=None, session=None):
        state = {
            "allow_once": "approved",
            "allow_similar": "approved",
            "allow_all": "approved",
            "deny": "denied",
            "cancel": "cancelled",
        }.get(decision)
        if not state or (cid is not None and decision != "cancel"):
            raise Problem("invalid_decision", self._text("approval.invalid_decision"))
        with self.tx() as db:
            self.expire(db)
            query = """SELECT a.*,json_extract(a.snapshot,'$.replyNotice') AS reply_notice,
                              json_extract(a.snapshot,'$.displayImpact') AS display_impact,c.label
                       FROM approvals a JOIN connections c ON c.id=a.cid WHERE a.id=?"""
            row = db.execute(query, (aid,)).fetchone()
            if not row or (cid is not None and not self.approval_accessible(db, row, cid, session=session)) or (
                instance is not None and row["instance"] != instance
            ):
                raise Problem("not_found", self._text("approval.unknown_request"))
            if row["status"] != "pending" and not (
                state == "cancelled" and row["status"] == "approved"
            ):
                raise Problem("already_decided", self._text("approval.already_decided"))
            if decision in ("allow_all", "allow_similar"):
                self.allow_all(db, row, instance, decision)
            elif state == "approved":
                db.execute("UPDATE approvals SET status=? WHERE id=?", (state, aid))
                self.event(
                    db, aid, row["cid"], row["project"], row["action"], "approved",
                    self._text("activity.allow_once"),
                )
            else:
                key = "activity.denied" if state == "denied" else "activity.cancelled"
                self.finish(db, row, state, self._text(key))
            return self.item(db.execute(query, (aid,)).fetchone())

    def allow_all(self, db, row, instance, decision="allow_all"):
        aid, cid, project = row["id"], row["cid"], row["project"]
        if row["instance"] != instance or not db.execute(
            "SELECT 1 FROM current_links WHERE instance=? AND cid=?", (instance, cid)
        ).fetchone():
            raise Problem("unknown_connection", self._text("approval.connection_unavailable"))

        revision, policy = self.policy(db, cid, project)
        if revision != row["revision"]:
            raise Problem("revision_conflict", self._text("approval.policy_changed"))

        snapshot = json.loads(row["snapshot"])
        if not isinstance(snapshot, dict) or not snapshot.get("permissions"):
            raise Problem(
                "approval_refresh_required",
                self._text("approval.legacy"),
            )
        if snapshot.get("allowOptions") == []:
            raise Problem("invalid_decision", self._text("approval.only_once"))

        changed = []
        if row["action"] == "run_command":
            command = json.loads(row["args"])["command"]
            policy = {
                **dict.fromkeys(KEYS, "deny"), "connectionId": cid, "tasks": {},
                "plugins": {}, "command": "ask", "commandAllowPrefixes": [], **policy,
            }
            if policy["command"] != "ask":
                raise Problem("revision_conflict", self._text("approval.command_permission_changed"))
            if decision == "allow_similar":
                prefix = command_prefix(command)
                prefixes = policy["commandAllowPrefixes"]
                if prefix is None or prefix in prefixes or len(prefixes) >= 64:
                    raise Problem("invalid_decision", self._text("approval.command_prefix_ineligible"))
                policy["commandAllowPrefixes"] = [*prefixes, prefix]
                changed.append(self._text("activity.similar_command", prefix=prefix))
            else:
                policy["command"] = "allow"
                changed.append(self._text("activity.all_commands"))
        elif decision == "allow_similar":
            raise Problem("invalid_decision", self._text("approval.simple_commands_only"))
        else:
            for permission in dict.fromkeys(snapshot["permissions"]):
                if permission.startswith("task:"):
                    modes, key = policy["tasks"], permission[5:]
                elif permission.startswith("plugin:"):
                    modes, key = policy["plugins"], permission[7:]
                elif permission in KEYS:
                    modes, key = policy, permission
                else:
                    raise Problem("invalid_policy", self._text("approval.unknown_permission"))
                mode = modes.get(key)
                if mode == "allow":
                    continue
                if mode != "ask":
                    raise Problem("revision_conflict", self._text("approval.required_permissions_changed"))
                modes[key] = "allow"
                changed.append(permission)
            if not changed:
                raise Problem("revision_conflict", self._text("approval.permissions_already_updated"))

        revision += 1
        snapshot["decision"] = decision
        db.execute(
            "INSERT OR REPLACE INTO policies VALUES (?,?,?,?)",
            (cid, project, revision, json.dumps(policy)),
        )
        db.execute(
            "UPDATE approvals SET status='approved',revision=?,snapshot=? WHERE id=?",
            (revision, json.dumps(snapshot), aid),
        )
        self.event(
            db, aid, cid, project, "policy.save", "succeeded",
            self._text("activity.permissions_allowed", permissions=", ".join(changed), revision=revision),
        )
        self.event(
            db, aid, cid, project, row["action"], "approved",
            self._text("activity.allow_all") if decision == "allow_all" else self._text("activity.allow_similar"),
        )
        self.stale_approvals(db, cid, project, keep=aid)

    @staticmethod
    def start_tool_call(db, instance, project, action, summary=None, *, chat_path=None):
        call_id = uuid.uuid4().hex
        db.execute(
            "INSERT INTO active_tool_calls(instance,id,project,action,started,summary,chat_path) VALUES (?,?,?,?,?,?,?)",
            (instance, call_id, project, action, time.time(), summary, chat_path),
        )
        return call_id

    def bind_local_job(self, instance, call_id, approval_id, cid):
        with self.tx() as db:
            db.execute("INSERT INTO local_job_controls(instance,id,approval_id,cid) VALUES (?,?,?,?)",
                       (instance, call_id, approval_id, cid))

    def requested_stops(self, instance):
        with self.read_tx() as db:
            return {row[0] for row in db.execute(
                "SELECT id FROM local_job_controls WHERE instance=? AND requested=1 AND outcome IS NULL",
                (instance,),
            )}

    def stop_call(self, instance, call_id):
        if not isinstance(call_id, str) or len(call_id) != 32:
            raise Problem("invalid_request", self._text("activity.invalid_call_id"))
        with self.tx() as db:
            # Keep completed acknowledgements briefly for concurrent native callers.
            db.execute("DELETE FROM local_job_controls WHERE finished<?",
                       (time.time() - 60,))
            changed = db.execute(
                "UPDATE local_job_controls SET requested=1 WHERE instance=? AND id=? AND outcome IS NULL",
                (instance, call_id),
            ).rowcount
            if not changed:
                raise Problem("not_found", self._text("activity.call_not_stoppable"))
        deadline = time.monotonic() + 8
        with closing(self._connect()) as db:
            while time.monotonic() < deadline:
                row = db.execute("SELECT outcome FROM local_job_controls WHERE instance=? AND id=?",
                                 (instance, call_id)).fetchone()
                if row is None or row[0] is not None:
                    if row and row[0] == "interrupted":
                        return {"id": call_id, "stopped": True, "status": "interrupted"}
                    raise Problem("already_finished", self._text("activity.job_already_finished"))
                time.sleep(.04)
        raise Problem("stop_pending", self._text("activity.stop_pending"))

    def finish_tool_call(self, instance, call_id, status, *, background=False):
        with self.tx() as db:
            row = db.execute(
                "SELECT project,action,summary,chat_path FROM active_tool_calls WHERE instance=? AND id=?",
                (instance, call_id),
            ).fetchone()
            if row is not None:
                if background:
                    job = db.execute("SELECT approval_id,cid FROM local_job_controls WHERE instance=? AND id=?",
                                     (instance, call_id)).fetchone()
                    if job:
                        if job["approval_id"] and status == "interrupted":
                            # The earlier success receipt only returned a background job ID.
                            db.execute("UPDATE approvals SET status=?,result=NULL WHERE id=? AND status='succeeded'",
                                       (status, job["approval_id"]))
                        label = self._text(f"activity.status.{status}")
                        self.event(db, job["approval_id"], job["cid"], row["project"], row["action"],
                                   status, f"{row['action']} · {label}")
                db.execute("DELETE FROM active_tool_calls WHERE instance=? AND id=?", (instance, call_id))
                db.execute("DELETE FROM local_job_controls WHERE instance=? AND id=? AND requested=0",
                           (instance, call_id))
                db.execute("UPDATE local_job_controls SET outcome=?,finished=? WHERE instance=? AND id=?",
                           (status, time.time(), instance, call_id))
                db.execute(
                    "INSERT OR REPLACE INTO last_tool_calls"
                    "(instance,id,project,action,status,finished,summary,chat_path) VALUES (?,?,?,?,?,?,?,?)",
                    (instance, call_id, row["project"], row["action"], status, time.time(), row["summary"], row["chat_path"]),
                )

    def dashboard(self, instance):
        self.expire_if_needed()
        with self.read_tx() as db:
            last = db.execute("SELECT * FROM last_tool_calls WHERE instance=?", (instance,)).fetchone()
            return {
                "activeCalls": [
                    {
                        "id": row["id"], "action": row["action"], "projectId": row["project"],
                        "startedAt": stamp(row["started"]),
                        **({"summary": row["summary"]} if row["summary"] else {}),
                        **({"sessionPath": row["chat_path"]} if row["chat_path"] else {}),
                        **({"stoppable": True} if row["stoppable"] else {}),
                        **({"approvalId": row["approval_id"]} if row["approval_id"] else {}),
                    }
                    for row in db.execute(
                        "SELECT a.*, j.id IS NOT NULL AS stoppable, j.approval_id FROM active_tool_calls a "
                        "LEFT JOIN local_job_controls j USING(instance,id) WHERE a.instance=? ORDER BY a.started DESC,a.id",
                        (instance,),
                    )
                ],
                "lastToolCall": {
                    "id": last["id"], "action": last["action"], "projectId": last["project"],
                    "status": last["status"], "createdAt": stamp(last["finished"]),
                    **({"summary": last["summary"]} if last["summary"] else {}),
                    **({"sessionPath": last["chat_path"]} if last["chat_path"] else {}),
                } if last is not None else None,
                "connections": [
                    dict(r)
                    for r in db.execute(
                        "SELECT * FROM connections WHERE id IN (SELECT cid FROM current_links) ORDER BY label,id"
                    )
                ],
                "policies": [
                    {
                        "projectId": r["project"],
                        "policy": json.loads(r["data"]),
                        "revision": r["revision"],
                    }
                    for r in db.execute(
                        "SELECT * FROM policies WHERE cid IN (SELECT cid FROM current_links)"
                    )
                ],
                "pendingCount": db.execute(
                    "SELECT count(*) FROM approvals WHERE status='pending'"
                ).fetchone()[0],
            }

    def approvals(self, cursor=None):
        bound = self.cursor_bound(cursor, directory=self.directory)
        items, size, last = [], 0, None
        self.expire_if_needed()
        with self.read_tx() as db:
            rows = db.execute(
                """WITH recent AS (
                SELECT rowid AS seq,id,cid,project,action,targets,diff,impact,created,expires,status,
                       json_extract(snapshot,'$.replyNotice') AS reply_notice,
                       json_extract(snapshot,'$.displayImpact') AS display_impact,
                       json_extract(snapshot,'$.allowOptions') AS allow_options,
                       CASE WHEN action='run_command' THEN args END AS args FROM approvals
                ORDER BY (status IN ('pending','approved','running')) DESC,created DESC LIMIT 80)
                SELECT r.*,c.label FROM recent r JOIN connections c ON c.id=r.cid
                WHERE r.seq<? ORDER BY r.seq DESC""",
                (bound,),
            )
            for row in rows:
                item = self.item(row)
                size += len(json.dumps(item))
                if size > 800_000 and items:
                    return {"items": items, "nextCursor": last}
                items.append(item)
                last = str(row["seq"])
        return {"items": items, "nextCursor": None}

    @staticmethod
    def cursor_bound(cursor, *, directory=None):
        if cursor is not None and (
            not isinstance(cursor, str)
            or not cursor.isascii()
            or not cursor.isdigit()
            or len(cursor) > 18
        ):
            raise Problem("invalid_cursor", t("activity.invalid_cursor", directory=directory))
        return int(cursor) if cursor else 2**63 - 1

    def activity(self, cursor):
        bound = self.cursor_bound(cursor, directory=self.directory)
        with self.read_tx() as db:
            rows = db.execute(
                """SELECT a.*,c.label FROM activity a JOIN connections c ON c.id=a.cid
                WHERE seq<? ORDER BY seq DESC LIMIT 31""",
                (bound,),
            ).fetchall()
        return {
            "items": [
                {
                    "id": str(r["seq"]),
                    "approvalId": r["aid"],
                    "connectionId": r["cid"],
                    "source": r["label"],
                    "projectId": r["project"],
                    "action": r["action"],
                    "status": r["status"],
                    "createdAt": stamp(r["created"]),
                    "summary": r["summary"],
                    "log": r["log"],
                }
                for r in rows[:30]
            ],
            "nextCursor": str(rows[29]["seq"]) if len(rows) > 30 else None,
        }
