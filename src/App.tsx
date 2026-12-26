import { useRef, useState, type DragEvent } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import './App.css'
import { SAMPLE_ORDERS } from './data/sampleOrders'
import { buildReport, inr, inrExact, parseOrdersFile } from './lib/analyze'
import type { SpendReport } from './types'

const YEAR = 2026
const PIE_COLORS = [
  '#1f6b3a',
  '#2f8f52',
  '#e8b92e',
  '#3d7a55',
  '#c4921d',
  '#5aa873',
  '#8f6b12',
  '#244f34',
  '#a8c9b2',
  '#6b8f78',
]

function downloadExcelCsv(report: SpendReport) {
  const header = ['order_id', 'date', 'status', 'total_inr', 'included']
  const lines = [header.join(',')]
  for (const o of report.orders) {
    const yearOk = o.date.startsWith(String(report.year))
    if (!yearOk) continue
    const cells = [
      o.id,
      o.date,
      o.status,
      String(o.total),
      o.included ? 'yes' : 'no',
    ].map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
    lines.push(cells.join(','))
  }
  // Category sheet-like second section
  lines.push('')
  lines.push('category,amount_inr,share_pct')
  for (const c of report.categories) {
    lines.push(
      [c.label, String(c.amount), String(Math.round(c.share * 1000) / 10)]
        .map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
        .join(','),
    )
  }
  const blob = new Blob(['\uFEFF' + lines.join('\n')], {
    type: 'text/csv;charset=utf-8',
  })
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: `blinkit-spend-${report.year}.csv`,
  })
  a.click()
  URL.revokeObjectURL(a.href)
}

function ReportView({
  report,
  onReset,
}: {
  report: SpendReport
  onReset: () => void
}) {
  const topCategory = report.categories[0]

  return (
    <div className="report">
      <div className="report-bar rise">
        <div>
          {report.isSample ? (
            <span className="sample-pill">Sample data · not your account</span>
          ) : (
            <span className="sample-pill">Your export · stays in this browser</span>
          )}
        </div>
        <div className="cta-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => downloadExcelCsv(report)}
          >
            Download Excel CSV
          </button>
          <button type="button" className="btn btn-soft" onClick={onReset}>
            Start over
          </button>
        </div>
      </div>

      <section className="panel total-card rise rise-delay-1">
        <p className="eyebrow">{report.year} Blinkit spend</p>
        <p className="amount">{inr(report.totalSpend)}</p>
        <p className="meta">
          Across {report.orderCount} delivered orders
          {topCategory
            ? ` · biggest bucket: ${topCategory.label} (${inr(topCategory.amount)})`
            : ''}
          {report.cancelledCount
            ? ` · ${report.cancelledCount} cancelled/failed excluded`
            : ''}
        </p>
      </section>

      <div className="stats rise rise-delay-2">
        <article className="panel stat">
          <p className="label">Orders</p>
          <p className="value">{report.orderCount}</p>
        </article>
        <article className="panel stat">
          <p className="label">Avg order</p>
          <p className="value">{inr(report.avgOrderValue)}</p>
        </article>
        <article className="panel stat">
          <p className="label">Categories</p>
          <p className="value">{report.categories.length}</p>
        </article>
      </div>

      <div className="grid-2 rise rise-delay-3">
        <section className="panel section">
          <h2>Monthly spend</h2>
          <p className="sub">Delivered order totals by month</p>
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.months} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(20,32,24,0.08)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#5f7366', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  tick={{ fill: '#5f7366', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                />
                <Tooltip
                  formatter={(value) => [inrExact(Number(value ?? 0)), 'Spend']}
                  labelFormatter={(label) => String(label)}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(20,32,24,0.1)',
                  }}
                />
                <Bar dataKey="amount" fill="#1f6b3a" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="panel section">
          <h2>Category mix</h2>
          <p className="sub">Estimated from item names + bill totals</p>
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={report.categories}
                  dataKey="amount"
                  nameKey="label"
                  innerRadius={58}
                  outerRadius={92}
                  paddingAngle={2}
                >
                  {report.categories.map((entry, index) => (
                    <Cell
                      key={entry.id}
                      fill={PIE_COLORS[index % PIE_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) => inrExact(Number(value ?? 0))}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(20,32,24,0.1)',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="grid-2">
        <section className="panel section">
          <h2>Where the money went</h2>
          <p className="sub">Logical grocery categories from your items</p>
          <ul className="category-list">
            {report.categories.map((cat) => (
              <li key={cat.id}>
                <div className="row-head">
                  <span>{cat.label}</span>
                  <span>
                    {inr(cat.amount)} · {Math.round(cat.share * 100)}%
                  </span>
                </div>
                <div className="bar">
                  <i style={{ width: `${Math.max(cat.share * 100, 2)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel section">
          <h2>Top items</h2>
          <p className="sub">Highest allocated spend in {report.year}</p>
          <ul className="top-list">
            {report.topItems.map((item) => (
              <li key={item.name}>
                <div>
                  <div className="name">{item.name}</div>
                  <div className="meta">
                    qty {item.qty} · {item.category.replace('_', ' ')}
                  </div>
                </div>
                <div className="amt">{inr(item.amount)}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {report.paymentMix.length > 0 && (
        <section className="panel section">
          <h2>Payment mix</h2>
          <p className="sub">How you paid across delivered orders</p>
          <ul className="category-list">
            {report.paymentMix.map((p) => (
              <li key={p.method}>
                <div className="row-head">
                  <span>
                    {p.method} · {p.orders} orders
                  </span>
                  <span>{inr(p.amount)}</span>
                </div>
                <div className="bar">
                  <i
                    style={{
                      width: `${Math.max((p.amount / report.totalSpend) * 100, 2)}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="footer-note">
        Category amounts are estimated from line items. Order totals (fees, tips,
        discounts) still drive the headline spend number. Your JSON never leaves
        this browser unless you upload it somewhere yourself.
      </p>
    </div>
  )
}

export default function App() {
  const [report, setReport] = useState<SpendReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const inputRef = useRef<HTMLInputElement>(null)

  async function copyExportScript(path = '/blinkit-export-excel.js') {
    try {
      const res = await fetch(path)
      if (!res.ok) throw new Error('Could not load export script')
      const text = await res.text()
      await navigator.clipboard.writeText(text)
      setCopyState('copied')
      window.setTimeout(() => setCopyState('idle'), 2500)
    } catch {
      setCopyState('failed')
      window.setTimeout(() => setCopyState('idle'), 3000)
    }
  }

  function loadOrders(raw: unknown, isSample: boolean) {
    try {
      const orders = isSample
        ? SAMPLE_ORDERS
        : parseOrdersFile(raw)
      const next = buildReport(orders, { year: YEAR, isSample })
      if (!isSample && next.orderCount === 0 && next.cancelledCount === 0) {
        throw new Error(
          `No ${YEAR} orders found in this file. Check the export covers ${YEAR}.`,
        )
      }
      setReport(next)
      setError(null)
    } catch (err) {
      setReport(null)
      setError(err instanceof Error ? err.message : 'Could not read that file.')
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return
    try {
      const text = await file.text()
      loadOrders(JSON.parse(text), false)
    } catch {
      setError('That file is not valid JSON. Use blinkit-orders.PERSONAL.json.')
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    void onFile(event.dataTransfer.files?.[0])
  }

  return (
    <div className="app-shell">
      {!report ? (
        <>
          <header className="hero">
            <div className="hero-bg" aria-hidden />
            <div className="hero-content rise">
              <h1 className="brand">
                Blinkit
                <span>Spend</span>
              </h1>
              <p className="hero-copy">
                See your real {YEAR} total order value and where it went —
                dairy, snacks, staples, and the rest. No official API. Your data
                stays on your device.
              </p>
              <div className="cta-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => inputRef.current?.click()}
                >
                  Upload order export
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => loadOrders(SAMPLE_ORDERS, true)}
                >
                  Preview with sample data
                </button>
              </div>
            </div>
          </header>

          <section className="panel how rise rise-delay-1">
            <h2>Export from your Blinkit tab</h2>
            <p>
              I can&apos;t control your desktop browser. Updated exporter v0.2 adds
              an on-page yellow panel and a <strong>Fast totals</strong> mode (no
              per-order detail calls — more reliable for yearly spend).
            </p>
            <ol className="steps">
              <li>
                Open{' '}
                <a href="https://blinkit.com/account/orders" target="_blank" rel="noreferrer">
                  blinkit.com/account/orders
                </a>{' '}
                and confirm you can see past orders.
              </li>
              <li>
                <code>F12</code> → <strong>Console</strong>. If Chrome blocks paste,
                type <code>allow pasting</code> and press Enter first.
              </li>
              <li>
                Click <strong>Copy export script</strong> below, paste into the
                console, Enter. A yellow panel appears — click{' '}
                <strong>Fast totals</strong>.
              </li>
              <li>
                Upload the downloaded <code>blinkit-orders.PERSONAL.json</code>{' '}
                here.
              </li>
            </ol>
            <div className="cta-row" style={{ marginTop: '0.25rem' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void copyExportScript('/blinkit-export-excel.js')}
              >
                {copyState === 'copied'
                  ? 'Copied — paste in Blinkit console'
                  : copyState === 'failed'
                    ? 'Copy failed — download instead'
                    : 'Copy Excel export script'}
              </button>
              <a className="btn btn-soft" href="/blinkit-export-excel.js" download>
                Download Excel script
              </a>
            </div>
            <div className="note">
              <strong>If it still fails:</strong> tell me the exact red error from
              the console (or what the yellow panel says after Diagnose). Common
              fixes: wrong tab (must be blinkit.com), not fully logged in, or
              paste blocked until you type <code>allow pasting</code>.
            </div>
          </section>

          <div
            className={`upload-zone rise rise-delay-2${dragging ? ' active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <h3>Drop your export here</h3>
            <p>Accepts blinkit-orders.PERSONAL.json from the exporter</p>
            <button
              type="button"
              className="btn btn-ink"
              onClick={() => inputRef.current?.click()}
            >
              Choose file
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            {error ? <p className="error">{error}</p> : null}
          </div>
        </>
      ) : (
        <ReportView report={report} onReset={() => setReport(null)} />
      )}
    </div>
  )
}
