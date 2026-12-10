#!/usr/bin/env python3
"""Exercise the payment-order migration with SQLite, matching the D1 SQL dialect."""
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")

for name in ("0001_pro_access.sql", "0002_payment_orders.sql", "0003_pro_subscription_lifecycle.sql"):
    db.executescript((ROOT / "migrations" / name).read_text(encoding="utf-8"))

tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
assert {"pro_access_codes", "pro_access_attempts", "payment_orders", "payment_order_events"} <= tables

code_columns = {row[1] for row in db.execute("PRAGMA table_info(pro_access_codes)")}
order_columns = {row[1] for row in db.execute("PRAGMA table_info(payment_orders)")}
assert {"expiry_reminder_status", "expiry_reminder_sent_at", "expiry_email_status", "expiry_email_sent_at"} <= code_columns
assert {"activation_email_status", "activation_email_sent_at", "service_access_token_hash", "service_session_token_hash", "service_email_status"} <= order_columns

now = 1_800_000_000
order_id = "11111111-1111-4111-8111-111111111111"
db.execute(
    "INSERT INTO payment_orders (id, customer_name, customer_email, plan_key, plan_label, payment_method, transaction_ref, created_at, updated_at) "
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    (order_id, "Test Customer", "buyer@example.com", "pro_studio_pass", "Pro Studio Pass ($20 / PKR 5,600 mo)", "payoneer", "PAY-TEST-001", now, now),
)
assert db.execute("SELECT status, delivery_status FROM payment_orders WHERE id=?", (order_id,)).fetchone() == ("pending", "not_issued")

# A Pro order receives a code ID and encrypted copy only on approval.
code_id = "22222222-2222-4222-8222-222222222222"
db.execute(
    "UPDATE payment_orders SET status='approved', delivery_status='pending', pro_code_id=?, encrypted_access_code='v1.test' "
    "WHERE id=? AND status='pending'",
    (code_id, order_id),
)
db.execute(
    "INSERT INTO pro_access_codes (id, code_hash, plan, created_at, activation_expires_at) VALUES (?, ?, 'pro_studio_pass', ?, ?)",
    (code_id, "a" * 64, now, now + 90 * 86400),
)
assert db.execute("SELECT status, pro_code_id FROM payment_orders WHERE id=?", (order_id,)).fetchone() == ("approved", code_id)

# Duplicate approval is blocked by the pending-state guard.
cursor = db.execute("UPDATE payment_orders SET status='approved' WHERE id=? AND status='pending'", (order_id,))
assert cursor.rowcount == 0

# Email status transitions are durable and support resend without creating a second code.
db.execute("UPDATE payment_orders SET delivery_status='sent', email_provider_id='email_test_1' WHERE id=?", (order_id,))
db.execute("UPDATE payment_orders SET delivery_status='failed', email_error='temporary failure' WHERE id=?", (order_id,))
assert db.execute("SELECT delivery_status, pro_code_id FROM payment_orders WHERE id=?", (order_id,)).fetchone() == ("failed", code_id)

audit_count = db.execute("SELECT COUNT(*) FROM payment_order_events WHERE order_id=?", (order_id,)).fetchone()[0]
assert audit_count == 0

# Architect + Audit orders can be marked approved without issuing a Pro code.
audit_id = "33333333-3333-4333-8333-333333333333"
db.execute(
    "INSERT INTO payment_orders (id, customer_name, customer_email, plan_key, plan_label, payment_method, transaction_ref, created_at, updated_at) "
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    (audit_id, "Audit Customer", "audit@example.com", "architect_audit", "Architect + Audit ($249 / PKR 69,000)", "jazzcash_upaisa", "JC-TEST-002", now, now),
)
db.execute(
    "UPDATE payment_orders SET status='approved', delivery_status='not_required' WHERE id=? AND status='pending'",
    (audit_id,),
)
assert db.execute("SELECT status, delivery_status, pro_code_id FROM payment_orders WHERE id=?", (audit_id,)).fetchone() == ("approved", "not_required", None)

try:
    db.execute(
        "INSERT INTO payment_orders (id, customer_name, customer_email, plan_key, plan_label, payment_method, transaction_ref, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ("44444444-4444-4444-8444-444444444444", "Bad", "bad@example.com", "free", "Free", "payoneer", "x", now, now),
    )
    raise AssertionError("invalid plan constraint was not enforced")
except sqlite3.IntegrityError:
    pass

print("Payment order migration tests passed: constraints, pending queue, approval, resend state and architect fulfillment.")
