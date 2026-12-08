import { useState } from 'react'
import type { Expense } from '@shared/types'
import { useMutate, useQuery, useSummary } from '../lib/data'
import { errMsg, pkr, toNum, today } from '../lib/format'

export default function Expenses() {
  const { expenses, summary } = useSummary()
  const mutate = useMutate()
  const [e, setE] = useState<Expense>({ date: today(), amount: 0, reason: '', paid_by: '' })
  const [budgetInput, setBudgetInput] = useState(0)
  const [error, setError] = useState('')
  const adBudgetValue = useQuery<number>('settings:get', 0, 'ad_budget')
  const adBudget = Math.max(0, Number(adBudgetValue) || 0)
  const companyBalance = Math.max(0, summary.companyBalance)

  const addExpense = async () => {
    setError('')
    try {
      await mutate('expenses:save', e)
      setE({ ...e, amount: 0, reason: '' })
    } catch (reason) { setError(errMsg(reason)) }
  }
  const setBudget = async () => {
    setError('')
    try {
      await mutate('ads:budgetSet', budgetInput)
      setBudgetInput(0)
    } catch (reason) { setError(errMsg(reason)) }
  }

  return (
    <div className="p-6 space-y-6 max-w-6xl">
      <h1 className="text-xl font-semibold">Expenses & Ad Spend</h1>
      {error && <div className="card p-3 text-sm text-red-700 border-red-200">{error}</div>}
      <div className="grid grid-cols-2 gap-6">
        <section className="card p-4 space-y-3">
          <h2 className="font-semibold">Company expense ledger</h2>
          <div className="rounded-md bg-slate-100 p-3 flex justify-between items-center">
            <span className="text-sm">Available company balance</span><b>{pkr(companyBalance)}</b>
          </div>
          <p className="text-xs text-slate-500">Company expenses are deducted before profits are split. Available balance is settled profit less expenses and shareholder payouts.</p>
          <div className="grid grid-cols-3 gap-2 items-end">
            <div><label className="lbl">Date</label><input className="inp" type="date" value={e.date} onChange={(x) => setE({ ...e, date: x.target.value })} /></div>
            <div><label className="lbl">Amount</label><input className="inp" type="number" min={0} step="0.01" value={e.amount || ''} onChange={(x) => setE({ ...e, amount: toNum(x.target.value) })} /></div>
            <div><label className="lbl">Reason</label><input className="inp" value={e.reason} placeholder="Buying ring light" onChange={(x) => setE({ ...e, reason: x.target.value })} /></div>
            <button className="btn btn-dark col-span-3" disabled={e.amount <= 0 || e.amount > companyBalance || !e.reason.trim()} onClick={addExpense}>Add company expense</button>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50"><tr>{['Date', 'Amount', 'Reason', ''].map((h) => <th key={h} className="th px-1">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map((x) => (
                <tr key={x.id}><td className="py-1.5">{x.date}</td><td>{pkr(x.amount)}</td><td>{x.reason}</td>
                  <td className="text-right"><button className="btn btn-sm btn-danger" onClick={() => confirm('Delete expense?') && mutate('expenses:delete', x.id)}>✕</button></td></tr>
              ))}
              {!expenses.length && <tr><td className="py-3 text-slate-400" colSpan={4}>No company expenses recorded.</td></tr>}
            </tbody>
          </table>
          <div className="text-right font-semibold">Total: {pkr(summary.expensesTotal)}</div>
        </section>

        <section className="card p-4 space-y-3">
          <h2 className="font-semibold">Ad budget</h2>
          <div className="rounded-md bg-slate-100 p-3 flex justify-between items-center">
            <span className="text-sm">Available ad budget</span><b>{pkr(adBudget)}</b>
          </div>
          <div className="grid grid-cols-3 gap-2 items-end">
            <div className="col-span-2"><label className="lbl">Set available ad budget</label><input className="inp" type="number" min={0} step="0.01" value={budgetInput || ''} onChange={(x) => setBudgetInput(toNum(x.target.value))} /></div>
            <button className="btn btn-dark" disabled={budgetInput < 0} onClick={setBudget}>Set budget</button>
          </div>
          <p className="text-xs text-slate-500">Record ad spending in Profit & Shareholder Payouts. Each ad payout reduces this budget, and its spending history is kept there.</p>
        </section>
      </div>
    </div>
  )
}
