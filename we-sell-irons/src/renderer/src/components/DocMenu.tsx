import { useState } from 'react'
import type { Order } from '@shared/types'
import { invoke, useQuery } from '../lib/data'
import { errMsg } from '../lib/format'
import { receiptHtml, waybillHtml, type Business } from '../lib/receipt'

type Kind = 'receipt' | 'waybill'

/** Print / download / copy-to-clipboard actions for receipts and courier waybills. */
export function DocMenu({ order, label = 'Docs' }: { order: Order; label?: string }) {
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState('')
  const biz = useQuery<Business>('settings:get', { name: 'We Sell Irons', phone: '', address: '', footer: '' }, 'business')
  const fmt = useQuery<'thermal' | 'a4'>('settings:get', 'thermal', 'receipt_format')

  const run = async (kind: Kind, action: 'print' | 'png' | 'pdf' | 'copy') => {
    const html = kind === 'receipt' ? receiptHtml(order, biz, fmt) : waybillHtml(order, biz, fmt)
    const name = `${kind}-${order.id}`
    try {
      if (action === 'print') await invoke('doc:print', html, { format: fmt })
      else if (action === 'copy') { await invoke('doc:copyPng', html, { format: fmt }); setMsg('Copied to clipboard') }
      else { const p = await invoke('doc:save', html, { format: fmt, kind: action, name }); if (p) setMsg(`${action.toUpperCase()} saved`) }
      if (action === 'print') setMsg('Sent to printer')
    } catch (e) { setMsg(errMsg(e)) }
    setTimeout(() => setMsg(''), 2500)
  }

  const Row = ({ kind, title, copy }: { kind: Kind; title: string; copy?: boolean }) => (
    <div className="flex items-center gap-1 py-1">
      <span className="w-20 text-xs font-semibold">{title}</span>
      <button className="btn btn-sm" onClick={() => run(kind, 'print')}>Print</button>
      <button className="btn btn-sm" onClick={() => run(kind, 'png')}>PNG</button>
      <button className="btn btn-sm" onClick={() => run(kind, 'pdf')}>Download PDF</button>
      {copy && <button className="btn btn-sm" onClick={() => run(kind, 'copy')}>Copy</button>}
    </div>
  )

  return (
    <span className="relative inline-block">
      <button className="btn btn-sm" onClick={() => setOpen(!open)}>{label} ▾</button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-72 card p-2 shadow-lg" onMouseLeave={() => setOpen(false)}>
          <Row kind="receipt" title="Receipt" copy />
          <Row kind="waybill" title="Waybill" />
          {msg && <div className="text-xs text-slate-500 mt-1">{msg}</div>}
        </div>
      )}
    </span>
  )
}
