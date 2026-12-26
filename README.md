# Blinkit Spend

Personal yearly spend analyzer for Blinkit orders: **total order value**, category breakdown, monthly trends, and top items.

Blinkit does **not** offer a public open API for order history. This project uses a **local browser export** of your own session (no phone number shared with the app or with an AI agent).

## Quick start

```bash
npm install
npm run dev
```

1. Open [blinkit.com/account/orders](https://blinkit.com/account/orders) while logged in.
2. Paste `/public/blinkit-export.user.js` into the browser console (or install it as a userscript).
3. Upload the downloaded `blinkit-orders.PERSONAL.json` in the app.
4. Or click **Preview with sample data** to see the UI without an export.

## What you get

- Headline **total spend** for a chosen year (default 2026), excluding cancelled/failed orders
- Category buckets (dairy, produce, staples, snacks, …) estimated from item names
- Monthly spend chart, top items, payment mix
- All analysis runs **client-side** — the JSON stays in the browser

## Privacy

- Do **not** paste your phone number, OTP, or order export into chat with an AI agent.
- The exporter never reads address / phone / name fields and strips card digits from payment text.
- Unofficial reverse-engineered Blinkit APIs exist (e.g. community CLIs/MCPs); they require OTP login on **your** machine. Prefer the export path for this project.

## Scripts

| Command        | Purpose              |
| -------------- | -------------------- |
| `npm run dev`  | Local development    |
| `npm run build`| Production build     |
| `npm run preview` | Preview production |

## License

MIT. The exporter is adapted from [infinparse / purchase-history-parsers](https://github.com/vshikhar95/infinparse) (MIT). Not affiliated with Blinkit / Zomato.
