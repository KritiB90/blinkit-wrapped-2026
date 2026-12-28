/**
 * Swiggy Food → Excel (CSV) + JSON for 2026
 *
 * Uses the same endpoint the website calls while you are logged in:
 *   GET https://www.swiggy.com/dapi/order/all
 *   GET https://www.swiggy.com/dapi/order/all?order_id=<last_id>  (next page)
 *
 * Each page already includes restaurant, bill total, and line items —
 * no separate detail call needed.
 *
 * Run on https://www.swiggy.com (Orders / My Account) while logged in:
 * 1) F12 → Console
 * 2) If Chrome blocks paste: type allow pasting → Enter
 * 3) Paste this whole file → Enter
 * 4) Click the orange "Export 2026" button
 *
 * Notes:
 * - Cookies / WAF stay in the browser (credentials: 'include'). Never paste tokens.
 * - Swiggy's web history can stop after recent pages (~1 year or fewer pages).
 *   If 2026 looks incomplete, use App → Account Statements (PDF) as a backup.
 */
(() => {
  const YEAR = 2026
  const DELAY_MS = 900
  const ORDER_URL = '/dapi/order/all'
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  function setStatus(msg) {
    const el = document.getElementById('sg-xl-status')
    if (el) el.textContent = msg
    console.log('[swiggy-excel]', msg)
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

  /** Parse Swiggy order_time into YYYY-MM-DD (local). */
  function parseOrderDate(raw) {
    if (raw == null || raw === '') return null
    if (typeof raw === 'number') {
      const ms = raw < 1e12 ? raw * 1000 : raw
      const d = new Date(ms)
      return Number.isNaN(d.getTime()) ? null : isoLocal(d)
    }
    const s = String(raw).trim()
    // ISO-ish
    const isoTry = Date.parse(s)
    if (!Number.isNaN(isoTry) && /^\d{4}-\d{2}-\d{2}/.test(s)) {
      return isoLocal(new Date(isoTry))
    }
    // e.g. "12/15/2026, 1:30 PM" or "15/12/2026 13:30"
    const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s)
    if (mdy) {
      const a = Number(mdy[1])
      const b = Number(mdy[2])
      const y = Number(mdy[3])
      // Prefer MM/DD when first > 12 impossible for day, else assume US if first part <= 12
      let month
      let day
      if (a > 12) {
        day = a
        month = b
      } else if (b > 12) {
        month = a
        day = b
      } else {
        // Swiggy web commonly uses M/D/YYYY
        month = a
        day = b
      }
      const d = new Date(y, month - 1, day)
      return Number.isNaN(d.getTime()) ? null : isoLocal(d)
    }
    const d = new Date(s)
    return Number.isNaN(d.getTime()) ? null : isoLocal(d)
  }

  function isoLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  async function fetchPage(orderId) {
    const url = orderId == null ? ORDER_URL : `${ORDER_URL}?order_id=${encodeURIComponent(orderId)}`
    for (let attempt = 0, wait = 6000; ; attempt++) {
      const r = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
      })
      if ((r.status === 429 || r.status === 202) && attempt < 6) {
        setStatus(`Throttled / challenge (HTTP ${r.status}) — wait ${wait / 1000}s…`)
        await sleep(wait)
        wait = Math.min(wait * 2, 60000)
        continue
      }
      const text = await r.text()
      if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`)
      if (!text || !text.trim()) {
        if (attempt < 4) {
          setStatus('Empty body (possible WAF) — retrying…')
          await sleep(wait)
          wait = Math.min(wait * 2, 60000)
          continue
        }
        throw new Error('Empty response from Swiggy — stay on swiggy.com while logged in and retry.')
      }
      let json
      try {
        json = JSON.parse(text)
      } catch {
        throw new Error('Non-JSON response — open Orders page on www.swiggy.com and try again.')
      }
      // Swiggy often returns HTTP 200 with statusCode in body
      const code = json.statusCode ?? json.status_code
      if (code != null && Number(code) !== 0 && Number(code) !== 200) {
        const msg = json.statusMessage || json.message || `statusCode ${code}`
        throw new Error(`API error: ${msg}`)
      }
      return json.data || json
    }
  }

  function normalizeOrder(o) {
    const items = (o.order_items || o.items || []).map((it) => ({
      name: it.name || it.item_name || '',
      qty: num(it.quantity) ?? 1,
      price: num(it.total) ?? num(it.final_price) ?? num(it.base_price),
      is_veg: it.is_veg,
      category: it.category_details?.category || it.category || null,
    }))
    const date = parseOrderDate(o.order_time || o.ordered_time || o.order_date)
    return {
      id: String(o.order_id ?? o.id ?? ''),
      date,
      order_time_raw: o.order_time || o.ordered_time || null,
      status: o.order_status || o.status || '',
      total: num(o.order_total ?? o.total),
      currency: 'INR',
      restaurant: o.restaurant_name || o.restaurantName || null,
      restaurant_id: o.restaurant_id != null ? String(o.restaurant_id) : null,
      payment: o.payment_method || o.paymentMethod || null,
      delivery_charge: num(o.order_delivery_charge ?? o.delivery_charges),
      discount: num(o.order_discount ?? o.coupon_discount),
      rain_mode: o.rain_mode ?? null,
      on_time: o.on_time ?? null,
      items,
      source: 'swiggy_food',
      detail_url: o.order_id
        ? `https://www.swiggy.com/my-account/orders/${o.order_id}`
        : null,
    }
  }

  function downloadOrdersCsv(orders) {
    const lines = [
      [
        'order_id',
        'date',
        'status',
        'restaurant',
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
          [o.id, o.date, o.status, o.restaurant, o.total, o.payment, '', '', '', '', o.detail_url]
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
            o.restaurant,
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
    download(`swiggy-orders-${YEAR}.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8')
  }

  async function export2026() {
    if (!/(^|\.)swiggy\.com$/i.test(location.hostname)) {
      throw new Error('Open this on https://www.swiggy.com (logged in), then paste again.')
    }

    setStatus('Fetching order pages…')
    const raw = []
    let page = await fetchPage(null)
    let batch = page.orders || []
    const reportedTotal = page.total_orders ?? page.totalOrders ?? null
    if (reportedTotal != null) setStatus(`Account reports ~${reportedTotal} orders — paging…`)

    if (!batch.length) {
      throw new Error('No orders returned. Open My Account → Orders, confirm you are logged in, retry.')
    }

    for (;;) {
      raw.push(...batch)
      setStatus(`Listed ${raw.length}${reportedTotal != null ? ` / ~${reportedTotal}` : ''} orders…`)
      const lastId = batch[batch.length - 1]?.order_id
      if (lastId == null) break
      await sleep(DELAY_MS)
      page = await fetchPage(lastId)
      batch = page.orders || []
      if (!batch.length) break
      // Safety: avoid infinite loop if API repeats the same cursor
      if (String(batch[batch.length - 1]?.order_id) === String(lastId)) break
    }

    const normalized = raw.map(normalizeOrder)
    const y2026 = normalized.filter((o) => o.date && Number(o.date.slice(0, 4)) === YEAR)
    const undated = normalized.filter((o) => !o.date)

    const delivered = y2026.filter(
      (o) => /deliver/i.test(o.status || '') && (o.total || 0) > 0,
    )
    const spend = delivered.reduce((s, o) => s + (o.total || 0), 0)
    const itemCount = y2026.reduce((s, o) => s + (o.items?.length || 0), 0)

    downloadOrdersCsv(y2026)
    download(
      `swiggy-orders-${YEAR}.PERSONAL.json`,
      JSON.stringify(
        {
          source: 'swiggy_food',
          year: YEAR,
          exported_at: new Date().toISOString(),
          pages_fetched_orders: normalized.length,
          reported_total_orders: reportedTotal,
          undated_skipped: undated.length,
          orders: y2026,
        },
        null,
        1,
      ),
      'application/json',
    )

    let note = `${YEAR}: ${y2026.length} orders · ${itemCount} items · delivered spend ≈ ₹${Math.round(spend).toLocaleString('en-IN')} · CSV + JSON downloaded`
    if (reportedTotal != null && normalized.length < Number(reportedTotal)) {
      note += ` · WARNING: only got ${normalized.length} of ~${reportedTotal} — web history may be capped; use Account Statements PDF if 2026 looks short`
    }
    if (undated.length) note += ` · ${undated.length} undated skipped`
    setStatus(note)
  }

  if (document.getElementById('sg-xl-panel')) {
    setStatus('Panel already open — click Export again.')
    return
  }

  const panel = document.createElement('div')
  panel.id = 'sg-xl-panel'
  panel.innerHTML = `
    <div style="font:700 14px system-ui;margin-bottom:8px">Swiggy Food → Excel (${YEAR})</div>
    <div id="sg-xl-status" style="font:500 12px/1.4 system-ui;min-height:2.8em">
      Ready — pages /dapi/order/all with your browser session (~0.9s each).
    </div>
    <button id="sg-xl-go" style="margin-top:10px;width:100%;padding:10px;border:0;border-radius:8px;background:#FC8019;color:#fff;font:700 13px system-ui;cursor:pointer">
      Export ${YEAR} Food orders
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
    background: '#fff',
    color: '#282c3f',
    border: '2px solid #FC8019',
    boxShadow: '0 12px 40px rgba(0,0,0,.25)',
  })
  document.body.appendChild(panel)
  panel.querySelector('#sg-xl-go').onclick = async () => {
    const btn = panel.querySelector('#sg-xl-go')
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
