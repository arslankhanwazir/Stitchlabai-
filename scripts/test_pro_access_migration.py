#!/usr/bin/env python3
"""Exercise the Cloudflare D1 schema and SQL patterns using Python's SQLite engine."""
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "migrations" / "0001_pro_access.sql"

REDEEM_SQL = (
    "UPDATE pro_access_codes "
    "SET redeemed_at = ?, entitlement_expires_at = ? "
    "WHERE code_hash = ? AND redeemed_at IS NULL AND plan = 'pro_studio_pass' "
    "AND activation_expires_at > ? AND revoked_at IS NULL "
    "RETURNING id, entitlement_expires_at"
)
ATTEMPT_SQL = (
    "INSERT INTO pro_access_attempts (client_hash, window_started_at, attempts) VALUES (?, ?, 1) "
    "ON CONFLICT(client_hash) DO UPDATE SET "
    "window_started_at = CASE WHEN pro_access_attempts.window_started_at <= ? THEN ? ELSE pro_access_attempts.window_started_at END, "
    "attempts = CASE WHEN pro_access_attempts.window_started_at <= ? THEN 1 ELSE pro_access_attempts.attempts + 1 END "
    "RETURNING attempts"
)


class ProAccessMigrationTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(MIGRATION.read_text(encoding="utf-8"))

    def tearDown(self):
        self.db.close()

    def insert_code(self, code_id, code_hash, now, activation_expiry, plan="pro_studio_pass", revoked_at=None):
        self.db.execute(
            "INSERT INTO pro_access_codes (id, code_hash, plan, created_at, activation_expires_at, revoked_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (code_id, code_hash, plan, now, activation_expiry, revoked_at),
        )
        self.db.commit()

    def test_schema_creates_code_and_attempt_tables(self):
        tables = {
            row["name"]
            for row in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        self.assertIn("pro_access_codes", tables)
        self.assertIn("pro_access_attempts", tables)

    def test_code_redeems_once_into_a_30_day_entitlement(self):
        now = 1_800_000_000
        code_hash = "a" * 64
        self.insert_code("code-1", code_hash, now, now + 90 * 86400)
        first = self.db.execute(REDEEM_SQL, (now, now + 30 * 86400, code_hash, now)).fetchone()
        second = self.db.execute(REDEEM_SQL, (now + 1, now + 30 * 86400 + 1, code_hash, now + 1)).fetchone()
        self.db.commit()
        self.assertEqual(first["id"], "code-1")
        self.assertEqual(first["entitlement_expires_at"], now + 30 * 86400)
        self.assertIsNone(second)

    def test_expired_revoked_and_wrong_plan_codes_cannot_be_redeemed(self):
        now = 1_800_000_000
        self.insert_code("expired", "b" * 64, now, now - 1)
        self.insert_code("revoked", "c" * 64, now, now + 100, revoked_at=now - 1)
        with self.assertRaises(sqlite3.IntegrityError):
            self.insert_code("wrong-plan", "d" * 64, now, now + 100, plan="architect_audit")
        for code_hash in ("b" * 64, "c" * 64):
            result = self.db.execute(REDEEM_SQL, (now, now + 30 * 86400, code_hash, now)).fetchone()
            self.assertIsNone(result)

    def test_revocation_is_visible_to_session_validation(self):
        now = 1_800_000_000
        self.insert_code("code-1", "e" * 64, now, now + 90 * 86400)
        self.db.execute(
            "UPDATE pro_access_codes SET redeemed_at=?, entitlement_expires_at=? WHERE id=?",
            (now, now + 30 * 86400, "code-1"),
        )
        active_sql = (
            "SELECT id, entitlement_expires_at FROM pro_access_codes "
            "WHERE id = ? AND revoked_at IS NULL AND entitlement_expires_at IS NOT NULL "
            "AND entitlement_expires_at > ? LIMIT 1"
        )
        self.assertIsNotNone(self.db.execute(active_sql, ("code-1", now + 1)).fetchone())
        self.db.execute("UPDATE pro_access_codes SET revoked_at=? WHERE id=?", (now + 2, "code-1"))
        self.assertIsNone(self.db.execute(active_sql, ("code-1", now + 3)).fetchone())

    def test_attempt_upsert_enforces_15_minute_window(self):
        now = 1_800_000_000
        for index in range(1, 10):
            row = self.db.execute(ATTEMPT_SQL, ("hashed-client", now, now - 900, now, now - 900)).fetchone()
            self.assertEqual(row["attempts"], index)
        reset = self.db.execute(
            ATTEMPT_SQL,
            ("hashed-client", now + 901, now + 1, now + 901, now + 1),
        ).fetchone()
        self.assertEqual(reset["attempts"], 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
