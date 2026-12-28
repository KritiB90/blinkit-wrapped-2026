/**
 * Instamart → Excel (CSV) + JSON for 2026  (v2 — capture-first)
 *
 * Run on https://instamart.in while logged in (account-details or Orders):
 * 1) F12 → Console → allow pasting if needed
 * 2) Paste this whole file → Enter
 * 3) Capture starts automatically — open Orders / Past orders and SCROLL
 * 4) When the panel shows captured count > 0, click Export 2026
 *
 * If APIs alone return empty: use Capture (default) or app Account Statements PDF.
 * Never paste cookies / OTP.
 */
(() => {
  const YEAR = 2026
  const DELAY_MS = 900
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  const state = {
    captureOn: true,
    captured: [],
    seenIds: new Set(),
    lastUrls: [],
    lastApiSamples: [], // {url, status, preview}
    interestingUrls: [],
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
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`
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
    for (const k of Object.keys(localStorage)) {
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
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/json',
      __fetch_req__: 'true',
      platform: 'web',
    }
    const cookies = cookieMap()
    const tid =
      cookies.tid ||
      cookies._session_tid ||
      localStorage.getItem('tid') ||
      sessionStorage.getItem('tid')
    const sid = cookies.sid || cookies.__SW || localStorage.getItem('sid')
    const deviceId =
      cookies.deviceId ||
      cookies.device_id ||
      localStorage.getItem('deviceId') ||
      localStorage.getItem('device_id')
    const token =
      cookies.token ||
      cookies.access_token ||
      localStorage.getItem('token') ||
      localStorage.getItem('access_token')
    if (tid) {
      h.tid = tid
      h['session-tid'] = tid
    }
    if (sid) h.sid = sid
    if (deviceId) {
      h['device-id'] = deviceId
      h.deviceId = deviceId
    }
    if (token) {
      h.token = token
      h.Authorization = `Bearer ${token}`
    }
    const loc = pickLatLng()
    if (loc) {
      h.lat = loc.lat
      h.lng = loc.lng
      h.lon = loc.lng
    }
    return h
  }

  function rememberSample(url, status, json) {
    const preview = {
      url,
      status,
      keys: json && typeof json === 'object' ? Object.keys(json).slice(0, 20) : [],
      statusCode: json?.statusCode ?? json?.status_code ?? null,
      statusMessage: json?.statusMessage ?? json?.message ?? null,
      dataType: Array.isArray(json?.data)
        ? `array(${json.data.length})`
        : json?.data && typeof json.data === 'object'
          ? `object keys=${Object.keys(json.data).slice(0, 12).join(',')}`
          : typeof json?.data,
      orderCountGuess: collectOrdersDeep(json).length,
    }
    state.lastApiSamples.unshift(preview)
    if (state.lastApiSamples.length > 15) state.lastApiSamples.pop()
    window.__imXlLastOrdersResponse = json
    window.__imXlLastApiSamples = state.lastApiSamples
    return preview
  }

  async function fetchJson(url, init = {}) {
    const absolute = url.startsWith('http') ? url : `${location.origin}${url}`
    const loc = pickLatLng()
    let finalUrl = absolute
    if (loc && !/[?&]lat=/.test(absolute)) {
      const u = new URL(absolute, location.origin)
      if (!u.searchParams.has('lat')) u.searchParams.set('lat', loc.lat)
      if (!u.searchParams.has('lng')) u.searchParams.set('lng', loc.lng)
      finalUrl = u.toString()
    }
    const r = await fetch(finalUrl, {
      method: init.method || 'GET',
      credentials: 'include',
      headers: { ...buildHeaders(), ...(init.headers || {}) },
      body: init.body,
    })
    const text = await r.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      throw new Error(`Non-JSON from ${finalUrl} (HTTP ${r.status}) body=${text.slice(0, 80)}`)
    }
    rememberSample(finalUrl, r.status, json)
    return { ok: r.ok, status: r.status, json, url: finalUrl, text }
  }

  function looksLikeOrder(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return false
    const id = o.order_id ?? o.orderId ?? o.orderID ?? o.id
    if (id == null || id === '') return false
    const hasMoney =
      o.order_total != null ||
      o.totalAmount != null ||
      o.total != null ||
      o.grand_total != null ||
      o.billDetails != null ||
      o.order_items != null ||
      o.items != null ||
      o.itemList != null ||
      o.restaurant_name != null ||
      o.storeName != null ||
      o.order_status != null ||
      o.status != null ||
      o.order_time != null ||
      o.createdAt != null
    return hasMoney
  }

  function collectOrdersDeep(node, out = [], depth = 0, seen = new Set()) {
    if (depth > 10 || node == null) return out
    if (typeof node !== 'object') return out
    if (seen.has(node)) return out
    seen.add(node)

    if (Array.isArray(node)) {
      if (node.length && looksLikeOrder(node[0])) {
        for (const o of node) if (looksLikeOrder(o)) out.push(o)
        return out
      }
      for (const x of node) collectOrdersDeep(x, out, depth + 1, seen)
      return out
    }

    if (looksLikeOrder(node)) out.push(node)

    for (const k of Object.keys(node)) {
      const v = node[k]
      if (v && typeof v === 'object') collectOrdersDeep(v, out, depth + 1, seen)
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
    if (/instamart\.(in|swiggy\.com)$/i.test(location.hostname)) return true
    if (t && t !== 'regular' && t !== 'food') return true
    return true // capture feed on this host is treated as Instamart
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
    const id = String(o.order_id ?? o.orderId ?? o.orderID ?? o.id ?? '')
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
      const id = String(o.order_id ?? o.orderId ?? o.orderID ?? o.id ?? '')
      if (!id || state.seenIds.has(id)) continue
      state.seenIds.add(id)
      state.captured.push(o)
      added++
    }
    if (url) {
      state.lastUrls.push(url)
      if (state.lastUrls.length > 20) state.lastUrls.shift()
    }
    return added
  }

  function urlInteresting(url) {
    return /\/api\/|order|account|history|invoice|dash|widget|my-account|past/i.test(url)
  }

  function ingestNetworkJson(url, json) {
    if (!json) return 0
    if (urlInteresting(url)) {
      state.interestingUrls.push(url)
      if (state.interestingUrls.length > 40) state.interestingUrls.shift()
      rememberSample(url, 200, json)
    }
    const found = collectOrdersDeep(json)
    if (!found.length) return 0
    return rememberRawOrders(found, url)
  }

  function installCapture() {
    if (window.__imXlCaptureInstalledV2) return
    window.__imXlCaptureInstalledV2 = true
    const origFetch = window.fetch.bind(window)
    window.fetch = async (...args) => {
      const res = await origFetch(...args)
      if (!state.captureOn) return res
      try {
        const url = String(args[0]?.url || args[0] || '')
        if (!urlInteresting(url)) return res
        const clone = res.clone()
        const ct = clone.headers.get('content-type') || ''
        if (!/json|text|javascript/i.test(ct) && ct) {
          // still try parse
        }
        clone
          .text()
          .then((text) => {
            if (!text || text.length < 2) return
            try {
              const json = JSON.parse(text)
              const n = ingestNetworkJson(url, json)
              if (n) {
                setStatus(
                  `Captured +${n} (total ${state.captured.length}). Keep scrolling, then Export.`,
                )
              } else if (/order/i.test(url)) {
                setStatus(
                  `Saw order URL but 0 parseable orders. Check console __imXlLastOrdersResponse. Captured=${state.captured.length}`,
                )
                console.log('[instamart-excel] order-ish response', url, json)
              }
            } catch {
              /* ignore non-json */
            }
          })
          .catch(() => {})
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
        if (!state.captureOn || !urlInteresting(reqUrl)) return
        try {
          const json = JSON.parse(xhr.responseText)
          const n = ingestNetworkJson(reqUrl, json)
          if (n) {
            setStatus(
              `Captured +${n} (total ${state.captured.length}). Keep scrolling, then Export.`,
            )
          }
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
      (o) => /deliver|complete|arriv|success/i.test(o.status || '') && (o.total || 0) > 0,
    )
    // If status labels are weird, still count positive totals for spend note
    const spendFallback = y2026
      .filter((o) => (o.total || 0) > 0 && !/cancel|fail|undeliver/i.test(o.status || ''))
      .reduce((s, o) => s + (o.total || 0), 0)
    const spend = delivered.length
      ? delivered.reduce((s, o) => s + (o.total || 0), 0)
      : spendFallback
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

    let note = `${YEAR}: ${y2026.length} orders · ${itemCount} items · spend ≈ ₹${Math.round(spend).toLocaleString('en-IN')} · CSV + JSON downloaded`
    if (!y2026.length) {
      note =
        'Still 0 for 2026. Leave Capture ON, hard-refresh, open Orders, scroll. Or paste Network → order request as cURL tip: run Diagnose.'
    }
    if (undated.length) note += ` · ${undated.length} undated skipped`
    setStatus(note)
  }

  async function tryInstamartOrdersApi() {
    const loc = pickLatLng()
    const qsVariants = [
      '',
      loc ? `?lat=${encodeURIComponent(loc.lat)}&lng=${encodeURIComponent(loc.lng)}` : null,
      '?page_number=0',
      '?pageNo=0',
      '?page=1',
      '?offset=0',
      '?size=20',
      '?limit=20',
      '?count=20',
      '?order_id=0',
      '?last_order_id=0',
      '?orderType=INSTAMART',
    ].filter(Boolean)

    const collected = []
    for (const qs of qsVariants) {
      try {
        const { json, url } = await fetchJson(`/api/instamart/orders${qs}`)
        const found = collectOrdersDeep(json)
        console.log('[instamart-excel] probe', url, {
          statusCode: json?.statusCode,
          statusMessage: json?.statusMessage,
          keys: json && typeof json === 'object' ? Object.keys(json) : [],
          found: found.length,
          sample: json,
        })
        if (found.length) {
          rememberRawOrders(found, url)
          collected.push(...found)
          // cursor pagination
          let guard = 0
          let lastId = found[found.length - 1]?.order_id ?? found[found.length - 1]?.orderId
          while (lastId != null && guard++ < 100) {
            await sleep(DELAY_MS)
            const page = await fetchJson(
              `/api/instamart/orders?order_id=${encodeURIComponent(lastId)}`,
            )
            const more = collectOrdersDeep(page.json)
            if (!more.length) break
            rememberRawOrders(more, page.url)
            collected.push(...more)
            const next = more[more.length - 1]?.order_id ?? more[more.length - 1]?.orderId
            if (String(next) === String(lastId)) break
            lastId = next
            setStatus(`API paging… ${state.captured.length}`)
          }
          return collected
        }
      } catch (e) {
        console.warn('[instamart-excel] probe fail', qs, e)
      }
    }
    return collected
  }

  async function diagnose() {
    setStatus('Diagnosing /api/instamart/orders — see console…')
    try {
      const { json, status, url, text } = await fetchJson('/api/instamart/orders')
      console.log('[instamart-excel] DIAG url', url)
      console.log('[instamart-excel] DIAG http', status)
      console.log('[instamart-excel] DIAG json', json)
      console.log('[instamart-excel] DIAG text', text.slice(0, 2000))
      console.log('[instamart-excel] DIAG samples', state.lastApiSamples)
      console.log('[instamart-excel] DIAG interesting urls', state.interestingUrls)
      console.log('[instamart-excel] DIAG captured', state.captured.length)
      try {
        await navigator.clipboard.writeText(text)
        setStatus(
          `Diagnose done (HTTP ${status}). Raw JSON copied to clipboard — paste it here in chat. Also in console as __imXlLastOrdersResponse.`,
        )
      } catch {
        setStatus(
          `Diagnose done (HTTP ${status}). Copy from console: copy(JSON.stringify(__imXlLastOrdersResponse))`,
        )
      }
    } catch (e) {
      setStatus(`Diagnose FAILED: ${e.message || e}`)
      console.error(e)
    }
  }

  async function export2026() {
    installCapture()
    state.captureOn = true

    if (state.captured.length) {
      setStatus(`Exporting ${state.captured.length} captured orders…`)
      finalize(state.captured, {
        via: 'capture',
        urls: state.lastUrls.slice(),
        samples: state.lastApiSamples.slice(0, 5),
      })
      return
    }

    setStatus('No captures yet — probing /api/instamart/orders…')
    const raw = await tryInstamartOrdersApi()
    if (raw.length) {
      finalize(raw, { via: 'api', samples: state.lastApiSamples.slice(0, 5) })
      return
    }

    const sample = state.lastApiSamples[0]
    setStatus(
      `Still 0 orders. API sample: HTTP ${sample?.status} statusCode=${sample?.statusCode} msg=${sample?.statusMessage || ''} keys=${(sample?.keys || []).join(',') || 'n/a'}. Keep Capture ON → open Orders → scroll, or click Diagnose and paste the JSON here.`,
    )
  }

  // tear down old panel if present
  document.getElementById('im-xl-panel')?.remove()

  installCapture()
  const panel = document.createElement('div')
  panel.id = 'im-xl-panel'
  panel.innerHTML = `
    <div style="font:700 14px system-ui;margin-bottom:8px">Instamart → Excel (${YEAR}) v2</div>
    <div id="im-xl-status" style="font:500 12px/1.4 system-ui;min-height:3.6em">
      Capture is ON. Open <b>Orders / Past orders</b>, scroll until count rises, then Export.
    </div>
    <button id="im-xl-go" style="margin-top:10px;width:100%;padding:10px;border:0;border-radius:8px;background:#5C1AFF;color:#fff;font:700 13px system-ui;cursor:pointer">
      Export ${YEAR}
    </button>
    <button id="im-xl-diag" style="margin-top:8px;width:100%;padding:9px;border:1px solid #5C1AFF;border-radius:8px;background:#fff;color:#5C1AFF;font:700 12px system-ui;cursor:pointer">
      Diagnose (copy API JSON)
    </button>
  `
  Object.assign(panel.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    width: '340px',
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
  panel.querySelector('#im-xl-diag').onclick = () => diagnose()
})()
