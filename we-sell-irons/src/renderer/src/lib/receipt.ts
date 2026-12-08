import { computeTotals } from '@shared/calc'
import type { Order } from '@shared/types'

export interface Business { name: string; phone: string; address: string; footer: string }
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const money = (n: number) => 'PKR ' + Math.round(n).toLocaleString('en-PK')

const css = (fmt: 'thermal' | 'a4') => `
*{box-sizing:border-box} body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff;
width:${fmt === 'thermal' ? '302px' : '794px'};padding:${fmt === 'thermal' ? '10px 12px' : '40px 48px'};font-size:${fmt === 'thermal' ? '12px' : '14px'}}
h1{font-size:${fmt === 'thermal' ? '16px' : '24px'};margin:0 0 2px;text-align:${fmt === 'thermal' ? 'center' : 'left'}}
.c{text-align:center} .muted{color:#444} hr{border:0;border-top:1px dashed #000;margin:8px 0}
table{width:100%;border-collapse:collapse} td{padding:3px 0;vertical-align:top} td.r{text-align:right;white-space:nowrap}
.tot td{font-weight:bold} .big{font-size:${fmt === 'thermal' ? '16px' : '22px'};font-weight:bold}
.box{border:2px solid #000;padding:8px;margin:8px 0} @page{margin:0}`

const receiptCss = (fmt: 'thermal' | 'a4') => `
*{box-sizing:border-box} body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#1f2937;background:#fff;
width:${fmt === 'thermal' ? '302px' : '794px'};padding:${fmt === 'thermal' ? '8px' : '40px 48px'};font-size:${fmt === 'thermal' ? '10px' : '14px'}}
.header{background:#1e293b;color:#fff;padding:${fmt === 'thermal' ? '12px' : '24px'};display:flex;justify-content:space-between;align-items:center;gap:12px;
flex-direction:${fmt === 'thermal' ? 'column' : 'row'};text-align:${fmt === 'thermal' ? 'center' : 'left'}}
.brand{font-size:${fmt === 'thermal' ? '20px' : '34px'};font-weight:bold;margin:0}.tagline{color:#cbd5e1;margin-top:6px}
.receipt-title{color:#f59e0b;font-size:${fmt === 'thermal' ? '18px' : '26px'};font-weight:bold}
.meta{margin-top:8px;color:#e2e8f0;line-height:1.6}
.details{display:grid;grid-template-columns:${fmt === 'thermal' ? '1fr' : '1fr 1fr'};gap:${fmt === 'thermal' ? '12px' : '24px'};
background:#f8fafc;padding:${fmt === 'thermal' ? '12px' : '18px'};margin:${fmt === 'thermal' ? '14px 0' : '42px 0'}}
.label{font-weight:bold;color:#64748b;font-size:${fmt === 'thermal' ? '9px' : '12px'};margin-bottom:8px}
.address{background:#fff;padding:4px;line-height:1.5;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse}.items th{background:#1e293b;color:#fff;text-align:left;padding:${fmt === 'thermal' ? '6px 3px' : '12px'};font-size:${fmt === 'thermal' ? '8px' : '13px'}}
.items td{padding:${fmt === 'thermal' ? '7px 3px' : '14px 12px'};border-bottom:1px solid #cbd5e1;vertical-align:top}
.items th.num,.items td.num{text-align:right;white-space:nowrap}
.summary{width:${fmt === 'thermal' ? '100%' : '46%'};margin:${fmt === 'thermal' ? '22px 0 0' : '110px 0 0 auto'};background:#f8fafc}
.summary td{padding:${fmt === 'thermal' ? '7px' : '12px'};vertical-align:top}.summary td:last-child{text-align:right;white-space:nowrap}
.summary .grand td{background:#1e293b;color:#fff;font-size:${fmt === 'thermal' ? '12px' : '18px'};font-weight:bold}
.summary .grand td:last-child{color:#f59e0b}
.footer{margin-top:${fmt === 'thermal' ? '24px' : '58px'};padding:${fmt === 'thermal' ? '12px' : '18px'};background:#fef3c7;text-align:center;color:#92400e}
.confirmed{font-weight:bold;color:#b45309;margin-bottom:6px}.thanks{line-height:1.5}
@page{margin:0}`

const receiptDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  const date = year && month && day ? new Date(year, month - 1, day) : new Date()
  const n = date.getDate()
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'
  return `${n}${suffix} ${date.toLocaleDateString('en-US', { month: 'short' })} ${date.getFullYear()}`
}

export function receiptHtml(o: Order, biz: Business, fmt: 'thermal' | 'a4'): string {
  const t = computeTotals(o)
  const money = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US')
  const year = o.order_date?.slice(0, 4) || String(new Date().getFullYear())
  const deliveryFee = t.deliveryCharge
  const deliveryStatus = deliveryFee > 0 && o.advance_paid >= deliveryFee ? ' (Paid)' : deliveryFee > 0 ? ' (Unpaid)' : ''
  const city = o.city ? `, ${esc(o.city)}` : ''
  const itemRows = o.items?.length
    ? o.items.map((item, index) => `<tr><td>${index + 1}</td><td><b>${esc(item.product_name)}</b></td><td class="num">${item.qty}</td><td class="num">${money(item.unit_price)}</td><td class="num"><b>${money(item.unit_price * item.qty)}</b></td></tr>`).join('')
    : `<tr><td>1</td><td><b>${esc(o.product_name)}</b></td><td class="num">${o.qty}</td><td class="num">${money(o.unit_price)}</td><td class="num"><b>${money(t.subtotal)}</b></td></tr>`
  return `<!doctype html><html><head><meta charset="utf-8"><style>${receiptCss(fmt)}</style></head><body>
<header class="header">
  <div><h1 class="brand">${esc(biz.name)}</h1><div class="tagline">Quality Home Appliances &amp; Irons Specialist</div></div>
  <div><div class="receipt-title">RECEIPT</div><div class="meta"><b>Receipt #: WSI-${esc(year)}-${esc(o.id)}</b><br>Date: ${esc(receiptDate(o.order_date))}</div></div>
</header>
<section class="details">
  <div><div class="label">CUSTOMER DETAILS</div><b>${esc(o.customer_name)}</b><br>Phone: ${esc(o.phone)}</div>
  <div><div class="label">DELIVERY ADDRESS</div><div class="address">${esc(o.address)}${city}</div></div>
</section>
<table class="items">
  <thead><tr><th>#</th><th>ITEM DESCRIPTION</th><th class="num">QTY</th><th class="num">UNIT PRICE</th><th class="num">TOTAL</th></tr></thead>
  <tbody>${itemRows}</tbody>
</table>
<table class="summary">
  <tr><td>Subtotal</td><td><b>${money(t.subtotal)}</b></td></tr>
  ${t.discount > 0 ? `<tr><td>Discount</td><td>−${money(t.discount)}</td></tr>` : ''}
  <tr><td>Delivery Fee (customer)${deliveryStatus}</td><td>${money(deliveryFee)}</td></tr>
  ${o.advance_paid > 0 ? `<tr><td>Amount Paid${o.payment_method ? ` (${esc(o.payment_method)})` : ''}</td><td>−${money(o.advance_paid)}</td></tr>` : ''}
  <tr class="grand"><td>Total COD Amount</td><td>${money(t.cod)}</td></tr>
</table>
<footer class="footer"><div class="confirmed">ORDER CONFIRMED</div><div class="thanks">${esc(biz.name)} Official Sales Receipt &nbsp;•&nbsp; ${esc(biz.footer)}</div></footer>
</body></html>`
}

export function waybillHtml(o: Order, biz: Business, fmt: 'thermal' | 'a4'): string {
  const t = computeTotals(o)
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css(fmt)}</style></head><body>
<h1>COURIER DISPATCH SLIP</h1>
<div class="${fmt === 'thermal' ? 'c ' : ''}muted">${esc(o.courier || 'Courier')} · Order #${o.id} · ${esc(o.order_date)}</div><hr>
<div class="muted">SHIP TO</div>
<div class="big">${esc(o.customer_name)}</div>
<div class="big">${esc(o.phone)}</div>
<div style="margin-top:4px">${esc(o.address)}</div>
<div class="big">${esc(o.city)}</div><hr>
<div class="muted">CONTENTS</div>${o.items?.length
    ? o.items.map((item) => `<div>${esc(item.product_name)} × ${item.qty}</div>`).join('')
    : `<div>${esc(o.product_name)} × ${o.qty}</div>`}
<div class="box c"><div class="muted">COD AMOUNT TO COLLECT</div><div class="big">${money(t.cod)}</div></div>
<div class="muted">FROM: ${esc(biz.name)} ${esc(biz.phone)}</div>
${o.notes ? `<div class="muted" style="margin-top:6px">Note: ${esc(o.notes)}</div>` : ''}
</body></html>`
}
