#!/usr/bin/env python3
"""
Optional desktop fetcher. Prefer public/blinkit-export-excel.js in your browser.

Blinkit Cloudflare often blocks datacenter / cloud IPs (HTTP 403). Run only on
your own home network if you use this script.

  pip install curl_cffi openpyxl
  export BLINKIT_AUTH_KEY=          # from your browser session — do not commit
  export BLINKIT_ACCESS_TOKEN=      # from your browser session — do not commit
  python3 fetch_orders_local.py

Writes blinkit-orders-2026.xlsx / .json locally. Never commit tokens or outputs.
"""

from __future__ import annotations

import json
import os
import re
import time
from datetime import date, datetime, timedelta
from pathlib import Path

from curl_cffi import requests
from openpyxl import Workbook

YEAR = 2026
DELAY = 1.2
MONTHS = {
    m: i
    for i, m in enumerate(
        ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"],
        start=1,
    )
}


def env(name: str) -> str:
    v = os.environ.get(name, "").strip()
    if not v:
        raise SystemExit(f"Set {name} in your environment first.")
    return v


def headers() -> dict:
    return {
        "content-type": "application/json",
        "accept": "application/json",
        "auth_key": env("BLINKIT_AUTH_KEY"),
        "access_token": env("BLINKIT_ACCESS_TOKEN"),
        "app_client": "consumer_web",
        "platform": "desktop_web",
        "device_id": os.environ.get("BLINKIT_DEVICE_ID", "local-desktop-device"),
        "session_uuid": os.environ.get("BLINKIT_SESSION", "11111111-2222-3333-4444-555555555555"),
        "lat": os.environ.get("BLINKIT_LAT", "28.5653836"),
        "lon": os.environ.get("BLINKIT_LON", "77.3826511"),
        "app_version": "52434332",
        "web_app_version": "1008010016",
        "rn_bundle_version": "1009003012",
        "origin": "https://blinkit.com",
        "referer": "https://blinkit.com/account/orders",
    }


def money(text: str | None) -> float | None:
    m = re.search(r"(-)?[+-]?\s*₹\s*([\d,]+(?:\.\d+)?)", str(text or ""))
    if not m:
        return None
    return (-1 if m.group(1) else 1) * float(m.group(2).replace(",", ""))


def parse_date(text: str | None, today: date) -> str | None:
    t = str(text or "")
    if re.search(r"today", t, re.I):
        return today.isoformat()
    if re.search(r"yesterday", t, re.I):
        return (today - timedelta(days=1)).isoformat()
    m = re.search(r"\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*(?:,?\s+(\d{4}))?", t)
    if not m:
        return None
    day = int(m.group(1))
    mon = MONTHS.get(m.group(2).lower())
    if not mon:
        return None
    year = int(m.group(3)) if m.group(3) else today.year
    if not m.group(3):
        candidate = date(year, mon, day)
        if candidate > today:
            year -= 1
    return date(year, mon, day).isoformat()


def walk_order_snippets(node, out: list):
    if isinstance(node, list):
        for x in node:
            walk_order_snippets(x, out)
        return
    if not isinstance(node, dict):
        return
    wt = str(node.get("widget_type") or "")
    order_id = (
        (((node.get("data") or {}).get("items") or [{}])[0].get("tracking") or {})
        .get("common_attributes", {})
        .get("order_id")
    )
    if "order_history" in wt or "order_card" in wt or order_id:
        out.append(node)
    for v in node.values():
        walk_order_snippets(v, out)


def list_order(snippet: dict) -> dict:
    head = ((snippet.get("data") or {}).get("items") or [None])[0] or {}
    ca = ((head.get("tracking") or {}).get("common_attributes")) or {}
    deeplink = ca.get("deeplink") or ""
    m = re.search(r"cart_id=(\d+)", deeplink)
    subtitle = ((head.get("data") or {}).get("subtitle") or {}).get("text")
    return {
        "id": ca.get("order_id"),
        "cart_id": m.group(1) if m else None,
        "status": ca.get("order_status"),
        "subtitle": subtitle,
    }


def main() -> None:
    session = requests.Session(impersonate="chrome")
    h = headers()
    cookies = {
        "gr_1_accessToken": h["access_token"],
        "gr_1_deviceId": h["device_id"],
        "gr_1_lat": h["lat"],
        "gr_1_lon": h["lon"],
    }

    print("Fetching order list…")
    snippets: list = []
    page = session.post(
        "https://blinkit.com/v1/layout/order_history",
        headers=h,
        cookies=cookies,
        json={},
        timeout=60,
    )
    if page.status_code != 200:
        raise SystemExit(
            f"HTTP {page.status_code}. If this is 403, run from your home/desktop network "
            f"(Cloudflare blocks many cloud IPs). Prefer the browser console Excel script instead.\n"
            f"{page.text[:240]}"
        )

    today = datetime.now().date()
    while True:
        batch: list = []
        walk_order_snippets(page.json(), batch)
        snippets.extend(batch)
        print(f"  listed {len(snippets)}")
        nxt = (page.json().get("response") or {}).get("pagination", {}).get("next_url")
        if not nxt:
            break
        time.sleep(DELAY)
        page = session.post(
            nxt if nxt.startswith("http") else f"https://blinkit.com{nxt}",
            headers=h,
            cookies=cookies,
            json=page.json().get("postback_params") or {},
            timeout=60,
        )
        if page.status_code != 200:
            raise SystemExit(f"Pagination failed HTTP {page.status_code}")

    rows = []
    for snip in snippets:
        o = list_order(snip)
        d = parse_date(o.get("subtitle"), today)
        total = money(o.get("subtitle"))
        year = int(d[:4]) if d else None
        if year != YEAR:
            continue
        rows.append(
            {
                "order_id": o.get("id"),
                "date": d,
                "status": o.get("status"),
                "total_inr": total,
                "included": bool(o.get("status") == "DELIVERED" and total and total > 0),
            }
        )

    spend = sum(r["total_inr"] or 0 for r in rows if r["included"])
    print(f"{YEAR}: {len(rows)} orders · delivered spend ≈ ₹{spend:,.0f}")

    Path(f"blinkit-orders-{YEAR}.json").write_text(json.dumps(rows, indent=2), encoding="utf-8")

    wb = Workbook()
    ws = wb.active
    ws.title = f"Orders {YEAR}"
    ws.append(["order_id", "date", "status", "total_inr", "included_in_spend"])
    for r in rows:
        ws.append([r["order_id"], r["date"], r["status"], r["total_inr"], "yes" if r["included"] else "no"])
    summary = wb.create_sheet("Summary")
    summary.append(["year", YEAR])
    summary.append(["orders", len(rows)])
    summary.append(["delivered_spend_inr", round(spend, 2)])
    xlsx = f"blinkit-orders-{YEAR}.xlsx"
    wb.save(xlsx)
    print(f"Wrote {xlsx} and blinkit-orders-{YEAR}.json")


if __name__ == "__main__":
    main()
