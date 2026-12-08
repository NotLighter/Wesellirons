import { useState } from 'react'
import { COST_PAYOUT_CATEGORIES, type CostPayoutCategory } from '@shared/types'
import { useMutate, useQuery, useSummary } from '../lib/data'
import { errMsg, pkr, toNum, today } from '../lib/format'

export default function Profit() {
  const { summary, payouts, ads, shares } = useSummary()
  const mutate = useMutate()
  const [draft, setDraft] = useState<Record<string, number> | null>(null)
  const [pay, setPay] = useState<{ name: string; amount: number; note: string } | null>(null)
  const [payError, setPayError] = useState('')
  const [costPay, setCostPay] = useState<{ category: CostPayoutCategory; amount: number; note: string }>({ category: 'Product cost', amount: 0, note: '' })
  const [costPayError, setCostPayError] = useState('')
  const adBudgetValue = useQuery<number>('settings:get', 0, 'ad_budget')
  const adBudget = Math.max(0, Number(adBudgetValue) || 0)
  const edit = draft ?? shares
  const total = Object.values(edit).reduce((s, v) => s + v, 0)
  const payoutHistory = [
    ...payouts.map((p) => ({ id: `payout-${p.id}`, sourceId: p.id!, source: 'payout' as const, date: p.date, category: p.shareholder, amount: p.amount, note: p.note })),
    ...ads.map((a) => ({ id: `ad-${a.id}`, sourceId: a.id!, source: 'ad' as const, date: a.date, category: 'Ad cost', amount: a.amount, note: a.note }))
  ].sort((a, b) => b.date.localeCompare(a.date) || b.sourceId - a.sourceId)

  const record = async () => {
    if (!pay || pay.amount <= 0) return
    setPayError('')
    const balance = summary.shareholders.find((shareholder) => shareholder.name === pay.name)?.balance || 0
    if (pay.amount > balance) { setPayError(`Payout cannot exceed the remaining balance of ${pkr(balance)}.`); return }
    try {
      await mutate('payouts:save', { date: today(), shareholder: pay.name, amount: pay.amount, note: pay.note })
      setPay(null)
    } catch (e) { setPayError(errMsg(e)) }
  }

  const recordCostPayout = async () => {
    if (costPay.amount <= 0) return
    setCostPayError('')
    if (costPay.category === 'Ad cost' && costPay.amount > adBudget) {
      setCostPayError(`Ad payout cannot exceed the available budget of ${pkr(adBudget)}.`)
      return
    }
    try {
      if (costPay.category === 'Ad cost') {
        await mutate('ads:save', { date: today(), amount: costPay.amount, note: costPay.note })
      } else {
        await mutate('payouts:save', { date: today(), shareholder: costPay.category, amount: costPay.amount, note: costPay.note })
      }
      setCostPay({ ...costPay, amount: 0, note: '' })
    } catch (e) { setCostPayError(errMsg(e)) }
  }

  const deleteHistory = async (row: typeof payoutHistory[number]) => {
    if (!confirm('Delete this payout record?')) return
    setCostPayError('')
    try {
      await mutate(row.source === 'ad' ? 'ads:delete' : 'payouts:delete', row.sourceId)
    } catch (e) { setCostPayError(errMsg(e)) }
  }

  return (
    <div className="p-6 space-y-6 max-w-6xl">
      <h1 className="text-xl font-semibold">Profit & Shareholder Payouts</h1>
      <div className="grid grid-cols-5 gap-4">
        <Stat label="Settled order profit" value={pkr(summary.settledProfit)} />
        <Stat label="− Company expenses" value={pkr(summary.expensesTotal)} />
        <Stat label="Distributable pool" value={pkr(summary.pool)} dark />
        <Stat label="Ad spend (allocated)" value={pkr(summary.adTotal)} />
        <Stat label="Available company balance" value={pkr(summary.companyBalance)} />
      </div>

      <div className="card overflow-hidden">
        <table className="w-full">
          <thead className="bg-slate-50"><tr>{['Shareholder', 'Share', 'Total earned', 'Total paid out', 'Remaining owed', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {summary.shareholders.map((s) => (
              <tr key={s.name}>
                <td className="td font-medium">{s.name}</td><td className="td">{s.pct}%</td>
                <td className="td">{pkr(s.earned)}</td><td className="td">{pkr(s.paid)}</td>
                <td className={`td font-semibold ${s.balance > 0 ? 'text-slate-900' : 'text-slate-400'}`}>{pkr(s.balance)}</td>
                <td className="td text-right"><button className="btn btn-sm btn-dark" disabled={s.balance <= 0} onClick={() => { setPayError(''); setPay({ name: s.name, amount: s.balance, note: '' }) }}>Record payout / Settle</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pay && (
        <div className="card p-4 max-w-xl space-y-3 border-slate-900">
          <h2 className="font-semibold">Record payout to {pay.name}</h2>
          {payError && <div className="text-sm text-red-600">{payError}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div><label className="lbl">Amount (max {pkr(summary.shareholders.find((s) => s.name === pay.name)?.balance || 0)})</label><input className="inp" type="number" min={0} max={summary.shareholders.find((s) => s.name === pay.name)?.balance || 0} value={pay.amount || ''} onChange={(e) => setPay({ ...pay, amount: toNum(e.target.value) })} /></div>
            <div className="col-span-2"><label className="lbl">Note (e.g. Raast ref)</label><input className="inp" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></div>
          </div>
          <div className="flex gap-2"><button className="btn btn-dark" disabled={pay.amount <= 0 || pay.amount > (summary.shareholders.find((s) => s.name === pay.name)?.balance || 0)} onClick={record}>Confirm payout</button><button className="btn" onClick={() => { setPay(null); setPayError('') }}>Cancel</button></div>
        </div>
      )}

      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Record product, packaging, delivery, or ad payout</h2>
        <p className="text-xs text-slate-500">Product, packaging, and customer delivery-fee payouts are recorded for history only; order revenue and costs are already reflected in profit. Ad payouts reduce the available ad budget and count toward marketing cost.</p>
        {costPayError && <div className="text-sm text-red-600">{costPayError}</div>}
        <div className="grid grid-cols-4 gap-3 items-end">
          <div><label className="lbl">Payout for</label><select className="inp" value={costPay.category} onChange={(e) => setCostPay({ ...costPay, category: e.target.value as CostPayoutCategory })}>{COST_PAYOUT_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select></div>
          <div><label className="lbl">Amount{costPay.category === 'Ad cost' ? ` (budget ${pkr(adBudget)})` : ''}</label><input className="inp" type="number" min={0} step="0.01" value={costPay.amount || ''} onChange={(e) => setCostPay({ ...costPay, amount: toNum(e.target.value) })} /></div>
          <div><label className="lbl">Note</label><input className="inp" value={costPay.note} onChange={(e) => setCostPay({ ...costPay, note: e.target.value })} /></div>
          <button className="btn btn-dark" disabled={costPay.amount <= 0 || (costPay.category === 'Ad cost' && costPay.amount > adBudget)} onClick={recordCostPayout}>Record payout</button>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-6">
        <section className="card p-4 space-y-3">
          <h2 className="font-semibold">Share configuration</h2>
          {Object.entries(edit).map(([n, v]) => (
            <div key={n} className="flex items-center gap-2">
              <span className="flex-1 text-sm">{n}</span>
              <input className="inp w-24" type="number" value={v} onChange={(e) => setDraft({ ...edit, [n]: toNum(e.target.value) })} /><span>%</span>
            </div>
          ))}
          <div className={`text-sm ${Math.abs(total - 100) > 0.001 ? 'text-red-600' : 'text-slate-500'}`}>Total: {total}% {Math.abs(total - 100) > 0.001 && '(must equal 100)'}</div>
          <button className="btn btn-dark" disabled={!draft || Math.abs(total - 100) > 0.001} onClick={async () => { await mutate('settings:set', 'shares', draft); setDraft(null) }}>Save shares</button>
        </section>
        <section className="card p-4">
          <h2 className="font-semibold mb-2">Payout history</h2>
          <table className="w-full text-sm">
            <thead className="bg-slate-50"><tr>{['Date', 'Payout for', 'Amount', 'Note', ''].map((h) => <th key={h} className="th px-1">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {payoutHistory.map((row) => (
                <tr key={row.id}><td className="py-1.5">{row.date}</td><td>{row.category}</td><td>{pkr(row.amount)}</td><td className="text-slate-500">{row.note}</td>
                  <td className="text-right"><button className="btn btn-sm btn-danger" onClick={() => void deleteHistory(row)}>✕</button></td></tr>
              ))}
              {!payoutHistory.length && <tr><td className="py-4 text-slate-400" colSpan={5}>No payouts recorded.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
      <p className="text-xs text-slate-500">
        Net profit per order = amount received − (product cost + courier fee + packaging cost + allocated marketing). Only orders marked Payment Done (or Returned) count toward the pool; the pool is then reduced by logged company expenses and split by the percentages above.
      </p>
    </div>
  )
}
const Stat = ({ label, value, dark }: { label: string; value: string; dark?: boolean }) => (
  <div className={`card p-4 ${dark ? 'bg-slate-900 text-white border-slate-900' : ''}`}>
    <div className={`text-xs ${dark ? 'text-slate-300' : 'text-slate-500'}`}>{label}</div><div className="text-xl font-semibold mt-1">{value}</div>
  </div>
)
