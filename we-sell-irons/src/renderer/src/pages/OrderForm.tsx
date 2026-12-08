import { useEffect, useState } from 'react'
import { computeTotals } from '@shared/calc'
import { prettyPhone } from '@shared/phone'
import type { Order, OrderItem, Product } from '@shared/types'
import { DocMenu } from '../components/DocMenu'
import { invoke, useMutate, useQuery } from '../lib/data'
import { errMsg, pkr, toNum, today } from '../lib/format'

const COURIERS = ['TCS', 'Leopards', 'M&P', 'PostEx', 'Trax', 'BlueEx', 'Call Courier', 'Other']
const PAYMENT_METHODS = ['Cash', 'Bank transfer', 'Raast', 'Easypaisa', 'JazzCash', 'NayaPay', 'Other']

const empty = (): Partial<Order> => ({
  order_date: today(), customer_name: '', phone: '', city: '', address: '', courier: '', notes: '', product_id: null, product_name: '', qty: 1,
  items: [{ product_id: null, product_name: '', qty: 1, unit_price: 0, unit_cost: 0, bag_cost: 0, unit_weight_kg: 0 }],
  unit_price: 0, unit_cost: 0, bag_cost: 0, delivery_charge: 0, delivery_service: '', custom_delivery_fee: 0, shipping_cost: 0, discount_type: 'amount', discount_value: 0, advance_paid: 0,
  payment_method: '', advance_receipt_path: ''
})

export default function OrderForm({ initial, onSaved }: { initial?: Partial<Order>; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Order>>(() => {
    const form = { ...empty(), ...initial }
    if (initial?.items?.length) form.items = initial.items
    else if (initial?.product_name) form.items = [{
      product_id: initial.product_id ?? null, product_name: initial.product_name, qty: initial.qty || 1,
      unit_price: initial.unit_price || 0, unit_cost: initial.unit_cost || 0, bag_cost: initial.bag_cost || 0,
      unit_weight_kg: 0
    }]
    return form
  })
  const [nextId, setNextId] = useState<number>(0)
  const [saved, setSaved] = useState<Order | null>(null)
  const [err, setErr] = useState('')
  const products = useQuery<Product[]>('products:list', [])
  const mutate = useMutate()
  useEffect(() => {
    if (!products.length || !f.items?.length) return
    const updatedItems = f.items.map((item) => {
      const product = item.product_id ? products.find((p) => p.id === item.product_id) : undefined
      return product && !item.unit_weight_kg && product.weight_kg
        ? { ...item, unit_weight_kg: product.weight_kg }
        : item
    })
    if (updatedItems.some((item, index) => item !== f.items?.[index])) setF((current) => ({ ...current, items: updatedItems }))
  }, [products, f.items])
  useEffect(() => { invoke('orders:nextId').then(setNextId) }, [saved])

  const set = <K extends keyof Order>(k: K, v: Order[K]) => setF((p) => ({ ...p, [k]: v }))
  const t = computeTotals({
    unit_price: 0, qty: 1, discount_type: 'amount', discount_value: 0, delivery_charge: 0,
    advance_paid: 0,
    ...f, delivery_service: f.delivery_service ?? '', custom_delivery_fee: f.custom_delivery_fee ?? 0
  })

  const updateItem = (index: number, patch: Partial<OrderItem>) => setF((current) => ({
    ...current,
    items: (current.items ?? []).map((item, i) => i === index ? { ...item, ...patch } : item)
  }))
  const pick = (index: number, id: string) => {
    const p = products.find((x) => x.id === Number(id))
    updateItem(index, p
      ? { product_id: p.id!, product_name: p.name, unit_price: p.price, unit_cost: p.cost, bag_cost: p.bag_cost, unit_weight_kg: p.weight_kg }
      : { product_id: null, product_name: '', unit_price: 0, unit_cost: 0, bag_cost: 0, unit_weight_kg: 0 })
  }
  const save = async (): Promise<Order | null> => {
    setErr('')
    if (!f.customer_name?.trim()) { setErr('Customer name is required'); return null }
    if (!f.items?.length || f.items.some((item) => !item.product_id || !item.product_name || !Number.isInteger(item.qty) || item.qty < 1)) { setErr('Select a product and whole-number quantity for each product row'); return null }
    if (f.delivery_service === 'Custom' && !(f.custom_delivery_fee && f.custom_delivery_fee > 0)) { setErr('Enter the custom delivery base fee'); return null }
    if ((f.delivery_service === 'Overnight' || f.delivery_service === 'Logistics') && !(t.delivery?.weightKg && t.delivery.weightKg > 0)) { setErr('Enter a weight for each catalogue product before calculating delivery'); return null }
    if ((f.advance_paid || 0) > t.total) { setErr('Amount paid in advance cannot exceed the total customer amount'); return null }
    if ((f.advance_paid || 0) > 0 && !f.payment_method) { setErr('Select the advance payment method'); return null }
    try {
      const o: Order = await mutate('orders:save', { ...f, delivery_charge: t.deliveryCharge })
      setSaved(o)
      setF(o)
      return o
    } catch (e) { setErr(errMsg(e)); return null }
  }
  const reset = () => { setF(empty()); setSaved(null); setErr('') }

  const num = (k: keyof Order, ph = '0') => (
    <input className="inp" type="number" min={0} value={(f[k] as number) || ''} placeholder={ph} onChange={(e) => set(k, toNum(e.target.value) as never)} />
  )
  const txt = (k: keyof Order) => <input className="inp" value={(f[k] as string) ?? ''} onChange={(e) => set(k, e.target.value as never)} />
  const receiptName = f.advance_receipt_path?.split(/[\\/]/).pop()

  return (
    <div className="p-6 max-w-6xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">{f.id ? `Edit Order #${f.id}` : `New Order #${nextId}`}</h1>
        {f.id && <button className="btn" onClick={reset}>+ New order</button>}
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2 card p-4 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div><label className="lbl">Order date</label><input className="inp" type="date" value={f.order_date} onChange={(e) => set('order_date', e.target.value)} /></div>
            <div><label className="lbl">Customer name</label>{txt('customer_name')}</div>
            <div><label className="lbl">Phone (+92)</label>
              <input className="inp" value={f.phone ?? ''} placeholder="0300 1234567" onChange={(e) => set('phone', e.target.value)} onBlur={(e) => set('phone', prettyPhone(e.target.value))} /></div>
            <div><label className="lbl">City</label>{txt('city')}</div>
            <div className="col-span-2"><label className="lbl">Full address</label>{txt('address')}</div>
            <div><label className="lbl">Courier service</label>
              <input className="inp" list="couriers" value={f.courier ?? ''} onChange={(e) => set('courier', e.target.value)} />
              <datalist id="couriers">{COURIERS.map((c) => <option key={c} value={c} />)}</datalist></div>
            <div className="col-span-2"><label className="lbl">Order notes</label>{txt('notes')}</div>
          </div>
          <hr />
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Products</h2>
              <button type="button" className="btn btn-sm" onClick={() => setF((s) => ({ ...s, items: [...(s.items ?? []), { product_id: null, product_name: '', qty: 1, unit_price: 0, unit_cost: 0, bag_cost: 0, unit_weight_kg: 0 }] }))}>+ Add product</button>
            </div>
            {(f.items ?? []).map((item, index) => (
              <div key={index} className="grid grid-cols-12 gap-3 items-end">
                <div className="col-span-7">
                  <label className="lbl">Product</label>
                  <select className="inp" value={item.product_id ?? ''} onChange={(e) => pick(index, e.target.value)}>
                    <option value="">Select product…</option>
                    {products.filter((p) => !f.items?.some((other, i) => i !== index && other.product_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  {item.product_id && <div className="text-xs text-slate-500 mt-1">Catalog price: {pkr(item.unit_price)} each · {item.unit_weight_kg} kg each</div>}
                </div>
                <div className="col-span-3"><label className="lbl">Quantity</label>
                  <input className="inp" type="number" min={1} step={1} value={item.qty || ''} onChange={(e) => updateItem(index, { qty: toNum(e.target.value) })} /></div>
                <div className="col-span-2 flex justify-end">
                  {(f.items?.length ?? 0) > 1 && <button type="button" className="btn btn-sm btn-danger" onClick={() => setF((s) => ({ ...s, items: s.items?.filter((_, i) => i !== index) }))}>Remove</button>}
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 items-end">
            <div>
              <label className="lbl">Delivery service</label>
              <select className="inp" value={f.delivery_service ?? ''} onChange={(e) => {
                const service = e.target.value as Order['delivery_service']
                setF((current) => ({ ...current, delivery_service: service, delivery_charge: 0, custom_delivery_fee: service === 'Custom' ? current.custom_delivery_fee || 0 : 0 }))
              }}>
                <option value="">No delivery / saved manual fee</option>
                <option value="Overnight">Overnight</option>
                <option value="Logistics">Logistics</option>
                <option value="Custom">Custom delivery fee</option>
              </select>
              {f.delivery_service === 'Custom' && <input className="inp mt-2" type="number" min={0} value={f.custom_delivery_fee || ''} placeholder="Custom base fee (PKR)" onChange={(e) => set('custom_delivery_fee', toNum(e.target.value))} />}
              {(f.delivery_service === 'Overnight' || f.delivery_service === 'Logistics') && <div className="text-xs text-slate-500 mt-1">Rates use the combined product weight; fuel, GST, insurance and COD handling are added.</div>}
              {!f.delivery_service && (f.delivery_charge || 0) > 0 && <input className="inp mt-2" aria-label="Saved manual delivery fee" type="number" min={0} value={f.delivery_charge || ''} placeholder="Saved manual delivery amount" onChange={(e) => set('delivery_charge', toNum(e.target.value))} />}
            </div>
            <div><label className="lbl">Courier fee (we pay)</label>{num('shipping_cost')}</div>
          </div>
          <div className="grid grid-cols-4 gap-3 items-end">
            <div className="col-span-2">
              <label className="lbl">Discount</label>
              <div className="flex gap-2">
                <div className="inline-flex rounded-md border border-slate-300 overflow-hidden shrink-0">
                  {(['amount', 'percent'] as const).map((m) => (
                    <button key={m} type="button" onClick={() => set('discount_type', m)}
                      className={`px-3 text-sm ${f.discount_type === m ? 'bg-slate-900 text-white' : 'bg-white hover:bg-slate-100'}`}>{m === 'amount' ? 'PKR' : '%'}</button>
                  ))}
                </div>
                {num('discount_value')}
              </div>
            </div>
            <div>
              <label className="lbl">Amount already paid</label>{num('advance_paid')}
              <div className="text-xs text-slate-500 mt-1">Enter the amount received up front (delivery fee, half, or full). COD is the customer total minus this amount.</div>
            </div>
            <div><label className="lbl">Advance payment method</label>
              <select className="inp" value={f.payment_method ?? ''} onChange={(e) => set('payment_method', e.target.value)}>
                <option value="">Select method…</option>{PAYMENT_METHODS.map((method) => <option key={method}>{method}</option>)}
              </select>
            </div>
            <div>
              <label className="lbl">Advance payment receipt</label>
              <button type="button" className="btn w-full" onClick={async () => {
                try {
                  const path = await invoke('file:pickReceipt')
                  if (path) set('advance_receipt_path', path)
                } catch (e) { setErr(errMsg(e)) }
              }}>{receiptName || 'Upload receipt'}</button>
            </div>
          </div>
          {err && <div className="text-sm text-red-600">{err}</div>}
          <div className="flex flex-wrap gap-2 pt-1">
            <button className="btn btn-dark" onClick={async () => { const o = await save(); if (o) onSaved() }}>Save order</button>
            <button className="btn" onClick={save}>Save & stay</button>
            {saved && <DocMenu order={saved} label="Receipt / Waybill" />}
          </div>
        </div>
        <div className="card p-4 h-fit space-y-2">
          <h2 className="font-semibold">Summary</h2>
          <Line a="Product subtotal" b={pkr(t.subtotal)} />
          {t.discount > 0 && <Line a={`Discount${f.discount_type === 'percent' ? ` (${f.discount_value}%)` : ''}`} b={'- ' + pkr(t.discount)} />}
          {t.delivery && <>
            <Line a={`Parcel weight · ${t.delivery.service}`} b={`${t.delivery.weightKg} kg`} />
            <Line a="Base delivery rate" b={pkr(t.delivery.base)} />
            <Line a="Fuel surcharge (58%)" b={pkr(t.delivery.fuel)} />
            <Line a="GST (16%)" b={pkr(t.delivery.gst)} />
            <Line a="Insurance (2% of COD basis)" b={pkr(t.delivery.insurance)} />
            <Line a="COD cash handling" b={pkr(t.delivery.cashHandling)} />
            <Line a="Delivery charged to customer" b={pkr(t.delivery.total)} />
          </>}
          {!t.delivery && (f.delivery_charge || 0) > 0 && <Line a="Delivery charged to customer" b={pkr(f.delivery_charge)} />}
          <Line a="Courier cost (we pay; not included above)" b={pkr(f.shipping_cost || 0)} />
          <hr />
          <Line a="Total customer pays" b={pkr(t.total)} bold />
          <Line a={`Paid in advance${f.payment_method ? ` (${f.payment_method})` : ''}`} b={pkr(f.advance_paid || 0)} />
          <div className="bg-slate-900 text-white rounded-md p-3 flex justify-between"><span>Remaining COD to collect</span><b>{pkr(t.cod)}</b></div>
          <p className="text-xs text-slate-500 pt-2">Saving queues the row for the OneDrive Excel workbook automatically.</p>
        </div>
      </div>
    </div>
  )
}
const Line = ({ a, b, bold }: { a: string; b: string; bold?: boolean }) => (
  <div className={`flex justify-between text-sm ${bold ? 'font-semibold' : ''}`}><span className="text-slate-600">{a}</span><span>{b}</span></div>
)
