import { useEffect, useState } from 'react'
import type { Order } from '@shared/types'
import AuthScreen, { parseAuthStatus, type AuthStatus } from './components/AuthScreen'
import Catalog from './pages/Catalog'
import CRM from './pages/CRM'
import Expenses from './pages/Expenses'
import OrderForm from './pages/OrderForm'
import Orders from './pages/Orders'
import Profit from './pages/Profit'
import Settings, { StatusLine, useSyncStatus } from './pages/Settings'

type Tab = 'orders' | 'new' | 'crm' | 'catalog' | 'expenses' | 'profit' | 'settings'
const NAV: { id: Tab; label: string }[] = [
  { id: 'orders', label: 'Orders' }, { id: 'new', label: 'New Order' }, { id: 'crm', label: 'Calling CRM' },
  { id: 'catalog', label: 'Catalog' }, { id: 'expenses', label: 'Expenses & Ads' }, { id: 'profit', label: 'Profit & Payouts' }, { id: 'settings', label: 'Settings & Sync' }
]

export default function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    let active = true
    window.api.invoke('auth:status')
      .then((result) => { if (active) setAuth(parseAuthStatus(result)) })
      .catch((error: unknown) => { if (active) setAuthError(String(error instanceof Error ? error.message : error)) })
    return () => { active = false }
  }, [])

  if (!auth) return (
    <div className="h-full min-h-screen flex items-center justify-center bg-slate-100">
      {authError
        ? <div className="card p-5 space-y-3"><p className="text-sm text-red-600">{authError}</p><button className="btn" onClick={() => window.location.reload()}>Retry</button></div>
        : <p className="text-sm text-slate-500">Loading sign-in…</p>}
    </div>
  )
  if (!auth.authenticated) return <AuthScreen status={auth} onAuthenticated={setAuth} />
  return <Workspace />
}

function Workspace() {
  const [tab, setTab] = useState<Tab>('orders')
  const [draft, setDraft] = useState<{ key: number; order?: Partial<Order> }>({ key: 0 })
  const status = useSyncStatus()

  const openForm = (order?: Partial<Order>) => { setDraft((d) => ({ key: d.key + 1, order })); setTab('new') }

  return (
    <div className="h-full flex">
      <aside className="w-52 bg-slate-900 text-slate-200 flex flex-col shrink-0">
        <div className="px-4 py-4 text-white font-semibold text-lg tracking-tight">We Sell Irons</div>
        <nav className="flex-1 px-2 space-y-0.5">
          {NAV.map((n) => (
            <button key={n.id} onClick={() => (n.id === 'new' ? openForm() : setTab(n.id))}
              className={`w-full text-left px-3 py-2 rounded-md text-sm ${tab === n.id ? 'bg-white text-slate-900 font-medium' : 'hover:bg-slate-800'}`}>{n.label}</button>
          ))}
        </nav>
        <div className="p-3 text-xs bg-slate-800 text-slate-200"><StatusLine s={status} /></div>
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto">
        {tab === 'orders' && <Orders onEdit={(o) => openForm(o)} />}
        {tab === 'new' && <OrderForm key={draft.key} initial={draft.order} onSaved={() => setTab('orders')} />}
        {tab === 'crm' && <CRM onConvert={(o) => openForm(o)} />}
        {tab === 'catalog' && <Catalog />}
        {tab === 'expenses' && <Expenses />}
        {tab === 'profit' && <Profit />}
        {tab === 'settings' && <Settings />}
      </main>
    </div>
  )
}
