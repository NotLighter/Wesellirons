import { useMemo, useState } from 'react'
import { computeTotals } from '@shared/calc'
import { LIFECYCLES, type Lifecycle, type Order } from '@shared/types'
import { DocMenu } from '../components/DocMenu'
import { useMutate, useSummary } from '../lib/data'
import { pkr, toNum } from '../lib/format'

export default function Orders({ onEdit }: { onEdit: (o: Order) => void }) {
  const { summary } = useSummary()
  const mutate = useMutate()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [pay, setPay] = useState('')

  const rows = useMemo(() => summary.rows.filter(({ order: o }) => {
    if (status && o.lifecycle !== status) return false
    if (pay === 'pending' && o.payment_done) return false
    if (pay === 'done' && !o.payment_done) return false
    if (pay === 'unremitted' && (o.courier_remitted || o.lifecycle === 'Returned')) return false
    const s = q.toLowerCase()
    return !s || [o.id, o.customer_name, o.phone, o.city, o.product_name, o.courier].join(' ').toLowerCase().includes(s)
  }), [summary, q, status, pay])

  const patch = (id: number, p: Partial<Order>) => mutate('orders:patch', id, p)
  const setPaymentDone = (o: Order, done: boolean) => patch(o.id, { payment_done: done ? 1 : 0 })
  const setRemitted = (o: Order, on: boolean) => {
    const cod = computeTotals(o).cod
    patch(o.id, { courier_remitted: on ? 1 : 0, remittance_amount: on ? o.remittance_amount || Math.max(0, cod - (o.fee_deducted ? o.shipping_cost : 0)) : 0 })
  }
  const cnt = (s: Lifecycle) => summary.rows.filter((r) => r.order.lifecycle === s).length

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold">Orders</h1>
          <p className="text-sm text-slate-500">{LIFECYCLES.map((s) => `${cnt(s)} ${s}`).join(' · ')}</p>
        </div>
        <div className="flex gap-2">
          <input className="inp w-64" placeholder="Search name, phone, city, ID…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="inp w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>{LIFECYCLES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="inp w-44" value={pay} onChange={(e) => setPay(e.target.value)}>
            <option value="">All payments</option><option value="pending">Payment pending</option><option value="done">Payment done</option><option value="unremitted">Awaiting courier remittance</option>
          </select>
        </div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>{['#', 'Date', 'Customer', 'City', 'Product', 'Total', 'Advance', 'COD', 'Status', 'Pay Pending', 'Pay Done', 'Courier Remitted', 'Net Profit', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(({ order: o, profit, settled }) => (
              <tr key={o.id} className={o.lifecycle === 'Returned' ? 'bg-red-50/50' : ''}>
                <td className="td font-semibold">{o.id}</td>
                <td className="td text-slate-500">{o.order_date}</td>
                <td className="td"><div className="font-medium">{o.customer_name}</div><div className="text-xs text-slate-500">{o.phone}</div></td>
                <td className="td">{o.city}</td>
                <td className="td">{o.items?.length
                  ? o.items.map((item) => <div key={`${item.product_id}-${item.product_name}`}>{item.product_name} × {item.qty}</div>)
                  : `${o.product_name} × ${o.qty}`}</td>
                <td className="td">{pkr(o.total_payable)}</td>
                <td className="td">{pkr(o.advance_paid)}</td>
                <td className="td font-medium">{pkr(computeTotals(o).cod)}</td>
                <td className="td">
                  <select className="inp py-1 w-36" value={o.lifecycle} onChange={(e) => patch(o.id, { lifecycle: e.target.value as Lifecycle })}>
                    {LIFECYCLES.map((s) => <option key={s} value={s}>{s === 'Returned' ? 'Returned / RTO' : s}</option>)}
                  </select>
                </td>
                <td className="td text-center"><input type="checkbox" className="h-4 w-4 accent-slate-900" checked={!o.payment_done} onChange={(e) => setPaymentDone(o, !e.target.checked)} /></td>
                <td className="td text-center">
                  <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={!!o.payment_done} onChange={(e) => setPaymentDone(o, e.target.checked)} />
                  {o.payment_date && <div className="text-[10px] text-slate-400">{o.payment_date}</div>}
                </td>
                <td className="td">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={!!o.courier_remitted} onChange={(e) => setRemitted(o, e.target.checked)} />
                    {!!o.courier_remitted && (
                      <input className="inp py-0.5 w-24 text-xs" type="number" defaultValue={o.remittance_amount} title="Cash the courier actually transferred"
                        onBlur={(e) => toNum(e.target.value) !== o.remittance_amount && patch(o.id, { remittance_amount: toNum(e.target.value) })} />
                    )}
                  </div>
                </td>
                <td className={`td font-medium ${profit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{pkr(profit)}{!settled && <span className="text-[10px] text-slate-400 block font-normal">unsettled</span>}</td>
                <td className="td text-right space-x-1">
                  <DocMenu order={o} label="Receipt" />
                  <button className="btn btn-sm" onClick={() => onEdit(o)}>Edit</button>
                  <button className="btn btn-sm btn-danger" onClick={() => confirm(`Delete order #${o.id}?`) && mutate('orders:delete', o.id)}>✕</button>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td className="td text-slate-400 py-8 text-center" colSpan={14}>No orders yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Use Receipt on any order to print or download its receipt PDF/PNG at any time. “Pay Pending” and “Pay Done” are reciprocal — ticking one clears the other and stamps/clears the settlement date. Only settled (paid or returned) orders feed the distributable profit pool.</p>
    </div>
  )
}
