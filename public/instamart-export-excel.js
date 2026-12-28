/**
 * Instamart → Excel (CSV) + JSON for 2026
 *
 * Run while logged in on:
 *   https://instamart.in/account-details
 *   (or https://instamart.in / https://instamart.swiggy.com / Orders)
 *
 * 1) F12 → Console
 * 2) If Chrome blocks paste: type allow pasting → Enter
 * 3) Paste this whole file → Enter
 * 4) Click "Export 2026" (tries Instamart APIs first)
 *    OR "Capture from page" → open Past / Orders and scroll → Export again
 *
 * Never paste cookies or OTP. Requests use your browser session only.
 *
 * Fallback if web history is short: Swiggy app → Account Statements → Instamart PDF.
 */
(() => {
  const YEAR = 2026
  const DELAY_MS = 900
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  const state = {
    captureOn: false,
    captured: [], // raw order-like objects from network
    seenIds: new Set(),
    lastUrls: [],
  }

  function setStatus(msg) {
    const el = document.getElementById('im-xl-status')
    if (el) el.textContent = msg
    console.log('[instamart-excel]', msg)
  }

  function csvEscape(v) {
    const s = v == null ? '' : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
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

  function num(v) {
    if (v == null || v === '') return null
    if (typeof v === 'number' && Number.isFinite(v)) return v
    const n = Number(String(v).replace(/[₹,\s]/g, ''))
    return Number.isFinite(n) ? n : null
  }

  function isoLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  function parseOrderDate(raw) {
    if (raw == null || raw === '') return null
    if (typeof raw === 'number') {
      const ms = raw < 1e12 ? raw * 1000 : raw
      const d = new Date(ms)
      return Number.isNaN(d.getTime()) ? null : isoLocal(d)
    }
    const s = String(raw).trim()
    if (/^\d{10,13}$/.test(s)) {
      const n = Number(s)
      const ms = n < 1e12 ? n * 1000 : n
      const d = new Date(ms)
      return Number.isNaN(d.getTime()) ? null : isoLocal(d)
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const d = new Date(s)
      return Number.isNaN(d.getTime()) ? null : isoLocal(d)
    }
    const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s)
    if (mdy) {
      const a = Number(mdy[1])
      const b = Number(mdy[2])
      const y = Number(mdy[3])
      let month
      let day
      if (a > 12) {
        day = a
        month = b
      } else if (b > 12) {
        month = a
        day = b
      } else {
        month = a
        day = b
      }
      const d = new Date(y, month - 1, day)
      return Number.isNaN(d.getTime()) ? null : isoLocal(d)
    }
    const d = new Date(s)
    return Number.isNaN(d.getTime()) ? null : isoLocal(d)
  }

  function cookieMap() {
    return Object.fromEntries(
      document.cookie
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => {
          const i = p.indexOf('=')
          return [p.slice(0, i), decodeURIComponent(p.slice(i + 1) || '')]
        }),
    )
  }

  function safeJson(raw, fallback = null) {
    try {
      return raw ? JSON.parse(raw) : fallback
    } catch {
      return fallback
    }
  }

  function pickLatLng() {
    const cookies = cookieMap()
    const keys = Object.keys(localStorage)
    for (const k of keys) {
      const v = safeJson(localStorage.getItem(k))
      if (!v || typeof v !== 'object') continue
      const lat = v.lat ?? v.latitude ?? v.coords?.lat
      const lng = v.lng ?? v.lon ?? v.longitude ?? v.coords?.lng ?? v.coords?.lon
      if (lat != null && lng != null) return { lat: String(lat), lng: String(lng) }
    }
    if (cookies.lat && (cookies.lng || cookies.lon)) {
      return { lat: cookies.lat, lng: cookies.lng || cookies.lon }
    }
    return null
  }

  function buildHeaders() {
    const h = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }
    const cookies = cookieMap()
    const tid = cookies.tid || cookies._session_tid || localStorage.getItem('tid')
    const deviceId =
      cookies.deviceId ||
      cookies.device_id ||
      localStorage.getItem('deviceId') ||
      localStorage.getItem('device_id')
    if (tid) h.tid = tid
    if (deviceId) h['device-id'] = deviceId
    const loc = pickLatLng()
    if (loc) {
      h.lat = loc.lat
      h.lng = loc.lng
    }
    return h
  }

  async function fetchJson(url, init = {}) {
    const absolute = url.startsWith('http') ? url : `${location.origin}${url}`
    for (let attempt = 0, wait = 5000; ; attempt++) {
      const r = await fetch(absolute, {
        method: init.method || 'GET',
        credentials: 'include',
        headers: { ...buildHeaders(), ...(init.headers || {}) },
        body: init.body,
      })
      const text = await r.text()
      if ((r.status === 429 || r.status === 202) && attempt < 5) {
        setStatus(`Throttled (HTTP ${r.status}) — wait ${wait / 1000}s…`)
        await sleep(wait)
        wait = Math.min(wait * 2, 60000)
        continue
      }
      if (!text.trim()) {
        if (attempt < 3) {
          await sleep(wait)
          continue
        }
        throw new Error(`Empty response from ${absolute}`)
      }
      let json
      try {
        json = JSON.parse(text)
      } catch {
        throw new Error(`Non-JSON from ${absolute} (HTTP ${r.status})`)
      }
      return { ok: r.ok, status: r.status, json, url: absolute }
    }
  }

  function looksLikeOrder(o) {
    if (!o || typeof o !== 'object') return false
    const id = o.order_id ?? o.orderId ?? o.id
    const total = o.order_total ?? o.totalAmount ?? o.total ?? o.grand_total
    const items = o.order_items || o.items || o.itemList
    return id != null && (total != null || (Array.isArray(items) && items.length))
  }

  function collectOrdersDeep(node, out = [], depth = 0) {
    if (depth > 8 || node == null) return out
    if (Array.isArray(node)) {
      if (node.length && looksLikeOrder(node[0])) {
        for (const o of node) if (looksLikeOrder(o)) out.push(o)
        return out
      }
      for (const x of node) collectOrdersDeep(x, out, depth + 1)
      return out
    }
    if (typeof node === 'object') {
      for (const k of ['orders', 'orderList', 'past_orders', 'data', 'cards']) {
        if (node[k] != null) collectOrdersDeep(node[k], out, depth + 1)
      }
      // card wrappers
      if (node.card && typeof node.card === 'object') collectOrdersDeep(node.card, out, depth + 1)
      if (node.order && looksLikeOrder(node.order)) out.push(node.order)
    }
    return out
  }

  function isInstamartOrder(o) {
    const t = String(
      o.order_type ?? o.orderType ?? o.service_line ?? o.serviceLine ?? o.sub_platform ?? '',
    ).toLowerCase()
    if (/instamart|im_dash|\bdash\b|stores|grocery/.test(t)) return true
    if (t === 'regular' || t === 'food') return false
    const blob = JSON.stringify(o).toLowerCase()
    if (blob.includes('instamart')) return true
    // On Instamart hosts, assume feed is already Instamart-only
    if (/instamart\.(in|swiggy\.com)$/i.test(location.hostname)) return true
    // Non-regular types on Swiggy feed are often Instamart / stores
    if (t && t !== 'regular' && t !== 'food') return true
    return false
  }

  function normalizeOrder(o) {
    const items = (o.order_items || o.items || o.itemList || []).map((it) => ({
      name: it.name || it.item_name || it.productName || '',
      qty: num(it.quantity ?? it.qty) ?? 1,
      price:
        num(it.total) ??
        num(it.final_price) ??
        num(it.price) ??
        num(it.base_price) ??
        num(it.effective_item_price),
      category: it.category_details?.category || it.category || null,
    }))
    const id = String(o.order_id ?? o.orderId ?? o.id ?? '')
    const date = parseOrderDate(
      o.order_time ||
        o.ordered_time ||
        o.createdAt ||
        o.created_at ||
        o.order_date ||
        o.delivered_time_in_seconds ||
        o.placed_at,
    )
    const total =
      num(o.order_total) ??
      num(o.totalAmount) ??
      num(o.billDetails?.grandTotal) ??
      num(o.grand_total) ??
      num(o.total)
    return {
      id,
      date,
      order_time_raw: o.order_time || o.createdAt || o.ordered_time || null,
      status: o.order_status || o.status || o.historyStatus || o.currentStatus || '',
      total,
      currency: 'INR',
      store: o.storeName || o.restaurant_name || o.store_name || o.merchant || null,
      payment: o.payment_method || o.paymentMethod || null,
      order_type: o.order_type || o.orderType || null,
      items,
      source: 'instamart',
      detail_url: id
        ? `${location.origin}/order-detail?orderId=${encodeURIComponent(id)}`
        : null,
    }
  }

  function rememberRawOrders(orders, url) {
    let added = 0
    for (const o of orders) {
      const id = String(o.order_id ?? o.orderId ?? o.id ?? '')
      if (!id || state.seenIds.has(id)) continue
      state.seenIds.add(id)
      state.captured.push(o)
      added++
    }
    if (url) {
      state.lastUrls.push(url)
      if (state.lastUrls.length > 12) state.lastUrls.shift()
    }
    return added
  }

  function installCapture() {
    if (window.__imXlCaptureInstalled) return
    window.__imXlCaptureInstalled = true
    const origFetch = window.fetch.bind(window)
    window.fetch = async (...args) => {
      const res = await origFetch(...args)
      if (!state.captureOn) return res
      try {
        const url = String(args[0]?.url || args[0] || '')
        if (!/order/i.test(url)) return res
        const clone = res.clone()
        clone.json().then((json) => {
          const found = collectOrdersDeep(json)
          const n = rememberRawOrders(found, url)
          if (n) setStatus(`Captured +${n} (total ${state.captured.length}) from network…`)
        }).catch(() => {})
      } catch {
        /* ignore */
      }
      return res
    }
    const OrigXHR = window.XMLHttpRequest
    function WrappedXHR() {
      const xhr = new OrigXHR()
      let reqUrl = ''
      const open = xhr.open
      xhr.open = function (method, url, ...rest) {
        reqUrl = String(url || '')
        return open.call(this, method, url, ...rest)
      }
      xhr.addEventListener('load', function () {
        if (!state.captureOn || !/order/i.test(reqUrl)) return
        try {
          const json = JSON.parse(xhr.responseText)
          const found = collectOrdersDeep(json)
          const n = rememberRawOrders(found, reqUrl)
          if (n) setStatus(`Captured +${n} (total ${state.captured.length}) from network…`)
        } catch {
          /* ignore */
        }
      })
      return xhr
    }
    window.XMLHttpRequest = WrappedXHR
  }

  function downloadOrdersCsv(orders) {
    const lines = [
      [
        'order_id',
        'date',
        'status',
        'store',
        'total_inr',
        'payment',
        'item_name',
        'qty',
        'item_price_inr',
        'category',
        'detail_url',
      ].join(','),
    ]
    for (const o of orders) {
      if (!o.items?.length) {
        lines.push(
          [o.id, o.date, o.status, o.store, o.total, o.payment, '', '', '', '', o.detail_url]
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
            o.store,
            o.total,
            o.payment,
            item.name,
            item.qty,
            item.price,
            item.category,
            o.detail_url,
          ]
            .map(csvEscape)
            .join(','),
        )
      }
    }
    download(`instamart-orders-${YEAR}.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8')
  }

  function finalize(rawOrders, meta = {}) {
    const instamartRaw = rawOrders.filter(isInstamartOrder)
    const normalized = instamartRaw.map(normalizeOrder)
    const y2026 = normalized.filter((o) => o.date && Number(o.date.slice(0, 4)) === YEAR)
    const undated = normalized.filter((o) => !o.date)
    const delivered = y2026.filter(
      (o) => /deliver|complete|arriv/i.test(o.status || '') && (o.total || 0) > 0,
    )
    const spend = delivered.reduce((s, o) => s + (o.total || 0), 0)
    const itemCount = y2026.reduce((s, o) => s + (o.items?.length || 0), 0)

    downloadOrdersCsv(y2026)
    download(
      `instamart-orders-${YEAR}.PERSONAL.json`,
      JSON.stringify(
        {
          source: 'instamart',
          year: YEAR,
          exported_at: new Date().toISOString(),
          host: location.host,
          meta,
          undated_skipped: undated.length,
          orders: y2026,
        },
        null,
        1,
      ),
      'application/json',
    )

    let note = `${YEAR}: ${y2026.length} Instamart orders · ${itemCount} items · delivered spend ≈ ₹${Math.round(spend).toLocaleString('en-IN')} · CSV + JSON downloaded`
    if (!y2026.length) {
      note +=
        ' · No 2026 rows yet — click Capture, open Orders / Past orders, scroll, then Export again (or use Account Statements PDF)'
    }
    if (undated.length) note += ` · ${undated.length} undated skipped`
    setStatus(note)
  }

  async function tryInstamartOrdersApi() {
    const qsVariants = [
      '',
      '?order_id=',
      '?page=0',
      '?offset=0&limit=20',
      '?count=20',
      '?orderType=INSTAMART',
      '?order_type=INSTAMART',
    ]
    const paths = ['/api/instamart/orders', '/api/instamart/order/all']
    const collected = []
    const errors = []

    for (const path of paths) {
      for (const qs of qsVariants) {
        try {
          const { ok, status, json, url } = await fetchJson(path + qs)
          const found = collectOrdersDeep(json)
          if (found.length) {
            rememberRawOrders(found, url)
            collected.push(...found)
            setStatus(`API hit ${path}${qs || ''} → ${found.length} orders`)
            // paginate if cursor-like next id present
            let guard = 0
            let lastId = found[found.length - 1]?.order_id ?? found[found.length - 1]?.orderId
            while (lastId != null && guard++ < 80) {
              await sleep(DELAY_MS)
              const page = await fetchJson(
                `${path}?order_id=${encodeURIComponent(lastId)}`,
              )
              const more = collectOrdersDeep(page.json)
              if (!more.length) break
              rememberRawOrders(more, page.url)
              collected.push(...more)
              const next = more[more.length - 1]?.order_id ?? more[more.length - 1]?.orderId
              if (String(next) === String(lastId)) break
              lastId = next
              setStatus(`Paged Instamart orders… ${state.captured.length}`)
            }
            return collected
          }
          const code = json?.statusCode ?? json?.status_code
          if (!ok || (code != null && Number(code) !== 0 && Number(code) !== 200)) {
            errors.push(`${path}${qs}: HTTP ${status} ${json?.statusMessage || json?.message || ''}`)
          }
        } catch (e) {
          errors.push(`${path}${qs}: ${e.message || e}`)
        }
      }
    }
    if (errors.length) console.warn('[instamart-excel] API attempts', errors.slice(0, 8))
    return collected
  }

  async function trySwiggyDapi() {
    // Same-origin only when already on swiggy.com (avoids CORS from instamart.in)
    if (!/swiggy\.com$/i.test(location.hostname)) return []
    const collected = []
    let page = await fetchJson('/dapi/order/all')
    let batch = collectOrdersDeep(page.json)
    if (!batch.length) batch = page.json?.data?.orders || []
    for (;;) {
      if (!batch.length) break
      rememberRawOrders(batch, page.url)
      collected.push(...batch)
      const lastId = batch[batch.length - 1]?.order_id
      if (lastId == null) break
      await sleep(DELAY_MS)
      page = await fetchJson(`/dapi/order/all?order_id=${encodeURIComponent(lastId)}`)
      batch = page.json?.data?.orders || collectOrdersDeep(page.json)
      if (!batch.length) break
      if (String(batch[batch.length - 1]?.order_id) === String(lastId)) break
      setStatus(`Swiggy /dapi/order/all … ${collected.length}`)
    }
    return collected.filter(isInstamartOrder)
  }

  async function export2026() {
    installCapture()
    setStatus('Trying Instamart order APIs…')
    let raw = await tryInstamartOrdersApi()
    if (!raw.length) {
      setStatus('Trying Swiggy order feed (Instamart filter)…')
      raw = await trySwiggyDapi()
    }
    if (!raw.length && state.captured.length) {
      raw = state.captured
      setStatus(`Using ${raw.length} orders captured from page network…`)
    }
    if (!raw.length) {
      setStatus(
        'No orders yet. Click “Capture from page”, open Orders / Past orders, scroll to load history, then Export again.',
      )
      return
    }
    finalize(raw, {
      via: state.captured.length ? 'api_and_or_capture' : 'api',
      captured_count: state.captured.length,
      last_urls: state.lastUrls.slice(),
    })
  }

  if (document.getElementById('im-xl-panel')) {
    setStatus('Panel already open.')
    return
  }

  installCapture()
  const panel = document.createElement('div')
  panel.id = 'im-xl-panel'
  panel.innerHTML = `
    <div style="font:700 14px system-ui;margin-bottom:8px">Instamart → Excel (${YEAR})</div>
    <div id="im-xl-status" style="font:500 12px/1.4 system-ui;min-height:3.2em">
      Ready on ${location.host}. Prefer account-details / Orders while logged in.
    </div>
    <button id="im-xl-go" style="margin-top:10px;width:100%;padding:10px;border:0;border-radius:8px;background:#5C1AFF;color:#fff;font:700 13px system-ui;cursor:pointer">
      Export ${YEAR} Instamart orders
    </button>
    <button id="im-xl-cap" style="margin-top:8px;width:100%;padding:9px;border:1px solid #5C1AFF;border-radius:8px;background:#fff;color:#5C1AFF;font:700 12px system-ui;cursor:pointer">
      Capture from page (then open Orders & scroll)
    </button>
  `
  Object.assign(panel.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    width: '330px',
    padding: '14px',
    borderRadius: '14px',
    background: '#fff',
    color: '#1a1a1a',
    border: '2px solid #5C1AFF',
    boxShadow: '0 12px 40px rgba(0,0,0,.25)',
  })
  document.body.appendChild(panel)

  panel.querySelector('#im-xl-go').onclick = async () => {
    const btn = panel.querySelector('#im-xl-go')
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

  panel.querySelector('#im-xl-cap').onclick = () => {
    state.captureOn = true
    setStatus(
      'Capture ON — open Past / Orders, scroll to load more, wait until the counter rises, then click Export.',
    )
  }
})()
