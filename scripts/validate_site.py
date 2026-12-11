#!/usr/bin/env python3
"""Dependency-free checks for StitchLab AI's static Cloudflare Pages site."""
from __future__ import annotations

import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse, unquote
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://stitchlabai.space"
HTML_FILES = sorted(
    [
        p for p in ROOT.glob("*.html")
        if p.name != "404.html" and not p.name.lower().startswith("google")
    ]
    + list((ROOT / "pages").glob("*.html"))
    + list((ROOT / "academy").rglob("*.html"))
    + list((ROOT / "resources").rglob("*.html"))
)
ERRORS: list[str] = []
WARNINGS: list[str] = []


class PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title_parts: list[str] = []
        self.in_title = False
        self.description = ""
        self.robots = ""
        self.canonicals: list[str] = []
        self.links: list[str] = []
        self.ids: set[str] = set()
        self.json_ld: list[str] = []
        self.current_json_ld: list[str] | None = None
        self.in_script = False
        self.script_type = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"] or "")
        if tag == "title":
            self.in_title = True
        if tag == "meta":
            if a.get("name", "").lower() == "description":
                self.description = a.get("content") or ""
            if a.get("name", "").lower() == "robots":
                self.robots = a.get("content") or ""
        if tag == "link" and (a.get("rel") or "").lower() == "canonical":
            if a.get("href"):
                self.canonicals.append(a["href"] or "")
        for key in ("href", "src", "poster"):
            if a.get(key):
                self.links.append(a[key] or "")
        if a.get("srcset"):
            for item in (a.get("srcset") or "").split(","):
                candidate = item.strip().split(" ")[0]
                if candidate:
                    self.links.append(candidate)
        if tag == "script":
            self.in_script = True
            self.script_type = (a.get("type") or "").lower()
            if self.script_type == "application/ld+json":
                self.current_json_ld = []

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self.in_title = False
        if tag == "script":
            if self.current_json_ld is not None:
                self.json_ld.append("".join(self.current_json_ld))
            self.current_json_ld = None
            self.in_script = False
            self.script_type = ""

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title_parts.append(data)
        if self.current_json_ld is not None:
            self.current_json_ld.append(data)

    @property
    def title(self) -> str:
        return " ".join(" ".join(self.title_parts).split())


def canonical_file(url: str) -> Path | None:
    path = unquote(urlparse(url).path)
    if not path or path == "/":
        return ROOT / "index.html"
    relative = path.lstrip("/")
    candidates = [
        ROOT / relative,
        ROOT / (relative + ".html"),
        ROOT / relative / "index.html",
    ]
    return next((p for p in candidates if p.is_file()), None)


def check_internal_link(source: Path, raw: str, parser: PageParser) -> None:
    raw = raw.strip()
    if not raw or raw.startswith(("#", "mailto:", "tel:", "javascript:", "data:")):
        return
    parsed = urlparse(raw)
    if parsed.scheme in ("http", "https") and parsed.netloc not in ("", "stitchlabai.space", "www.stitchlabai.space"):
        return
    if parsed.scheme and parsed.scheme not in ("http", "https"):
        return
    if parsed.netloc and parsed.netloc not in ("stitchlabai.space", "www.stitchlabai.space"):
        return
    path_part = unquote(parsed.path)
    if not path_part:
        return
    if path_part.startswith("/"):
        target_path = path_part
    else:
        target_path = "/" + str((source.parent / path_part).relative_to(ROOT)).replace("\\", "/")
    if path_part.endswith(".html") and path_part != "/404.html":
        WARNINGS.append(f"{source.relative_to(ROOT)}: internal link still uses .html: {raw}")
    target = canonical_file(target_path)
    if target is None:
        ERRORS.append(f"{source.relative_to(ROOT)}: missing internal asset/page: {raw}")
        return
    if parsed.fragment and target.suffix == ".html":
        try:
            target_parser = PageParser()
            target_parser.feed(target.read_text(encoding="utf-8"))
            if unquote(parsed.fragment) not in target_parser.ids:
                ERRORS.append(
                    f"{source.relative_to(ROOT)}: missing fragment #{parsed.fragment} in {target.relative_to(ROOT)}"
                )
        except OSError as exc:
            ERRORS.append(f"Could not read {target}: {exc}")



def validate_workplan_studio_contract() -> None:
    """Protect the Workplan Studio product, commercial flow and server-side Pro boundary."""
    page_path = ROOT / "workplan-studio.html"
    try:
        page = page_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        ERRORS.append(f"workplan-studio.html: could not read product contract: {exc}")
        return

    forbidden = ("PRO_ACCESS_CODES", "stitchlab_workplan_pro")
    for marker in forbidden:
        if marker in page:
            ERRORS.append(f"workplan-studio.html: legacy client-side Pro secret/state remains: {marker}")

    required_page_markers = (
        "/api/pro/verify",
        "/api/pro/session",
        "/assets/workplan-engine.js",
        "reconstructPdfLines",
        "runPdfOcr",
        "runSemanticReview",
        "buildAcceptanceDraft",
        "findPotentialDuplicates",
        "Free Builder",
        "Pro Studio Pass",
        "Architect + Audit",
        "https://link.payoneer.com/Token?t=0CAC6D5A16304AD38B7E37B9BC607265&src=pl",
        "$249",
        "PKR 69,000",
        "Request $249 USD Payoneer link",
        "wa.me/923358074323?text=Please%20send%20me%20the%20Payoneer%20payment%20link%20for%20the%20%24249%20Architect%20%2B%20Audit%20plan.",
        "03358074323",
        "/api/payments/submit",
        "name=\"email\"",
        "Submit Payment Proof for Review",
        "after payment approval",
    )
    for marker in required_page_markers:
        if marker not in page:
            ERRORS.append(f"workplan-studio.html: required product/payment marker missing: {marker}")

    payment_submit_path = ROOT / "functions/api/payments/submit.js"
    payment_email_path = ROOT / "functions/_shared/payment-email.js"
    try:
        payment_submit = payment_submit_path.read_text(encoding="utf-8")
        payment_email = payment_email_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        ERRORS.append(f"payment notifications: could not read server-side email contract: {exc}")
    else:
        for marker in ("sendPaymentOrderNotificationEmail(env,", "catch (notificationError)"):
            if marker not in payment_submit:
                ERRORS.append(f"payment notifications: submit handler missing marker: {marker}")
        for marker in (
            'PAYMENT_ADMIN_NOTIFICATION_EMAIL = "arslankhanwazir@gmail.com"',
            "https://stitchlabai.space/payments-admin",
            "Transaction reference",
        ):
            if marker not in payment_email:
                ERRORS.append(f"payment notifications: email helper missing marker: {marker}")

    if "787999581A694DA497E4BFC80A5B1D13" in page:
        ERRORS.append("workplan-studio.html: the old $299 Payoneer payment destination must not be reused for the $249 Architect + Audit offer.")
    if "/api/service/session" not in page or 'id="audit-plan-card"' not in page:
        ERRORS.append("workplan-studio.html: separate Architect + Audit customer plan card is missing.")

    for relative in (
        "functions/_shared/pro-access.js",
        "functions/api/pro/verify.js",
        "functions/api/pro/session.js",
        "migrations/0001_pro_access.sql",
        "assets/workplan-engine.js",
        "tests/workplan-engine.test.cjs",
        "scripts/generate-pro-credentials.mjs",
        "migrations/0002_payment_orders.sql",
        "functions/_shared/payment-admin.js",
        "functions/_shared/payment-email.js",
        "functions/api/payments/submit.js",
        "functions/api/admin/login.js",
        "functions/api/admin/logout.js",
        "functions/api/admin/orders.js",
        "functions/api/admin/orders/[orderId]/[action].js",
        "functions/_shared/pro-lifecycle.js",
        "functions/api/service/activate.js",
        "functions/api/service/session.js",
        "functions/api/internal/pro-expiry-notifications.js",
        "migrations/0003_pro_subscription_lifecycle.sql",
        "workers/pro-expiry-cron.js",
        "wrangler.pro-expiry-cron.jsonc",
        "payments-admin.html",
    ):
        if not (ROOT / relative).is_file():
            ERRORS.append(f"Workplan Studio: required implementation file is missing: {relative}")

    pro_access_path = ROOT / "functions/_shared/pro-access.js"
    try:
        pro_access_source = pro_access_path.read_text(encoding="utf-8")
        if "PRO_ACCESS_DB" not in pro_access_source or "redeemed_at IS NULL" not in pro_access_source:
            ERRORS.append("Pro access backend: D1 binding or atomic one-time redemption check is missing.")
    except (OSError, UnicodeDecodeError) as exc:
        ERRORS.append(f"Pro access backend: could not read D1 verifier: {exc}")

    routes_path = ROOT / "_routes.json"
    try:
        routes = json.loads(routes_path.read_text(encoding="utf-8"))
        if routes.get("version") != 1 or routes.get("include") != ["/api/*"]:
            ERRORS.append("_routes.json: Pages Functions should be scoped to /api/* so static page requests stay static.")
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        ERRORS.append(f"_routes.json: invalid or unreadable: {exc}")

    ignore_path = ROOT / ".gitignore"
    if not ignore_path.is_file() or "private-pro-credentials/" not in ignore_path.read_text(encoding="utf-8"):
        ERRORS.append(".gitignore: private-pro-credentials/ must remain excluded from Git.")

def main() -> int:
    validate_workplan_studio_contract()
    titles: dict[str, str] = {}
    descriptions: dict[str, str] = {}
    canonicals: set[str] = set()
    for path in HTML_FILES:
        parser = PageParser()
        try:
            parser.feed(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError) as exc:
            ERRORS.append(f"{path}: read error: {exc}")
            continue
        rel = path.relative_to(ROOT).as_posix()
        title = parser.title
        if not title:
            ERRORS.append(f"{rel}: missing title")
        elif title in titles:
            ERRORS.append(f"{rel}: duplicate title also used by {titles[title]}")
        else:
            titles[title] = rel
        if len(parser.description.strip()) < 60:
            ERRORS.append(f"{rel}: missing or very short meta description")
        elif parser.description in descriptions:
            ERRORS.append(f"{rel}: duplicate meta description also used by {descriptions[parser.description]}")
        else:
            descriptions[parser.description] = rel

        if "noindex" not in parser.robots.lower():
            if len(parser.canonicals) != 1:
                ERRORS.append(f"{rel}: expected exactly one canonical link, found {len(parser.canonicals)}")
            else:
                canonical = parser.canonicals[0]
                if ".html" in urlparse(canonical).path:
                    ERRORS.append(f"{rel}: canonical URL uses .html: {canonical}")
                if not canonical.startswith(BASE):
                    ERRORS.append(f"{rel}: canonical must use {BASE}: {canonical}")
                canonicals.add(canonical)
        for raw_ld in parser.json_ld:
            try:
                json.loads(raw_ld)
            except json.JSONDecodeError as exc:
                ERRORS.append(f"{rel}: invalid JSON-LD: {exc}")
        for link in parser.links:
            check_internal_link(path, link, parser)

    sitemap_path = ROOT / "sitemap.xml"
    try:
        root = ET.parse(sitemap_path).getroot()
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        sitemap_urls = {
            node.text.strip()
            for node in root.findall(".//sm:loc", ns)
            if node.text and node.text.strip()
        }
        missing = canonicals - sitemap_urls
        extra = sitemap_urls - canonicals
        for url in sorted(missing):
            ERRORS.append(f"sitemap.xml: canonical URL missing from sitemap: {url}")
        for url in sorted(extra):
            ERRORS.append(f"sitemap.xml: URL is not a canonical indexable page: {url}")
    except (ET.ParseError, OSError) as exc:
        ERRORS.append(f"sitemap.xml: invalid XML or unreadable: {exc}")

    if WARNINGS:
        print("WARNINGS:")
        for item in WARNINGS:
            print(" - " + item)
    if ERRORS:
        print("ERRORS:")
        for item in ERRORS:
            print(" - " + item)
        print(f"\nSite checks failed: {len(ERRORS)} error(s), {len(WARNINGS)} warning(s).")
        return 1
    print(
        f"Site checks passed: {len(HTML_FILES)} HTML pages, "
        f"{len(canonicals)} canonical URLs, valid JSON-LD and sitemap."
    )
    if WARNINGS:
        print(f"{len(WARNINGS)} warning(s) need review.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
