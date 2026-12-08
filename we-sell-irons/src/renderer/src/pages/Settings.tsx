import { useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import { EXPENSE_HEADERS, ORDER_HEADERS, PAYOUT_HEADERS, expenseToRow, orderToRow, payoutToRow } from '@shared/mapping'
import type { SyncStatus } from '@shared/types'
import { invoke, useBump, useQuery, useSummary } from '../lib/data'
import { errMsg } from '../lib/format'
import type { Business } from '../lib/receipt'

interface Cfg {
  clientId: string; shareUrl: string; enabled: boolean
  ordersSheet: string; expensesSheet: string; payoutsSheet: string
  ordersSkipCols: string; expensesSkipCols: string; payoutsSkipCols: string
}

export function useSyncStatus() {
  const [s, setS] = useState<SyncStatus>({ state: 'disabled', pending: 0, lastSync: null, error: null, account: null })
  useEffect(() => { invoke('sync:status').then(setS); return window.api.onSyncStatus(setS) }, [])
  return s
}

export default function Settings() {
  const stored = useQuery<Cfg | null>('settings:get', null, 'sync_config')
  const storedBiz = useQuery<Business | null>('settings:get', null, 'business')
  const fmt = useQuery<string>('settings:get', 'thermal', 'receipt_format')
  const silent = useQuery<boolean>('settings:get', false, 'silent_print')
  const printer = useQuery<string>('settings:get', '', 'printer')
  const [cfg, setCfg] = useState<Cfg | null>(null)
  const [biz, setBiz] = useState<Business | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetError, setResetError] = useState('')
  const [printers, setPrinters] = useState<{ name: string; isDefault: boolean }[]>([])
  const [msg, setMsg] = useState('')
  const status = useSyncStatus()
  const { orders, expenses, payouts, summary } = useSummary()
  const bump = useBump()

  useEffect(() => { if (stored && !cfg) setCfg(stored) }, [stored, cfg])
  useEffect(() => { if (storedBiz && !biz) setBiz(storedBiz) }, [storedBiz, biz])
  useEffect(() => { invoke('doc:printers').then(setPrinters).catch(() => {}) }, [])

  const say = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 4000) }
  const guard = (fn: () => Promise<unknown>) => async () => { try { await fn() } catch (e) { say(errMsg(e)) } }
  const setS = (k: string, v: unknown) => { invoke('settings:set', k, v).then(bump) }
  const factoryReset = async () => {
    setResetError('')
    if (!resetPassword) { setResetError('Enter your account password to continue.'); return }
    if (!window.confirm('Factory reset will erase all local orders, products, expenses, ad-spend history, payouts, CRM contacts, and settings. The OneDrive workbook will not be changed. Your sign-in account will be kept. Continue?')) return
    try {
      await invoke('auth:factoryReset', resetPassword)
      window.location.reload()
    } catch (e) { setResetError(errMsg(e)) }
  }
  if (!cfg || !biz) return null
  const cf = (k: keyof Cfg, ph = '') => <input className="inp" value={String(cfg[k] ?? '')} placeholder={ph} onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })} />

  /* ---- local export / import ---- */
  const saveSheet = async (name: string, headers: string[], rows: (string | number)[][], book: 'xlsx' | 'csv') => {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 30))
    const b64 = XLSX.write(wb, { type: 'base64', bookType: book })
    const p = await invoke('file:save', `${name}.${book}`, b64)
    if (p) say('Saved ' + p)
  }
  const orderRows = () => summary.rows.map((r) => orderToRow(r.order, r.marketing, r.profit).map((v) => (typeof v === 'string' ? v.replace(/^'/, '') : v)))
  const importOrders = async () => {
    const f = await invoke('file:open')
    if (!f) return
    const wb = XLSX.read(f.base64, { type: 'base64' })
    const records = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: '' })
    const n = await invoke('orders:importRecords', records)
    bump(); say(`Imported/updated ${n} orders (rows need an “Order ID” column)`)
  }

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <h1 className="text-xl font-semibold">Settings & OneDrive Sync</h1>
      {msg && <div className="card p-3 text-sm bg-slate-900 text-white">{msg}</div>}

      <section className="card p-4 space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Microsoft OneDrive Excel sync</h2><StatusLine s={status} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="lbl">Azure Application (client) ID — see README step “Register the Azure app”</label>{cf('clientId', 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx')}</div>
          <div className="col-span-2"><label className="lbl">OneDrive workbook share link</label>{cf('shareUrl')}</div>
          <div><label className="lbl">Orders sheet name</label>{cf('ordersSheet')}</div>
          <div><label className="lbl">Never write to these columns (formula columns, e.g. “Z, AA”)</label>{cf('ordersSkipCols', 'none')}</div>
          <div><label className="lbl">Expenses sheet name</label>{cf('expensesSheet')}</div>
          <div><label className="lbl">Protected columns</label>{cf('expensesSkipCols', 'none')}</div>
          <div><label className="lbl">Payouts sheet name</label>{cf('payoutsSheet')}</div>
          <div><label className="lbl">Protected columns</label>{cf('payoutsSkipCols', 'none')}</div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} /> Sync enabled</label>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-dark" onClick={guard(async () => { await invoke('settings:set', 'sync_config', cfg); say('Saved') })}>Save</button>
          <button className="btn" onClick={guard(async () => { await invoke('settings:set', 'sync_config', cfg); const a = await invoke('sync:signIn'); say('Signed in as ' + a) })}>Sign in with Microsoft</button>
          <button className="btn" onClick={guard(async () => { await invoke('sync:signOut'); say('Signed out') })}>Sign out</button>
          <button className="btn" onClick={guard(() => invoke('sync:now'))}>Sync now</button>
          <button className="btn" onClick={guard(async () => { await invoke('sync:resyncAll'); say('Queued every order, expense and payout for re-push') })}>Re-push everything</button>
        </div>
        <p className="text-xs text-slate-500">Rows are matched by ID in column A and written cell-range by cell-range; columns listed as protected are skipped so your own formulas are never overwritten. Data entered offline stays in the queue and uploads automatically.</p>
      </section>

      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Local import / export</h2>
        <div className="flex flex-wrap gap-2">
          {(['xlsx', 'csv'] as const).map((b) => (
            <span key={b} className="contents">
              <button className="btn" onClick={() => saveSheet('Orders', ORDER_HEADERS, orderRows(), b)}>Export orders .{b}</button>
              <button className="btn" onClick={() => saveSheet('Expenses', EXPENSE_HEADERS, expenses.map(expenseToRow), b)}>Export expenses .{b}</button>
              <button className="btn" onClick={() => saveSheet('Payouts', PAYOUT_HEADERS, payouts.map(payoutToRow), b)}>Export payouts .{b}</button>
            </span>
          ))}
          <button className="btn btn-dark" onClick={guard(importOrders)}>Import orders from .xlsx / .csv…</button>
        </div>
        <p className="text-xs text-slate-500">{orders.length} orders in the local database. Import uses the same column headers as export (Order ID, Date, Customer, Phone, …) and updates orders with matching IDs.</p>
      </section>

      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Business details & printing</h2>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="lbl">Business name</label><input className="inp" value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} /></div>
          <div><label className="lbl">Phone on receipts</label><input className="inp" value={biz.phone} onChange={(e) => setBiz({ ...biz, phone: e.target.value })} /></div>
          <div><label className="lbl">Address</label><input className="inp" value={biz.address} onChange={(e) => setBiz({ ...biz, address: e.target.value })} /></div>
          <div><label className="lbl">Footer message</label><input className="inp" value={biz.footer} onChange={(e) => setBiz({ ...biz, footer: e.target.value })} /></div>
          <div><label className="lbl">Receipt format</label>
            <select className="inp" value={fmt} onChange={(e) => setS('receipt_format', e.target.value)}><option value="thermal">Thermal (80 mm)</option><option value="a4">A4</option></select></div>
          <div><label className="lbl">Printer</label>
            <select className="inp" value={printer} onChange={(e) => setS('printer', e.target.value)}>
              <option value="">System default</option>{printers.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={silent} onChange={(e) => setS('silent_print', e.target.checked)} /> Silent printing (skip the print dialog, send straight to the printer above)</label>
        <button className="btn btn-dark" onClick={() => { setS('business', biz); say('Saved') }}>Save business details</button>
      </section>

      <section className="card p-4 space-y-3 border-red-300">
        <h2 className="font-semibold text-red-700">Factory reset</h2>
        <p className="text-sm text-slate-600">Erase local business data and restore default settings. Your local sign-in account is kept, and the OneDrive workbook is not changed. This action cannot be undone.</p>
        <div className="max-w-sm"><label className="lbl">Account password</label><input className="inp" type="password" autoComplete="current-password" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} /></div>
        {resetError && <div className="text-sm text-red-600">{resetError}</div>}
        <button className="btn btn-danger" disabled={!resetPassword} onClick={factoryReset}>Factory reset local app</button>
      </section>

    </div>
  )
}

export function StatusLine({ s }: { s: SyncStatus }) {
  const map: Record<string, [string, string]> = {
    synced: ['Synced', 'bg-emerald-500'], syncing: ['Syncing...', 'bg-amber-500 animate-pulse'], offline: ['Offline - Queued', 'bg-slate-400'],
    error: ['Sync error', 'bg-red-500'], signedout: ['Sign in required', 'bg-red-500'], disabled: ['Sync not set up', 'bg-slate-300']
  }
  const [label, dot] = map[s.state]
  return (
    <div className="text-sm flex items-center gap-2" title={s.error ?? ''}>
      <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
      <span>{label}{s.pending > 0 ? ` · ${s.pending} queued` : ''}</span>
      {s.account && <span className="text-slate-400">{s.account}</span>}
      {s.error && <span className="text-red-600 text-xs max-w-md truncate">{s.error}</span>}
    </div>
  )
}
