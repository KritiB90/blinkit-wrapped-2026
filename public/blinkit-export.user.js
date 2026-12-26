// ==UserScript==
// @name Blinkit order export (Blinkit Spend)
// @namespace blinkit-spend
// @version 0.2.0
// @description Export Blinkit orders from your logged-in browser session.
// @match https://blinkit.com/*
// @grant none
// ==/UserScript==
/**
 * HOW TO RUN (Chrome / Edge / Brave)
 * 1. Open https://blinkit.com/account/orders while logged in
 * 2. F12 → Console
 * 3. If it says "don't paste" → type: allow pasting   → Enter
 * 4. Paste this WHOLE file → Enter
 * 5. Use the yellow panel that appears (or wait for auto-start)
 *
 * Prefer "Fast totals" first — uses the same APIs the page already calls.
 */
(() => {
  if (window.__blinkitSpendExportRunning) {
    console.warn('[blinkit-spend] Already running — use the yellow panel.')
    return
  }
  window.__blinkitSpendExportRunning = true

  const DELAY_MS = 1200
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  function ui(msg, pct) {
    const el = document.getElementById('blinkit-spend-status')
    if (el) el.textContent = msg
    const bar = document.getElementById('blinkit-spend-bar')
    if (bar && pct != null) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`
    console.log(`[blinkit-spend] ${msg}`)
  }

  function cookieMap() {
    return Object.fromEntries(
      document.cookie
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => {
          const i = p.indexOf('=')
          return i < 0 ? [p, ''] : [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]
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

  function readAuth() {
    const cookies = cookieMap()
    const authObj = safeJson(localStorage.getItem('auth'))
    const loc = safeJson(localStorage.getItem('location'))
    const coords = loc.coords || loc.coordinate || {}

    const access_token =
      authObj.accessToken ||
      authObj.access_token ||
      cookies.gr_1_accessToken ||
      cookies.accessToken ||
      null

    const auth_key =
      localStorage.getItem('authKey') ||
      localStorage.getItem('auth_key') ||
      cookies.gr_1_authKey ||
      cookies.authKey ||
      null

    const device_id =
      localStorage.getItem('deviceId') ||
      localStorage.getItem('device_id') ||
      cookies.gr_1_deviceId ||
      cookies.deviceId ||
      null

    const session_uuid =
      sessionStorage.getItem('sessionId') ||
      sessionStorage.getItem('session_uuid') ||
      localStorage.getItem('sessionId') ||
      crypto.randomUUID()

    const lat = coords.lat ?? coords.latitude ?? cookies.gr_1_lat
    const lon = coords.lon ?? coords.longitude ?? cookies.gr_1_lon

    return { access_token, auth_key, device_id, session_uuid, lat, lon, cookies }
  }

  function diagnose() {
    const a = readAuth()
    const hostOk = location.hostname.includes('blinkit.com')
    const report = {
      host: location.href,
      hostOk,
      hasAccessToken: Boolean(a.access_token && a.access_token !== 'null'),
      hasAuthKey: Boolean(a.auth_key),
      hasDeviceId: Boolean(a.device_id),
      hasSession: Boolean(a.session_uuid),
      hasLatLon: a.lat != null && a.lon != null,
      localStorageKeys: Object.keys(localStorage).sort(),
    }
    console.table(report)
    return report
  }

  function headers() {
    const a = readAuth()
    const h = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      app_client: 'consumer_web',
      platform: 'desktop_web',
      app_version: '52434332',
      web_app_version: '1008010016',
      rn_bundle_version: '1009003012',
    }
    if (a.auth_key) h.auth_key = a.auth_key
    if (a.access_token && a.access_token !== 'null') h.access_token = a.access_token
    if (a.device_id) h.device_id = a.device_id
    if (a.session_uuid) h.session_uuid = a.session_uuid
    if (a.lat != null) h.lat = String(a.lat)
    if (a.lon != null) h.lon = String(a.lon)
    return h
  }

  async function post(url, body) {
    const absolute = url.startsWith('http') ? url : `https://blinkit.com${url.startsWith('/') ? '' : '/'}${url}`
    for (let attempt = 0, wait = 8000; ; attempt++) {
      const r = await fetch(absolute, {
        method: 'POST',
        credentials: 'include',
        headers: headers(),
        body: JSON.stringify(body ?? {}),
      })
      if (r.status === 429 && attempt < 8) {
        ui(`Rate limited — waiting ${wait / 1000}s…`)
        await sleep(wait)
        wait = Math.min(wait * 2, 120000)
        continue
      }
      if (!r.ok) {
        const text = await r.text().catch(() => '')
        throw new Error(`${absolute} → HTTP ${r.status}${text ? `: ${text.slice(0, 180)}` : ''}`)
      }
      return r.json()
    }
  }

  const money = (s) => {
    const m = /(-)?[+-]?\s*₹\s*([\d,]+(?:\.\d+)?)/.exec(String(s ?? ''))
    return m ? (m[1] ? -1 : 1) * Number(m[2].replace(/,/g, '')) : null
  }

  const maskPayment = (s) =>
    String(s || '')
      .replace(/\([^)]*\)/g, '')
      .replace(/[\d*•]+|\bX{2,}\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()

  const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

  function parseDate(text, exportedAt) {
    const t = String(text ?? '')
    const now = new Date(exportedAt)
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

  const texts = (o, out = []) => {
    if (Array.isArray(o)) for (const e of o) texts(e, out)
    else if (o && typeof o === 'object')
      for (const [k, v] of Object.entries(o))
        typeof v === 'string' && k === 'text' ? out.push(v) : texts(v, out)
    return out
  }

  function listOrder(snippet) {
    const head = snippet?.data?.items?.[0]
    const ca = head?.tracking?.common_attributes ?? {}
    const deeplink = ca.deeplink || head?.data?.click_action?.deeplink || ''
    return {
      id: ca.order_id ?? null,
      cart_id: /cart_id=(\d+)/.exec(deeplink)?.[1] ?? null,
      status: ca.order_status ?? null,
      subtitle: head?.data?.subtitle?.text ?? head?.data?.title?.text ?? null,
    }
  }

  function isOrderSnippet(s) {
    const t = String(s?.widget_type || '')
    return (
      t.includes('order_history') ||
      t.includes('order_card') ||
      Boolean(s?.data?.items?.[0]?.tracking?.common_attributes?.order_id)
    )
  }

  function collectOrderSnippets(page) {
    const out = []
    const walk = (node) => {
      if (!node) return
      if (Array.isArray(node)) return node.forEach(walk)
      if (typeof node !== 'object') return
      if (node.widget_type && isOrderSnippet(node)) out.push(node)
      for (const v of Object.values(node)) walk(v)
    }
    walk(page)
    return out
  }

  function toListRecord(snippet, exportedAt) {
    const o = listOrder(snippet)
    return {
      id: o.id,
      cart_id: o.cart_id,
      date: parseDate(o.subtitle, exportedAt),
      total: money(o.subtitle),
      currency: 'INR',
      status: o.status,
      payment: null,
      items: [],
    }
  }

  function toDetailRecord(listSnippet, detail, exportedAt) {
    const base = toListRecord(listSnippet, exportedAt)
    const snips = detail?.response?.snippets ?? []
    const items = snips
      .filter(
        (s) =>
          String(s.widget_type || '').includes('image_text_snippet') &&
          s.data?.title?.text &&
          (s.data?.subtitle3?.text || s.data?.subtitle?.text),
      )
      .map((s) => ({
        name: s.data.title.text.trim(),
        qty: Number(/x\s*(\d+)\s*$/i.exec(s.data.subtitle1?.text ?? '')?.[1] ?? 1),
        price: money(String(s.data.subtitle3?.text || s.data.subtitle?.text || '').replace(/~~.*?~~/g, '')),
      }))
    const bill = snips
      .filter((s) => s.widget_type === 'cart_bill_item')
      .map((s) => ({ label: s.data?.left_header?.text ?? '', amount: s.data?.right_header?.text }))
    const finalRow =
      bill.find((b) => /bill total|grand total|to pay|amount paid/i.test(b.label)) ?? bill.at(-1)
    const all = snips.flatMap((s) => texts(s.data))
    const paid = all.map((t) => /^Paid via\s+(.+)/i.exec(t)?.[1]).find(Boolean)
    const placed = snips.find((s) => /order placed/i.test(s.data?.title?.text ?? ''))?.data?.subtitle2
      ?.text
    return {
      ...base,
      date: base.date || parseDate(placed, exportedAt),
      total: base.total ?? (finalRow ? money(finalRow.amount) : null),
      payment: paid ? maskPayment(paid) : null,
      items,
    }
  }

  function download(name, text) {
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([text], { type: 'application/json' })),
      download: name,
    })
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(a.href)
  }

  async function fetchAllList(exportedAt = new Date()) {
    ui('Fetching order list…', 5)
    const snippets = []
    let page = await post('/v1/layout/order_history', {})
    for (;;) {
      const found = collectOrderSnippets(page)
      for (const s of found) snippets.push(s)
      ui(`Listed ${snippets.length} orders…`, Math.min(40, 5 + snippets.length))
      const next = page.response?.pagination?.next_url || page.pagination?.next_url
      if (!next) break
      await sleep(DELAY_MS)
      page = await post(next, page.postback_params || page.response?.postback_params || {})
    }
    if (!snippets.length) {
      throw new Error(
        'No orders found in API response. Confirm you are logged in and can see orders on this page, then try again.',
      )
    }
    return snippets.map((s) => toListRecord(s, exportedAt))
  }

  async function enrichDetails(listRecords, snippets, exportedAt) {
    const out = []
    for (let i = 0; i < snippets.length; i++) {
      const s = snippets[i]
      const o = listOrder(s)
      if (!o.id || !o.cart_id) {
        out.push(listRecords[i])
        continue
      }
      await sleep(DELAY_MS)
      try {
        const detail = await post(
          `/v1/layout/order_details_v2?cart_id=${o.cart_id}&order_id=${o.id}`,
          {},
        )
        out.push(toDetailRecord(s, detail, exportedAt))
      } catch (err) {
        console.warn('[blinkit-spend] detail failed', o.id, err)
        out.push(listRecords[i])
      }
      ui(`Details ${i + 1}/${snippets.length}`, 40 + ((i + 1) / snippets.length) * 55)
    }
    return out
  }

  async function run({ withDetails }) {
    const d = diagnose()
    if (!d.hostOk) throw new Error('Open this on blinkit.com first.')
    if (!d.hasAccessToken) {
      throw new Error(
        'Not logged in (no access token). Log in on blinkit.com, open Account → Orders, then run again.',
      )
    }
    if (!d.hasAuthKey) {
      ui('Warning: auth_key missing — trying anyway with cookies…')
    }

    const exportedAt = new Date()
    ui('Fetching order list…', 5)
    const snippets = []
    let page = await post('/v1/layout/order_history', {})
    for (;;) {
      const found = collectOrderSnippets(page)
      snippets.push(...found)
      ui(`Listed ${snippets.length} orders…`, Math.min(35, 5 + snippets.length / 2))
      const next = page.response?.pagination?.next_url || page.pagination?.next_url
      if (!next) break
      await sleep(DELAY_MS)
      page = await post(next, page.postback_params || page.response?.postback_params || {})
    }
    if (!snippets.length) {
      throw new Error(
        'API returned 0 order cards. Scroll your Orders page once, refresh, stay logged in, retry.',
      )
    }

    let records = snippets.map((s) => toListRecord(s, exportedAt))
    if (withDetails) {
      records = await enrichDetails(records, snippets, exportedAt)
    }

    download('blinkit-orders.PERSONAL.json', JSON.stringify(records, null, 1))
    const delivered = records.filter((r) => r.status === 'DELIVERED' && (r.total || 0) > 0)
    const total = delivered.reduce((s, r) => s + (r.total || 0), 0)
    ui(
      `Done: ${records.length} orders · delivered spend ≈ ₹${Math.round(total).toLocaleString('en-IN')}. File downloaded.`,
      100,
    )
    return records.length
  }

  function mountPanel() {
    if (document.getElementById('blinkit-spend-panel')) return
    const panel = document.createElement('div')
    panel.id = 'blinkit-spend-panel'
    panel.innerHTML = `
      <div style="font:700 14px system-ui;margin-bottom:8px">Blinkit Spend export</div>
      <div id="blinkit-spend-status" style="font:500 12px/1.4 system-ui;opacity:.9;min-height:2.6em">
        Ready. Use Fast totals first (works for yearly spend). Full details is slower.
      </div>
      <div style="height:6px;background:rgba(0,0,0,.15);border-radius:99px;overflow:hidden;margin:10px 0 12px">
        <div id="blinkit-spend-bar" style="height:100%;width:0;background:#142018;transition:width .25s"></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button id="blinkit-spend-fast" style="flex:1;padding:8px 10px;border:0;border-radius:8px;background:#142018;color:#fff;font:700 12px system-ui;cursor:pointer">Fast totals</button>
        <button id="blinkit-spend-full" style="flex:1;padding:8px 10px;border:0;border-radius:8px;background:#fff;color:#142018;font:700 12px system-ui;cursor:pointer">Full + items</button>
        <button id="blinkit-spend-diag" style="padding:8px 10px;border:0;border-radius:8px;background:rgba(255,255,255,.55);font:700 12px system-ui;cursor:pointer">Diagnose</button>
      </div>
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
      fontFamily: 'system-ui,sans-serif',
    })
    document.body.appendChild(panel)

    const lock = async (fn) => {
      const buttons = panel.querySelectorAll('button')
      buttons.forEach((b) => (b.disabled = true))
      try {
        await fn()
      } catch (err) {
        ui(`FAILED: ${err.message || err}`)
        console.error(err)
      } finally {
        buttons.forEach((b) => (b.disabled = false))
      }
    }

    panel.querySelector('#blinkit-spend-fast').onclick = () => lock(() => run({ withDetails: false }))
    panel.querySelector('#blinkit-spend-full').onclick = () => lock(() => run({ withDetails: true }))
    panel.querySelector('#blinkit-spend-diag').onclick = () => {
      const r = diagnose()
      ui(
        `token:${r.hasAccessToken ? 'yes' : 'NO'} key:${r.hasAuthKey ? 'yes' : 'NO'} device:${r.hasDeviceId ? 'yes' : 'NO'}`,
      )
    }
  }

  mountPanel()
  diagnose()
  ui('Panel ready — click Fast totals.')
  window.blinkitSpendDiagnose = diagnose
  window.blinkitSpendExport = run
})()
