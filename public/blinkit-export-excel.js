/**
 * Blinkit → Excel (CSV) for 2026
 *
 * Run on https://blinkit.com/account/orders while logged in:
 * 1) F12 → Console
 * 2) If needed: allow pasting
 * 3) Paste this whole file → Enter
 * 4) Click the yellow "Export 2026 Excel" button
 *
 * Do NOT paste auth keys into chat. This uses your browser session only.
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

  function listOrder(snippet) {
    const head = snippet?.data?.items?.[0]
    const ca = head?.tracking?.common_attributes ?? {}
    const deeplink = ca.deeplink || ''
    return {
      id: ca.order_id ?? '',
      cart_id: /cart_id=(\d+)/.exec(deeplink)?.[1] ?? '',
      status: ca.order_status ?? '',
      subtitle: head?.data?.subtitle?.text ?? '',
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

  function csvEscape(v) {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }

  function downloadCsv(rows, filename) {
    const header = ['order_id', 'date', 'status', 'total_inr', 'year', 'included_in_spend']
    const lines = [header.join(',')]
    for (const r of rows) {
      lines.push(
        [r.id, r.date, r.status, r.total, r.year, r.included ? 'yes' : 'no'].map(csvEscape).join(','),
      )
    }
    const bom = '\uFEFF'
    const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: filename,
    })
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  function setStatus(msg) {
    const el = document.getElementById('bk-xl-status')
    if (el) el.textContent = msg
    console.log('[blinkit-excel]', msg)
  }

  async function export2026() {
    const token = headers().access_token
    if (!token) throw new Error('Not logged in — open Orders after signing in.')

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
    if (!snippets.length) throw new Error('No orders returned. Refresh Orders page and retry.')

    const now = new Date()
    const rows = snippets.map((s) => {
      const o = listOrder(s)
      const date = parseDate(o.subtitle, now)
      const total = money(o.subtitle)
      const year = date ? Number(date.slice(0, 4)) : null
      const included = year === YEAR && o.status === 'DELIVERED' && (total || 0) > 0
      return { id: o.id, date, status: o.status, total, year, included }
    })

    const y2026 = rows.filter((r) => r.year === YEAR)
    const spend = y2026.filter((r) => r.included).reduce((s, r) => s + (r.total || 0), 0)

    downloadCsv(y2026, `blinkit-orders-${YEAR}.csv`)
    // Also save JSON for the Blinkit Spend app
    const json = y2026.map((r) => ({
      id: r.id,
      date: r.date,
      total: r.total,
      currency: 'INR',
      status: r.status,
      payment: null,
      items: [],
    }))
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([JSON.stringify(json, null, 1)], { type: 'application/json' })),
      download: `blinkit-orders-${YEAR}.PERSONAL.json`,
    })
    document.body.appendChild(a)
    a.click()
    a.remove()

    setStatus(
      `${YEAR}: ${y2026.length} orders · delivered spend ≈ ₹${Math.round(spend).toLocaleString('en-IN')} · CSV + JSON downloaded`,
    )
  }

  if (document.getElementById('bk-xl-panel')) {
    setStatus('Panel already open.')
    return
  }
  const panel = document.createElement('div')
  panel.id = 'bk-xl-panel'
  panel.innerHTML = `
    <div style="font:700 14px system-ui;margin-bottom:8px">Blinkit → Excel (${YEAR})</div>
    <div id="bk-xl-status" style="font:500 12px/1.4 system-ui;min-height:2.4em">Ready</div>
    <button id="bk-xl-go" style="margin-top:10px;width:100%;padding:10px;border:0;border-radius:8px;background:#142018;color:#fff;font:700 13px system-ui;cursor:pointer">
      Export ${YEAR} Excel
    </button>
  `
  Object.assign(panel.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    width: '300px',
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
