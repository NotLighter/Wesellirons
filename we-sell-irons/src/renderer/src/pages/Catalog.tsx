import { useState } from 'react'
import type { Product } from '@shared/types'
import { useMutate, useQuery } from '../lib/data'
import { toNum } from '../lib/format'

const blank: Product = { name: '', price: 0, cost: 0, bag_cost: 0, weight_kg: 0, active: 1 }

export default function Catalog() {
  const products = useQuery<Product[]>('products:list', [])
  const mutate = useMutate()
  const [f, setF] = useState<Product>(blank)
  const num = (k: keyof Product) => (
    <input className="inp" type="number" min={k === 'weight_kg' ? 0 : undefined} step={k === 'weight_kg' ? '0.01' : undefined} value={(f[k] as number) || ''} placeholder="0" onChange={(e) => setF({ ...f, [k]: toNum(e.target.value) })} />
  )
  const save = async () => {
    if (!f.name.trim()) return
    await mutate('products:save', f)
    setF(blank)
  }
  return (
    <div className="p-6 space-y-4 max-w-5xl">
      <h1 className="text-xl font-semibold">Product Catalog</h1>
      <div className="card p-4">
        <div className="grid grid-cols-6 gap-3 items-end">
          <div className="col-span-2"><label className="lbl">Product name</label><input className="inp" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Elemento Iron - Chrome Plate" /></div>
          <div><label className="lbl">Selling price</label>{num('price')}</div>
          <div><label className="lbl">Product cost</label>{num('cost')}</div>
          <div><label className="lbl">Bag / packaging cost</label>{num('bag_cost')}</div>
          <div><label className="lbl">Weight (kg)</label>{num('weight_kg')}</div>
        </div>
        <div className="mt-3 flex gap-2">
          <button className="btn btn-dark" onClick={save}>{f.id ? 'Update product' : 'Add product'}</button>
          {f.id && <button className="btn" onClick={() => setF(blank)}>Cancel</button>}
        </div>
      </div>
      <div className="card overflow-hidden">
        <table className="w-full">
          <thead className="bg-slate-50"><tr>{['Product', 'Price', 'Cost', 'Bag', 'Weight (kg)', 'Margin', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {products.map((p) => (
              <tr key={p.id}>
                <td className="td font-medium">{p.name}</td>
                <td className="td">{p.price}</td><td className="td">{p.cost}</td><td className="td">{p.bag_cost}</td><td className="td">{p.weight_kg}</td>
                <td className="td">{p.price - p.cost - p.bag_cost}</td>
                <td className="td text-right space-x-1">
                  <button className="btn btn-sm" onClick={() => setF(p)}>Edit</button>
                  <button className="btn btn-sm btn-danger" onClick={() => confirm(`Delete ${p.name}?`) && mutate('products:delete', p.id)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Selecting a product on the order form fills its price, cost, bag cost and weight. Delivery is calculated from the total parcel weight.</p>
    </div>
  )
}
