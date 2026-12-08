import type { AdSpend, DeliveryService, Expense, MarketingMode, Order, OrderItem, Payout, Shares } from './types'

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

type TotalsInput = Pick<Order, 'unit_price' | 'qty' | 'discount_type' | 'discount_value' | 'delivery_charge' | 'delivery_service' | 'custom_delivery_fee' | 'advance_paid'> & { items?: OrderItem[] }

export interface DeliveryBreakdown {
  service: Exclude<DeliveryService, ''>
  weightKg: number
  base: number
  fuel: number
  gst: number
  insurance: number
  cashHandling: number
  total: number
}

export function computeDelivery(o: TotalsInput, discountedSubtotal: number): DeliveryBreakdown | null {
  const service = o.delivery_service
  if (!service) return null

  const weightKg = o.items?.reduce((sum, item) => sum + (item.unit_weight_kg || 0) * (item.qty || 0), 0) || 0
  let base = 0
  if (service === 'Custom') {
    base = Math.max(0, o.custom_delivery_fee || 0)
  } else if (weightKg > 0 && service === 'Overnight') {
    base = weightKg <= 2 ? 200 : weightKg <= 3 ? 220 : weightKg <= 4 ? 240 : 240 + Math.ceil(weightKg - 4) * 140
  } else if (weightKg > 0 && service === 'Logistics') {
    base = weightKg <= 5 ? 500 : weightKg <= 10 ? 800 : 800 + Math.ceil(weightKg - 10) * 80
  }

  const fuel = r2(base * 0.58)
  const gst = r2((base + fuel) * 0.16)
  const codBeforeExtras = Math.max(0, discountedSubtotal + base + fuel + gst - (o.advance_paid || 0))
  const handlingForCod = (cod: number) => cod > 20000 ? 150 : cod >= 10000 ? 100 : cod >= 5000 ? 50 : 0
  let cashHandling = handlingForCod(codBeforeExtras)
  let insurance = 0
  for (let i = 0; i < 3; i++) {
    insurance = r2((codBeforeExtras + cashHandling) * 0.02)
    const updatedHandling = handlingForCod(codBeforeExtras + cashHandling + insurance)
    if (updatedHandling === cashHandling) break
    cashHandling = updatedHandling
  }
  return { service, weightKg: r2(weightKg), base: r2(base), fuel, gst, insurance, cashHandling, total: r2(base + fuel + gst + insurance + cashHandling) }
}

export function computeTotals(o: TotalsInput) {
  const subtotal = o.items?.length
    ? o.items.reduce((sum, item) => sum + (item.unit_price || 0) * (item.qty || 0), 0)
    : (o.unit_price || 0) * (o.qty || 0)
  const rawDiscount = o.discount_type === 'percent' ? (subtotal * (o.discount_value || 0)) / 100 : o.discount_value || 0
  const discount = Math.min(Math.max(rawDiscount, 0), subtotal)
  const delivery = computeDelivery(o, subtotal - discount)
  const deliveryCharge = delivery?.total ?? (o.delivery_charge || 0)
  const total = Math.max(0, subtotal - discount + deliveryCharge)
  const cod = Math.max(0, total - (o.advance_paid || 0))
  return { subtotal: r2(subtotal), discount: r2(discount), deliveryCharge: r2(deliveryCharge), delivery, total: r2(total), cod: r2(cod) }
}

/** Orders whose money has been settled (or that came back) – only these feed the distributable pool. */
export const isSettled = (o: Order) => !!o.payment_done || o.lifecycle === 'Returned'

/** Cash that has actually reached us for this order. */
export function amountReceived(o: Order): number {
  if (o.lifecycle === 'Returned') return r2(o.advance_paid || 0) // advance kept, COD never collected
  if (!o.payment_done) return r2(o.advance_paid || 0)
  if (o.courier_remitted) return r2((o.advance_paid || 0) + (o.remittance_amount || 0) + (o.fee_deducted ? o.shipping_cost || 0 : 0))
  return r2(o.total_payable) // paid directly / prepaid
}

/** Product cost + shipping + bag. A returned parcel goes back to stock so its product cost is not lost. */
export function orderCosts(o: Order): number {
  const product = o.lifecycle === 'Returned' ? 0 : o.items?.length
    ? o.items.reduce((sum, item) => sum + (item.unit_cost || 0) * (item.qty || 0), 0)
    : (o.unit_cost || 0) * (o.qty || 0)
  const bags = o.items?.length
    ? o.items.reduce((sum, item) => sum + (item.bag_cost || 0), 0)
    : o.bag_cost || 0
  return r2(product + (o.shipping_cost || 0) + bags)
}

/** Allocate Meta ad spend across non-returned orders. */
export function allocateMarketing(orders: Order[], ads: AdSpend[], mode: MarketingMode): Map<number, number> {
  const out = new Map<number, number>()
  const active = orders.filter((o) => o.lifecycle !== 'Returned')
  orders.forEach((o) => out.set(o.id, 0))
  if (!active.length) return out
  const total = ads.reduce((s, a) => s + (a.amount || 0), 0)
  if (mode === 'pool') {
    active.forEach((o) => out.set(o.id, total / active.length))
    return out
  }
  // daily: each day's spend is split over that day's orders; days with no orders spill into the shared pool
  const byDay = new Map<string, number>()
  ads.forEach((a) => byDay.set(a.date, (byDay.get(a.date) || 0) + a.amount))
  const ordersByDay = new Map<string, Order[]>()
  active.forEach((o) => ordersByDay.set(o.order_date, [...(ordersByDay.get(o.order_date) || []), o]))
  let leftover = 0
  byDay.forEach((amt, day) => {
    const list = ordersByDay.get(day)
    if (!list?.length) leftover += amt
    else list.forEach((o) => out.set(o.id, (out.get(o.id) || 0) + amt / list.length))
  })
  if (leftover > 0) active.forEach((o) => out.set(o.id, (out.get(o.id) || 0) + leftover / active.length))
  return out
}

export interface OrderRow { order: Order; received: number; costs: number; marketing: number; profit: number; settled: boolean }
export interface ShareRow { name: string; pct: number; earned: number; paid: number; balance: number }
export interface Summary {
  rows: OrderRow[]
  settledProfit: number
  expensesTotal: number
  adTotal: number
  pool: number
  payoutsTotal: number
  companyBalance: number
  shareholders: ShareRow[]
}

export function summarize(orders: Order[], ads: AdSpend[], expenses: Expense[], payouts: Payout[], shares: Shares, mode: MarketingMode): Summary {
  const mkt = allocateMarketing(orders, ads, mode)
  const rows: OrderRow[] = orders.map((o) => {
    const received = amountReceived(o)
    const costs = orderCosts(o)
    const marketing = r2(mkt.get(o.id) || 0)
    return { order: o, received, costs, marketing, profit: r2(received - (costs + marketing)), settled: isSettled(o) }
  })
  const settledProfit = r2(rows.filter((x) => x.settled).reduce((s, x) => s + x.profit, 0))
  const expensesTotal = r2(expenses.reduce((s, e) => s + (e.amount || 0), 0))
  const adTotal = r2(ads.reduce((s, a) => s + (a.amount || 0), 0))
  const pool = r2(settledProfit - expensesTotal)
  const payoutsTotal = r2(payouts.reduce((s, p) => s + (p.amount || 0), 0))
  const shareholders: ShareRow[] = Object.entries(shares).map(([name, pct]) => {
    const earned = r2((pool * pct) / 100)
    const paid = r2(payouts.filter((p) => p.shareholder === name).reduce((s, p) => s + p.amount, 0))
    return { name, pct, earned, paid, balance: r2(earned - paid) }
  })
  const spendableAmounts = shareholders.map((shareholder) =>
    shareholder.pct > 0 ? (shareholder.balance * 100) / shareholder.pct : shareholder.paid > 0 ? 0 : Infinity
  )
  const companyBalance = r2(Math.max(0, spendableAmounts.length ? Math.min(...spendableAmounts) : pool))
  return { rows, settledProfit, expensesTotal, adTotal, pool, payoutsTotal, companyBalance, shareholders }
}
