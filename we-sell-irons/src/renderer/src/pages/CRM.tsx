import { useCallback, useMemo, useState } from 'react'
import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import { normalizePhone } from '@shared/phone'
import { DISCARD_REASONS, TAGS, type Contact, type ImportResult, type Note, type Order } from '@shared/types'
import { invoke, useBump, useQuery } from '../lib/data'
import { errMsg, fmtTime, pkr, today } from '../lib/format'

type Row = Record<string, unknown>
interface Pending { file: string; headers: string[]; rows: Row[]; nameCol: string; phoneCol: string; batch: string }

const tagColor = (n: string) => TAGS.find((t) => t.name === n)?.color ?? '#475569'

/** Pick the most likely Name / Phone columns by header text and by how many sample values look like Pakistani numbers. */
function detect(headers: string[], rows: Row[]) {
  const sample = rows.slice(0, 50)
  const phoneScore = (h: string) => {
    const valid = sample.filter((r) => normalizePhone(r[h])).length / Math.max(1, sample.length)
    return valid + (/phone|mobile|cell|number/i.test(h) ? 0.5 : 0)
  }
  const nameScore = (h: string) => (/^(full[_ ]?name|name|customer[_ ]?name|customer)$/i.test(h.trim()) ? 3 : /name/i.test(h) && !/ad|campaign|form|page|adset/i.test(h) ? 2 : /name/i.test(h) ? 0.5 : 0)
  const phoneCol = [...headers].sort((a, b) => phoneScore(b) - phoneScore(a))[0] ?? ''
  const nameCol = [...headers].filter((h) => h !== phoneCol).sort((a, b) => nameScore(b) - nameScore(a))[0] ?? ''
  return { phoneCol, nameCol }
}

async function parseFile(file: File): Promise<{ headers: string[]; rows: Row[] }> {
  let rows: Row[]
  if (/\.csv$/i.test(file.name)) {
    const text = await file.text()
    rows = Papa.parse<Row>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true }).data
  } else {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
    rows = XLSX.utils.sheet_to_json<Row>(wb.Sheets[wb.SheetNames[0]], { defval: '' })
  }
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
  return { headers, rows }
}

export default function CRM({ onConvert }: { onConvert: (o: Partial<Order>) => void }) {
  const [tab, setTab] = useState<'active' | 'discarded'>('active')
  const [search, setSearch] = useState('')
  const [tag, setTag] = useState('')
  const [batch, setBatch] = useState('')
  const [selId, setSelId] = useState<number | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [drag, setDrag] = useState(false)
  const [err, setErr] = useState('')
  const bump = useBump()

  const contacts = useQuery<Contact[]>('crm:list', [], { status: tab, search, tag, batch })
  const batches = useQuery<string[]>('crm:batches', [])

  const onFile = useCallback(async (file?: File) => {
    if (!file) return
    setErr(''); setResult(null)
    try {
      const { headers, rows } = await parseFile(file)
      if (!rows.length) throw new Error('No rows found in that file')
      setPending({ file: file.name, headers, rows, ...detect(headers, rows), batch: `${file.name.replace(/\.[^.]+$/, '')} ${today()}` })
    } catch (e) { setErr(errMsg(e)) }
  }, [])

  const doImport = async () => {
    if (!pending) return
    const rows = pending.rows.map((r) => ({
      name: String(r[pending.nameCol] ?? '').trim(),
      phone: String(r[pending.phoneCol] ?? ''),
      extra: Object.fromEntries(Object.entries(r).filter(([k]) => k !== pending.nameCol && k !== pending.phoneCol).map(([k, v]) => [k, String(v ?? '').trim()]))
    }))
    setResult(await invoke('crm:import', rows, pending.batch))
    setPending(null); bump()
  }

  const validCount = pending ? pending.rows.filter((r) => normalizePhone(r[pending.phoneCol])).length : 0

  return (
    <div className="h-full flex">
      {/* ---------- list column ---------- */}
      <div className="w-80 shrink-0 border-r border-slate-200 bg-white flex flex-col">
        <div className="p-3 space-y-2 border-b border-slate-200">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files[0]) }}
            className={`border-2 border-dashed rounded-md p-3 text-center text-xs cursor-pointer ${drag ? 'border-slate-900 bg-slate-100' : 'border-slate-300'}`}
            onClick={() => document.getElementById('crm-file')?.click()}>
            Drop .xlsx / .xls / .csv here or click to upload
            <input id="crm-file" type="file" hidden accept=".xlsx,.xls,.csv" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />
          </div>
          {err && <div className="text-xs text-red-600">{err}</div>}
          {result && <div className="text-xs bg-slate-100 rounded p-2">Added {result.added} · Updated {result.updated}{result.blockedDiscarded ? ` · ${result.blockedDiscarded} blocked (discarded)` : ''}{result.skippedInvalid ? ` · ${result.skippedInvalid} skipped (invalid number)` : ''}</div>}
          <div className="flex rounded-md border border-slate-300 overflow-hidden text-sm">
            {(['active', 'discarded'] as const).map((t) => (
              <button key={t} onClick={() => { setTab(t); setSelId(null) }} className={`flex-1 py-1 capitalize ${tab === t ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}`}>{t}</button>
            ))}
          </div>
          <input className="inp" placeholder="Search name, phone, any field…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="flex gap-2">
            <select className="inp" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">All tags</option>{TAGS.map((t) => <option key={t.name}>{t.name}</option>)}</select>
            <select className="inp" value={batch} onChange={(e) => setBatch(e.target.value)}><option value="">All batches</option>{batches.map((b) => <option key={b}>{b}</option>)}</select>
          </div>
          <div className="text-xs text-slate-500">{contacts.length} contacts</div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {contacts.map((c) => (
            <button key={c.id} onClick={() => setSelId(c.id)} className={`w-full text-left px-3 py-2 hover:bg-slate-50 ${selId === c.id ? 'bg-slate-100' : ''}`}>
              <div className="flex justify-between"><span className="font-medium truncate">{c.name || '(no name)'}</span><span className="text-xs text-slate-400 shrink-0 ml-2">{c.phone.replace('+92 ', '0')}</span></div>
              <div className="flex gap-1 mt-0.5 flex-wrap">{c.tags.map((t) => <span key={t} className="text-[10px] text-white px-1.5 rounded" style={{ background: tagColor(t) }}>{t}</span>)}</div>
              {c.last_note && <div className="text-xs text-slate-500 truncate mt-0.5">{c.last_note}</div>}
            </button>
          ))}
        </div>
      </div>

      {/* ---------- calling view ---------- */}
      <div className="flex-1 min-w-0 overflow-y-auto">
        {selId ? <ContactView id={selId} onConvert={onConvert} onGone={() => setSelId(null)} /> : <div className="p-10 text-slate-400">Select a contact to open the calling view.</div>}
      </div>

      {pending && (
        <div className="fixed inset-0 bg-black/40 z-30 flex items-center justify-center">
          <div className="card w-[560px] p-5 space-y-3 shadow-xl">
            <h2 className="font-semibold">Import {pending.file}</h2>
            <p className="text-sm text-slate-500">{pending.rows.length} rows · {validCount} with a valid Pakistani number. Every other column is saved on the contact as extra details.</p>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="lbl">Name column</label><select className="inp" value={pending.nameCol} onChange={(e) => setPending({ ...pending, nameCol: e.target.value })}>{pending.headers.map((h) => <option key={h}>{h}</option>)}</select></div>
              <div><label className="lbl">Phone column</label><select className="inp" value={pending.phoneCol} onChange={(e) => setPending({ ...pending, phoneCol: e.target.value })}>{pending.headers.map((h) => <option key={h}>{h}</option>)}</select></div>
              <div className="col-span-2"><label className="lbl">Batch label</label><input className="inp" value={pending.batch} onChange={(e) => setPending({ ...pending, batch: e.target.value })} /></div>
            </div>
            <p className="text-xs text-slate-500">Existing numbers are updated (notes and tags are kept). Discarded numbers are never re-added.</p>
            <div className="flex justify-end gap-2"><button className="btn" onClick={() => setPending(null)}>Cancel</button><button className="btn btn-dark" disabled={!validCount} onClick={doImport}>Add or update {validCount} contacts</button></div>
          </div>
        </div>
      )}
    </div>
  )
}

function ContactView({ id, onConvert, onGone }: { id: number; onConvert: (o: Partial<Order>) => void; onGone: () => void }) {
  const data = useQuery<{ contact: Contact; notes: Note[]; orders: Order[] } | null>('crm:get', null, id)
  const bump = useBump()
  const [note, setNote] = useState('')
  const [reason, setReason] = useState(DISCARD_REASONS[0])
  const [callError, setCallError] = useState('')
  const c = data?.contact
  const find = useMemo(() => (re: RegExp) => Object.entries(c?.extra ?? {}).find(([k, v]) => re.test(k) && v)?.[1] ?? '', [c])
  if (!data || !c) return null

  const act = async (ch: string, ...a: unknown[]) => { await invoke(ch, ...a); bump() }
  const toggleTag = (t: string) => act('crm:setTags', c.id, c.tags.includes(t) ? c.tags.filter((x) => x !== t) : [...c.tags, t])
  const addNote = async () => { if (note.trim()) { await act('crm:addNote', c.id, note.trim()); setNote('') } }
  const callContact = async () => {
    setCallError('')
    try { await invoke('crm:call', c.phone) } catch (e) { setCallError(errMsg(e)) }
  }

  return (
    <div className="p-6 space-y-4 max-w-3xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{c.name || '(no name)'}</h1>
          <div className="text-lg text-slate-600 select-all">{c.phone}</div>
          <div className="text-xs text-slate-400">Batch: {c.batch ?? '—'}{c.status === 'discarded' && ` · Discarded: ${c.discard_reason}`}</div>
        </div>
        <div className="flex flex-col gap-2 items-end">
          <div className="flex gap-2">
            <button className="btn btn-dark" onClick={callContact}>Call</button>
            <button className="btn btn-dark" onClick={() => onConvert({ customer_name: c.name, phone: c.phone, city: find(/city/i), address: find(/address|street/i), crm_contact_id: c.id })}>Convert to order</button>
          </div>
          {callError && <div className="text-xs text-red-600">{callError}</div>}
        </div>
      </div>

      <section className="card p-4">
        <h2 className="font-semibold mb-2">Imported details</h2>
        {Object.keys(c.extra).length ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {Object.entries(c.extra).map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="break-words">{v || '—'}</dd></div>)}
          </dl>
        ) : <div className="text-sm text-slate-400">No extra columns were imported for this contact.</div>}
      </section>

      <section className="card p-4 space-y-2">
        <h2 className="font-semibold">Tags</h2>
        <div className="flex flex-wrap gap-2">
          {TAGS.map((t) => {
            const on = c.tags.includes(t.name)
            return <button key={t.name} onClick={() => toggleTag(t.name)} className="text-xs px-2.5 py-1 rounded-full border" style={on ? { background: t.color, color: '#fff', borderColor: t.color } : { borderColor: '#cbd5e1' }}>{on ? '✓ ' : '+ '}{t.name}</button>
          })}
        </div>
      </section>

      <section className="card p-4 space-y-2">
        <h2 className="font-semibold">Call notes</h2>
        <div className="flex gap-2">
          <input className="inp" value={note} placeholder="Called, confirmed address, wants Chrome plate…" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNote()} />
          <button className="btn btn-dark" onClick={addNote}>Add note</button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {data.notes.map((n) => (
            <li key={n.id} className="py-2 flex justify-between gap-3"><div><div>{n.note}</div><div className="text-xs text-slate-400">{fmtTime(n.created_at)}</div></div>
              <button className="text-xs text-slate-400 hover:text-red-600" onClick={() => act('crm:deleteNote', n.id)}>remove</button></li>
          ))}
          {!data.notes.length && <li className="py-2 text-slate-400">No notes yet.</li>}
        </ul>
      </section>

      <section className="card p-4">
        <h2 className="font-semibold mb-2">Order history</h2>
        {data.orders.length ? (
          <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
            {data.orders.map((o) => <tr key={o.id}><td className="py-1.5 font-medium">#{o.id}</td><td>{o.order_date}</td><td>{o.product_name}</td><td>{pkr(o.total_payable)}</td><td>{o.lifecycle}</td><td>{o.payment_done ? 'Paid' : 'Payment pending'}</td></tr>)}
          </tbody></table>
        ) : <div className="text-sm text-slate-400">No orders linked to this number.</div>}
      </section>

      <section className="card p-4">
        {c.status === 'active' ? (
          <div className="flex gap-2 items-center">
            <select className="inp w-56" value={reason} onChange={(e) => setReason(e.target.value)}>{DISCARD_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
            <button className="btn btn-danger" onClick={async () => { await act('crm:discard', c.id, reason); onGone() }}>Discard number</button>
            <span className="text-xs text-slate-400">Moves to the Discarded tab; future uploads won't re-add it.</span>
          </div>
        ) : <button className="btn btn-dark" onClick={async () => { await act('crm:restore', c.id); onGone() }}>Restore to active queue</button>}
      </section>
    </div>
  )
}
