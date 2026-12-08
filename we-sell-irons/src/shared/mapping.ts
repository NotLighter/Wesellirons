import type { Expense, Order, Payout } from './types'
import { LIFECYCLES } from './types'
import { computeTotals } from './calc'

/** Column order used for the Excel "Orders" sheet and for local xlsx/csv export + import. */
export const ORDER_HEADERS = [
  'Order ID', 'Date', 'Customer', 'Phone', 'City', 'Address', 'Courier', 'Product', 'Qty', 'Unit Price',
  'Discount', 'Delivery Charge', 'Total Payable', 'Advance Paid', 'COD Pending', 'Status', 'Payment Done',
  'Payment Date', 'Courier Remitted', 'Remittance Amount', 'Shipping Cost', 'Product Cost', 'Bag Cost',
  'Marketing Alloc', 'Net Profit', 'Notes', 'Advance Payment Method'
]
export const EXPENSE_HEADERS = ['ID', 'Date', 'Amount', 'Reason', 'Paid By']
export const PAYOUT_HEADERS = ['ID', 'Date', 'Payout for', 'Amount', 'Note']

export function orderToRow(o: Order, marketing: number, profit: number): (string | number)[] {
  const t = computeTotals(o)
  return [
    o.id, o.order_date, o.customer_name, o.phone ? `'${o.phone}` : '', o.city, o.address, o.courier,
    o.items?.length ? o.items.map((item) => `${item.product_name} × ${item.qty}`).join(', ') : o.product_name,
    o.qty, o.unit_price, t.discount, o.delivery_charge, o.total_payable, o.advance_paid, t.cod, o.lifecycle,
    o.payment_done ? 'Yes' : 'No', o.payment_date || '', o.courier_remitted ? 'Yes' : 'No', o.remittance_amount,
    o.shipping_cost, o.unit_cost * o.qty, o.bag_cost, Math.round(marketing * 100) / 100, profit, o.notes, o.payment_method || ''
  ]
}
export const expenseToRow = (e: Expense): (string | number)[] => [e.id!, e.date, e.amount, e.reason, e.paid_by]
export const payoutToRow = (p: Payout): (string | number)[] => [p.id!, p.date, p.shareholder, p.amount, p.note]

const yes = (v: unknown) => /^(yes|true|1|y|done)$/i.test(String(v ?? '').trim())
const num = (v: unknown) => {
  const n = parseFloat(String(v ?? '').replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}
/** Excel hands back date cells as serial numbers; convert to YYYY-MM-DD. */
function dateStr(v: unknown): string {
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10)
  const s = String(v ?? '').trim()
  if (/^\d{5}$/.test(s)) return dateStr(Number(s))
  const d = new Date(s)
  return s && !isNaN(d.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s
}

const get = (rec: Record<string, any>, name: string) => {
  const k = Object.keys(rec).find((x) => x.trim().toLowerCase() === name.toLowerCase())
  return k === undefined ? undefined : rec[k]
}

/** Convert a header→value record (sheet row or imported file row) into an order patch. */
export function recordToOrderPatch(rec: Record<string, any>): Partial<Order> & { id?: number } {
  const p: Partial<Order> & { id?: number } = {}
  const id = num(get(rec, 'Order ID'))
  if (id) p.id = id
  const set = <K extends keyof Order>(k: K, v: Order[K] | undefined) => { if (v !== undefined) p[k] = v }
  const s = (n: string) => { const v = get(rec, n); return v === undefined ? undefined : String(v).replace(/^'/, '') }
  const n = (n: string) => { const v = get(rec, n); return v === undefined || v === '' ? undefined : num(v) }
  set('order_date', get(rec, 'Date') === undefined ? undefined : dateStr(get(rec, 'Date')))
  set('customer_name', s('Customer')); set('phone', s('Phone')); set('city', s('City')); set('address', s('Address'))
  set('courier', s('Courier')); set('product_name', s('Product')); set('qty', n('Qty')); set('unit_price', n('Unit Price'))
  set('delivery_charge', n('Delivery Charge')); set('total_payable', n('Total Payable')); set('advance_paid', n('Advance Paid'))
  set('payment_method', s('Advance Payment Method'))
  const st = s('Status')
  if (st) { const l = LIFECYCLES.find((x) => x.toLowerCase() === st.trim().toLowerCase() || (x === 'Returned' && /rto|return/i.test(st))); if (l) p.lifecycle = l }
  if (get(rec, 'Payment Done') !== undefined) p.payment_done = yes(get(rec, 'Payment Done')) ? 1 : 0
  if (get(rec, 'Payment Date') !== undefined) p.payment_date = dateStr(get(rec, 'Payment Date')) || null
  if (get(rec, 'Courier Remitted') !== undefined) p.courier_remitted = yes(get(rec, 'Courier Remitted')) ? 1 : 0
  set('remittance_amount', n('Remittance Amount')); set('shipping_cost', n('Shipping Cost')); set('bag_cost', n('Bag Cost'))
  const pc = n('Product Cost'); if (pc !== undefined && p.qty) p.unit_cost = pc / p.qty
  set('notes', s('Notes'))
  const disc = n('Discount'); if (disc !== undefined) { p.discount_type = 'amount'; p.discount_value = disc }
  return p
}

/** The fields Excel is allowed to change on an existing order when we pull. */
export const PULL_FIELDS: (keyof Order)[] = ['lifecycle', 'payment_done', 'payment_date', 'courier_remitted', 'remittance_amount', 'advance_paid', 'payment_method', 'notes']
export function pullSubset(p: Partial<Order>): Partial<Order> {
  const out: Partial<Order> = {}
  for (const k of PULL_FIELDS) if (p[k] !== undefined) (out as any)[k] = p[k]
  return out
}
export function pullHash(p: Partial<Order>): string {
  const s = pullSubset(p)
  return JSON.stringify(PULL_FIELDS.map((k) => (s as any)[k] ?? null))
}
