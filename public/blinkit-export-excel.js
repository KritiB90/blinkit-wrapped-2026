/**
 * Blinkit → Excel (CSV) for 2026 — FULL DETAILS
 *
 * Fetches the order list, then opens each order via
 *   POST /v1/layout/order_details_v2?cart_id=…&order_id=…
 * (same data as https://blinkit.com/account/orders/{cart_id}/{order_id})
 * so you get bill total + every line item with price.
 *
 * Run on https://blinkit.com/account/orders while logged in:
 * 1) F12 → Console
 * 2) If needed: allow pasting
 * 3) Paste this whole file → Enter
 * 4) Click the yellow "Export 2026 Excel" button
 *    (slow on purpose: ~1.2s per order to avoid 429s)
 */
(() => {
  const YEAR = 2026
  const DELAY_MS = 1200
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  const money = (s) => {
    const m = /(-)?[+-]?\s*₹\s*([\d,]+(?:\.\d+)?)/.exec(String(s ?? ''))
    return m ? (m[1] ? -1 : 1) * Number(m[2].replace(/,/g, '')) : null
  }
  const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

  function parseDate(text, now = new Date()) {
    const t = String(text ?? '')
    if (/today/i.test(t)) return iso(now.getFullYear(), now.getMonth(), now.getDate())
    if (/yesterday/i.test(t)) {
      const y = new Date(now)
      y.setDate(y.getDate() - 1)
      return iso(y.getFullYear(), y.getMonth(), y.getDate())
    }
    const m = /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*(?:,?\s+(\d{4}))?/.exec(t)
    if (!m) return null
    const mon = MONTHS.indexOf(m[2].toLowerCase())
    const day = Number(m[1])
    if (mon < 0) return null
    if (m[3]) return iso(Number(m[3]), mon, day)
    let y = now.getFullYear()
    if (new Date(y, mon, day) > new Date(now.getFullYear(), now.getMonth(), now.getDate())) y -= 1
    return iso(y, mon, day)
  }

  function cookieMap() {
    return Object.fromEntries(
      document.cookie
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => {
          const i = p.indexOf('=')
          return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]
        }),
    )
  }

  function safeJson(raw, fallback = {}) {
    try {
      return raw ? JSON.parse(raw) : fallback
    } catch {
      return fallback
    }
  }

  function headers() {
    const cookies = cookieMap()
    const authObj = safeJson(localStorage.getItem('auth'))
    const loc = safeJson(localStorage.getItem('location'))
    const coords = loc.coords || {}
    const h = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      app_client: 'consumer_web',
      platform: 'desktop_web',
      app_version: '52434332',
      web_app_version: '1008010016',
      rn_bundle_version: '1009003012',
    }
    const auth_key = localStorage.authKey || cookies.gr_1_authKey
    const access_token = authObj.accessToken || cookies.gr_1_accessToken
    const device_id = localStorage.deviceId || cookies.gr_1_deviceId
    const session_uuid = sessionStorage.sessionId || crypto.randomUUID()
    if (auth_key) h.auth_key = auth_key
    if (access_token && access_token !== 'null') h.access_token = access_token
    if (device_id) h.device_id = device_id
    if (session_uuid) h.session_uuid = session_uuid
    if (coords.lat != null) {
      h.lat = String(coords.lat)
      h.lon = String(coords.lon)
    } else if (cookies.gr_1_lat) {
      h.lat = cookies.gr_1_lat
      h.lon = cookies.gr_1_lon
    }
    return h
  }

  async function post(url, body) {
    const absolute = url.startsWith('http') ? url : `https://blinkit.com${url}`
    for (let attempt = 0, wait = 8000; ; attempt++) {
      const r = await fetch(absolute, {
        method: 'POST',
        credentials: 'include',
        headers: headers(),
        body: JSON.stringify(body ?? {}),
      })
      if (r.status === 429 && attempt < 8) {
        setStatus(`Rate limited — wait ${wait / 1000}s`)
        await sleep(wait)
        wait = Math.min(wait * 2, 120000)
        continue
      }
      if (!r.ok) throw new Error(`${absolute} → HTTP ${r.status}`)
      return r.json()
    }
  }

  const texts = (o, out = []) => {
    if (Array.isArray(o)) for (const e of o) texts(e, out)
    else if (o && typeof o === 'object')
      for (const [k, v] of Object.entries(o))
        typeof v === 'string' && k === 'text' ? out.push(v) : texts(v, out)
    return out
  }

  const maskPayment = (s) =>
    String(s || '')
      .replace(/\([^)]*\)/g, '')
      .replace(/[\d*•]+|\bX{2,}\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()

  function listMeta(snippet) {
    const head = snippet?.data?.items?.[0]
    const ca = head?.tracking?.common_attributes ?? {}
    const deeplink =
      ca.deeplink ||
      head?.data?.click_action?.deeplink ||
      head?.data?.click_action?.flutter_action?.deeplink ||
      ''
    // URL shape: /account/orders/{cart_id}/{order_id}
    const fromPath = /\/account\/orders\/(\d+)\/(\d+)/.exec(deeplink || '')
    return {
      id: ca.order_id || fromPath?.[2] || '',
      cart_id: /cart_id=(\d+)/.exec(deeplink || '')?.[1] || fromPath?.[1] || '',
      status: ca.order_status || '',
      subtitle: head?.data?.subtitle?.text || '',
      deeplink,
    }
  }

  function collectOrderSnippets(page) {
    const out = []
    const walk = (node) => {
      if (!node) return
      if (Array.isArray(node)) return node.forEach(walk)
      if (typeof node !== 'object') return
      const t = String(node.widget_type || '')
      if (
        t.includes('order_history') ||
        t.includes('order_card') ||
        node?.data?.items?.[0]?.tracking?.common_attributes?.order_id
      ) {
        out.push(node)
      }
      Object.values(node).forEach(walk)
    }
    walk(page)
    return out
  }

  function parseDetail(meta, detail, now) {
    const snips = detail?.response?.snippets || []

    // Line items — widget names vary; keep ones with a title + a ₹ price somewhere
    const items = []
    for (const s of snips) {
      const wt = String(s.widget_type || '')
      const d = s.data || {}
      const name = d.title?.text?.trim()
      if (!name) continue
      // skip section headers / non-product rows
      if (/bill details|order details|paid via|arrived|delivered|cancelled/i.test(name) && !d.subtitle3) {
        continue
      }
      const priceText =
        d.subtitle3?.text ||
        d.subtitle2?.text ||
        d.right_tag?.text ||
        d.subtitle?.text ||
        ''
      const price = money(String(priceText).replace(/~~.*?~~/g, ''))
      const qtyMatch = /x\s*(\d+)\s*$/i.exec(d.subtitle1?.text || d.subtitle?.text || '')
      const looksLikeProduct =
        wt.includes('image_text') ||
        wt.includes('product') ||
        d.image_url ||
        d.image ||
        (price != null && price >= 0)
      if (!looksLikeProduct) continue
      if (price == null && !qtyMatch) continue
      items.push({
        name,
        qty: Number(qtyMatch?.[1] || 1),
        price,
      })
    }

    // Bill total from cart_bill_item rows
    const bill = snips
      .filter((s) => s.widget_type === 'cart_bill_item')
      .map((s) => ({
        label: s.data?.left_header?.text || s.data?.title?.text || '',
        amount: s.data?.right_header?.text || s.data?.subtitle?.text,
      }))
    const finalRow =
      bill.find((b) => /bill total|grand total|to pay|amount paid/i.test(b.label)) || bill.at(-1)

    const all = snips.flatMap((s) => texts(s.data))
    const paid = all.map((t) => /^Paid via\s+(.+)/i.exec(t)?.[1]).find(Boolean)
    const placed =
      snips.find((s) => /order placed/i.test(s.data?.title?.text || ''))?.data?.subtitle2?.text ||
      snips.find((s) => /order placed/i.test(s.data?.title?.text || ''))?.data?.subtitle?.text

    const listTotal = money(meta.subtitle)
    const detailTotal = finalRow ? money(finalRow.amount) : null
    const itemSum = items.reduce((s, i) => s + (i.price || 0), 0)

    return {
      id: meta.id,
      cart_id: meta.cart_id,
      date: parseDate(meta.subtitle, now) || parseDate(placed, now),
      total: detailTotal ?? listTotal ?? (itemSum > 0 ? itemSum : null),
      currency: 'INR',
      status: meta.status || '',
      payment: paid ? maskPayment(paid) : null,
      items,
      detail_url:
        meta.cart_id && meta.id
          ? `https://blinkit.com/account/orders/${meta.cart_id}/${meta.id}`
          : null,
    }
  }

  function csvEscape(v) {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }

  function download(name, text, type) {
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([text], { type })),
      download: name,
    })
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  function downloadOrdersCsv(orders) {
    const lines = [
      ['order_id', 'date', 'status', 'total_inr', 'payment', 'item_name', 'qty', 'item_price_inr', 'detail_url']
        .join(','),
    ]
    for (const o of orders) {
      if (!o.items?.length) {
        lines.push(
          [o.id, o.date, o.status, o.total, o.payment, '', '', '', o.detail_url]
            .map(csvEscape)
            .join(','),
        )
        continue
      }
      for (const item of o.items) {
        lines.push(
          [
            o.id,
            o.date,
            o.status,
            o.total,
            o.payment,
            item.name,
            item.qty,
            item.price,
            o.detail_url,
          ]
            .map(csvEscape)
            .join(','),
        )
      }
    }
    download(`blinkit-orders-${YEAR}.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8')
  }

  function setStatus(msg) {
    const el = document.getElementById('bk-xl-status')
    if (el) el.textContent = msg
    console.log('[blinkit-excel]', msg)
  }

  async function export2026() {
    if (!headers().access_token) {
      throw new Error('Not logged in — open Orders after signing in.')
    }

    setStatus('Fetching order list…')
    const snippets = []
    let page = await post('/v1/layout/order_history', {})
    for (;;) {
      snippets.push(...collectOrderSnippets(page))
      setStatus(`Listed ${snippets.length} orders…`)
      const next = page.response?.pagination?.next_url
      if (!next) break
      await sleep(DELAY_MS)
      page = await post(next, page.postback_params || {})
    }
    if (!snippets.length) {
      throw new Error('No orders returned. Refresh Orders page and retry.')
    }

    const now = new Date()
    const metas = snippets.map(listMeta)

    // Pre-filter by year from list subtitle when possible (saves detail calls)
    const candidates = metas.filter((m) => {
      const d = parseDate(m.subtitle, now)
      if (!d) return true // still fetch — date may only be on detail
      return Number(d.slice(0, 4)) === YEAR || Number(d.slice(0, 4)) === YEAR - 1
    })

    setStatus(`Fetching details for ${candidates.length} orders…`)
    const detailed = []
    for (let i = 0; i < candidates.length; i++) {
      const meta = candidates[i]
      setStatus(`Details ${i + 1}/${candidates.length} · order ${meta.id || '?'}`)
      if (!meta.id || !meta.cart_id) {
        detailed.push({
          id: meta.id,
          cart_id: meta.cart_id,
          date: parseDate(meta.subtitle, now),
          total: money(meta.subtitle),
          currency: 'INR',
          status: meta.status,
          payment: null,
          items: [],
          detail_url: null,
        })
        await sleep(DELAY_MS)
        continue
      }
      try {
        const detail = await post(
          `/v1/layout/order_details_v2?cart_id=${meta.cart_id}&order_id=${meta.id}`,
          {},
        )
        detailed.push(parseDetail(meta, detail, now))
      } catch (err) {
        console.warn('[blinkit-excel] detail failed', meta, err)
        detailed.push({
          id: meta.id,
          cart_id: meta.cart_id,
          date: parseDate(meta.subtitle, now),
          total: money(meta.subtitle),
          currency: 'INR',
          status: meta.status,
          payment: null,
          items: [],
          detail_url: `https://blinkit.com/account/orders/${meta.cart_id}/${meta.id}`,
        })
      }
      await sleep(DELAY_MS)
    }

    const y2026 = detailed.filter((o) => o.date && Number(o.date.slice(0, 4)) === YEAR)
    const spend = y2026
      .filter((o) => /DELIVERED|ARRIVED|COMPLETED/i.test(o.status || '') && (o.total || 0) > 0)
      .reduce((s, o) => s + (o.total || 0), 0)
    const itemCount = y2026.reduce((s, o) => s + (o.items?.length || 0), 0)

    downloadOrdersCsv(y2026)
    download(
      `blinkit-orders-${YEAR}.PERSONAL.json`,
      JSON.stringify(y2026, null, 1),
      'application/json',
    )

    setStatus(
      `${YEAR}: ${y2026.length} orders · ${itemCount} items · spend ≈ ₹${Math.round(spend).toLocaleString('en-IN')} · CSV + JSON downloaded`,
    )
  }

  if (document.getElementById('bk-xl-panel')) {
    setStatus('Panel already open — click Export again.')
    return
  }
  const panel = document.createElement('div')
  panel.id = 'bk-xl-panel'
  panel.innerHTML = `
    <div style="font:700 14px system-ui;margin-bottom:8px">Blinkit → Excel (${YEAR})</div>
    <div id="bk-xl-status" style="font:500 12px/1.4 system-ui;min-height:2.8em">
      Ready — will open each order for items + bill total (~1.2s each).
    </div>
    <button id="bk-xl-go" style="margin-top:10px;width:100%;padding:10px;border:0;border-radius:8px;background:#142018;color:#fff;font:700 13px system-ui;cursor:pointer">
      Export ${YEAR} Excel (full details)
    </button>
  `
  Object.assign(panel.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    width: '320px',
    padding: '14px',
    borderRadius: '14px',
    background: '#F8CB46',
    color: '#142018',
    boxShadow: '0 12px 40px rgba(0,0,0,.25)',
  })
  document.body.appendChild(panel)
  panel.querySelector('#bk-xl-go').onclick = async () => {
    const btn = panel.querySelector('#bk-xl-go')
    btn.disabled = true
    try {
      await export2026()
    } catch (e) {
      setStatus(`FAILED: ${e.message || e}`)
      console.error(e)
    } finally {
      btn.disabled = false
    }
  }
})()
