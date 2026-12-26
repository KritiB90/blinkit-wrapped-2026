import { categorizeItem, categoryLabel } from './categories'
import type {
  AnalyzedOrder,
  CategoryBucket,
  CategoryId,
  MonthBucket,
  RawBlinkitOrder,
  SpendReport,
  TopItem,
} from '../types'

const CANCELLED = new Set(['CANCELLED', 'CANCELED', 'FAILED', 'REJECTED'])
const DELIVERED = new Set(['DELIVERED', 'ARRIVED', 'COMPLETED'])

function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7)
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString('en-IN', {
    month: 'short',
    year: 'numeric',
  })
}

function allocateItemAmounts(
  items: RawBlinkitOrder['items'],
  orderTotal: number,
): { name: string; qty: number; price: number | null; allocated: number; category: CategoryId }[] {
  const withPrice = items.map((item) => ({
    ...item,
    qty: item.qty || 1,
    category: categorizeItem(item.name),
  }))

  const pricedSum = withPrice.reduce(
    (sum, item) => sum + (item.price != null && item.price > 0 ? item.price : 0),
    0,
  )

  if (withPrice.length === 0) {
    return [
      {
        name: 'Order total (no line items in export)',
        qty: 1,
        price: orderTotal,
        allocated: orderTotal,
        category: 'other' as CategoryId,
      },
    ]
  }

  if (pricedSum > 0) {
    const scale = orderTotal > 0 ? orderTotal / pricedSum : 1
    // Prefer real line prices; scale only if they don't sum to the bill (fees/discounts).
    const useScale = Math.abs(pricedSum - orderTotal) > 1
    return withPrice.map((item) => {
      const base = item.price != null && item.price > 0 ? item.price : 0
      return {
        ...item,
        allocated: useScale ? Number((base * scale).toFixed(2)) : base,
      }
    })
  }

  const qtySum = withPrice.reduce((sum, item) => sum + item.qty, 0) || 1
  return withPrice.map((item) => ({
    ...item,
    allocated: Number(((orderTotal * item.qty) / qtySum).toFixed(2)),
  }))
}

export function parseOrdersFile(raw: unknown): RawBlinkitOrder[] {
  if (!Array.isArray(raw)) {
    throw new Error('Expected a JSON array of Blinkit orders (blinkit-orders.PERSONAL.json).')
  }

  return raw.map((row, index) => {
    if (!row || typeof row !== 'object') {
      throw new Error(`Order at index ${index} is not an object.`)
    }
    const o = row as Record<string, unknown>
    const itemsRaw = Array.isArray(o.items) ? o.items : []
    return {
      id: o.id == null ? `unknown-${index}` : String(o.id),
      cart_id: o.cart_id == null ? null : String(o.cart_id),
      date: o.date == null ? null : String(o.date),
      total: typeof o.total === 'number' ? o.total : o.total == null ? null : Number(o.total),
      currency: typeof o.currency === 'string' ? o.currency : 'INR',
      status: o.status == null ? null : String(o.status),
      payment: o.payment == null ? null : String(o.payment),
      items: itemsRaw.map((item) => {
        const i = (item ?? {}) as Record<string, unknown>
        return {
          name: String(i.name ?? 'Unknown item'),
          qty: typeof i.qty === 'number' && i.qty > 0 ? i.qty : 1,
          price: typeof i.price === 'number' ? i.price : null,
        }
      }),
    }
  })
}

export function buildReport(
  rawOrders: RawBlinkitOrder[],
  options: { year?: number; isSample?: boolean } = {},
): SpendReport {
  const year = options.year ?? new Date().getFullYear()
  const analyzed: AnalyzedOrder[] = []
  let cancelledCount = 0

  for (const order of rawOrders) {
    if (!order.date) continue
    const orderYear = Number(order.date.slice(0, 4))
    if (orderYear !== year) continue

    const status = (order.status ?? '').toUpperCase()
    const total = Number(order.total ?? 0)
    const cancelled = CANCELLED.has(status) || total <= 0
    if (cancelled) cancelledCount += 1

    const items = allocateItemAmounts(order.items, Math.max(total, 0))
    analyzed.push({
      id: order.id ?? 'unknown',
      date: order.date,
      total,
      status,
      payment: order.payment ?? null,
      items,
      included: !cancelled && DELIVERED.has(status),
    })
  }

  const included = analyzed.filter((o) => o.included)
  const totalSpend = included.reduce((sum, o) => sum + o.total, 0)

  const categoryMap = new Map<CategoryId, { amount: number; itemCount: number }>()
  const itemMap = new Map<string, TopItem>()
  const monthMap = new Map<string, MonthBucket>()
  const payMap = new Map<string, { amount: number; orders: number }>()

  for (const order of included) {
    const mk = monthKey(order.date)
    const month = monthMap.get(mk) ?? {
      key: mk,
      label: monthLabel(mk),
      amount: 0,
      orders: 0,
    }
    month.amount += order.total
    month.orders += 1
    monthMap.set(mk, month)

    const method = (order.payment ?? 'Unknown').trim() || 'Unknown'
    const pay = payMap.get(method) ?? { amount: 0, orders: 0 }
    pay.amount += order.total
    pay.orders += 1
    payMap.set(method, pay)

    for (const item of order.items) {
      const cat = categoryMap.get(item.category) ?? { amount: 0, itemCount: 0 }
      cat.amount += item.allocated
      cat.itemCount += item.qty
      categoryMap.set(item.category, cat)

      const key = item.name.trim().toLowerCase()
      const top = itemMap.get(key) ?? {
        name: item.name.trim(),
        amount: 0,
        qty: 0,
        category: item.category,
      }
      top.amount += item.allocated
      top.qty += item.qty
      itemMap.set(key, top)
    }
  }

  const categories: CategoryBucket[] = [...categoryMap.entries()]
    .map(([id, v]) => ({
      id,
      label: categoryLabel(id),
      amount: Number(v.amount.toFixed(2)),
      itemCount: v.itemCount,
      share: totalSpend > 0 ? v.amount / totalSpend : 0,
    }))
    .sort((a, b) => b.amount - a.amount)

  const months = [...monthMap.values()].sort((a, b) => a.key.localeCompare(b.key))
  const topItems = [...itemMap.values()].sort((a, b) => b.amount - a.amount).slice(0, 12)
  const paymentMix = [...payMap.entries()]
    .map(([method, v]) => ({ method, amount: v.amount, orders: v.orders }))
    .sort((a, b) => b.amount - a.amount)

  return {
    year,
    totalSpend: Number(totalSpend.toFixed(2)),
    orderCount: included.length,
    cancelledCount,
    avgOrderValue: included.length
      ? Number((totalSpend / included.length).toFixed(2))
      : 0,
    categories,
    months,
    topItems,
    paymentMix,
    orders: analyzed.sort((a, b) => b.date.localeCompare(a.date)),
    isSample: Boolean(options.isSample),
  }
}

export function inr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function inrExact(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount)
}
