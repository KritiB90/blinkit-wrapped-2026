# Blinkit Spend

**Blinkit posted a 2026 Wrapped — but it never told me the one number I actually wanted: how much I spent.**

So I built this.

This project exports your own Blinkit order history from a logged-in browser session, then turns it into a personal spend report: total order value, category breakdown, monthly trends, and top items. Cancelled / failed / zero-total orders are excluded from the headline spend.

> Not affiliated with Blinkit or Zomato. Unofficial. For personal use on your own account data.

---

## Why this exists

Blinkit’s year-end Wrapped is fun (orders, habits, vibes) — but it skipped **total spend**. For a quick-commerce app, that’s the stat that matters most: how much money left the account.

There is also **no public / open Blinkit API** for order history. Community tools reverse-engineer private endpoints, but they need OTP login and break often. This project takes a safer path:

1. You stay logged in on [blinkit.com/account/orders](https://blinkit.com/account/orders)
2. A small script runs **in your browser** (same session the site already uses)
3. It downloads `blinkit-orders-YYYY.PERSONAL.json` (+ CSV)
4. The web app analyzes that file **entirely client-side**

Your auth tokens never need to be committed, pasted into a README, or stored in this repo.

---

## Quick start

```bash
npm install
npm run dev
```

Open the app → **Preview with sample data**, or upload your own export.

### Export Blinkit 2026 orders

1. Log in at [blinkit.com/account/orders](https://blinkit.com/account/orders)
2. Open DevTools → **Console** (if Chrome blocks paste, type `allow pasting` first)
3. Paste the contents of [`public/blinkit-export-excel.js`](public/blinkit-export-excel.js)
4. Click **Export 2026 Excel (full details)** on the yellow panel
5. Wait (≈1.2s per order on purpose, to avoid rate limits)
6. Keep the downloaded `.PERSONAL.json` / `.csv` on your machine (do not commit)

The full-details exporter calls the order list API, then each order’s detail endpoint (same data as `/account/orders/{cart_id}/{order_id}`) so you get **bill totals + line items**, not just summary cards.

### Export Swiggy Food 2026 orders

1. Log in at [www.swiggy.com](https://www.swiggy.com) and open **Orders** / My Account
2. Open DevTools → **Console** (type `allow pasting` first if Chrome blocks paste)
3. Paste the contents of [`public/swiggy-export-excel.js`](public/swiggy-export-excel.js)
4. Click **Export 2026 Food orders** on the orange panel
5. Keep `swiggy-orders-2026.PERSONAL.json` (+ CSV) locally — do not commit

This uses `GET /dapi/order/all` with your **browser session** (no tokens to copy). Swiggy’s web history can be capped (recent pages / ~1 year). If 2026 looks incomplete, use the app: **Profile → Account Statements → Food** (PDF, max 6 months per request).

### Export Instamart 2026 orders

1. Log in at [instamart.in/account-details](https://instamart.in/account-details)
2. Open DevTools → **Console** (type `allow pasting` first if needed)
3. Paste the contents of [`public/instamart-export-excel.js`](public/instamart-export-excel.js)
4. Click **Export 2026 Instamart orders**
5. If it finds nothing: click **Capture from page**, open **Orders / Past orders**, scroll to load history, then Export again
6. Keep `instamart-orders-2026.PERSONAL.json` (+ CSV) locally — do not commit

Tries `/api/instamart/orders` in your session first; can also listen for order API calls the page makes. If 2026 still looks short, use the Swiggy app: **Profile → Account Statements → Instamart** (PDF, max 6 months per request).

---

## What you get

| Output | Meaning |
| --- | --- |
| Total spend | Sum of delivered orders with a positive bill |
| Categories | Home, beauty, dairy, produce, staples, … (keyword rules on item names) |
| Monthly chart | Spend by month |
| Top items | Highest allocated line items |
| CSV | One row per item — opens in Excel |

Sample data in the app is synthetic. Your real export stays on your machine unless you upload it somewhere yourself.

---

## Privacy & security (please read)

**Do not commit secrets or personal exports.**

This repo must never contain:

- `access_token` / `auth_key` values
- phone numbers or OTPs
- `*.PERSONAL.json`, order CSVs, or Excel dumps of your real history

The exporter **reads tokens from your browser’s `localStorage` / cookies at runtime** so requests look like the real site. That is intentional. Those values belong only in your browser session — not in git, issues, or chat logs.

`.gitignore` already excludes:

```text
data/
*.PERSONAL.json
*.PERSONAL.csv
.env
.env.*
blinkit-orders-*.csv
blinkit-orders-*.xlsx
blinkit-orders-*.json
```

Optional local Python fetcher (`scripts/fetch_orders_local.py`) expects env vars (`BLINKIT_AUTH_KEY`, `BLINKIT_ACCESS_TOKEN`). Prefer the browser script; cloud/datacenter IPs are often blocked by Cloudflare anyway.

---

## Project layout

```text
public/blinkit-export-excel.js   # Blinkit console script → CSV + JSON
public/swiggy-export-excel.js    # Swiggy Food console script → CSV + JSON
public/instamart-export-excel.js # Instamart console script → CSV + JSON
public/blinkit-export.user.js    # alternate Blinkit exporter / panel
public/blinkit-diagnose.js       # quick Blinkit login/session check
src/lib/analyze.ts               # parse export → spend report
src/lib/categories.ts            # item → category rules
src/data/sampleOrders.ts         # fake demo data only
scripts/fetch_orders_local.py    # optional desktop fetch via env vars
```

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local Vite app |
| `npm run build` | Production build |
| `npm run preview` | Preview production build |

---

## Disclaimer

Unofficial personal project. Blinkit’s private APIs and page shapes can change without notice; the exporter may need updates. Use only on your own account, respect Blinkit’s terms, and rate-limit politely.

Exporter approach adapted from [infinparse / purchase-history-parsers](https://github.com/vshikhar95/infinparse) (MIT).

## License

MIT
