# We Sell Irons — Desktop (Electron + React + TypeScript + SQLite)

Order management, receipts/waybills, expense ledger, profit splitting and a Calling CRM, working offline on a local SQLite database and syncing to your OneDrive Excel workbook through Microsoft Graph.

## 1. Setup (Windows 10/11)

Install **Node.js 20 LTS** (https://nodejs.org). Then, in this folder:

```powershell
npm install          # installs deps and rebuilds better-sqlite3 for Electron (postinstall)
npm run dev          # starts the app with hot reload
npm run typecheck    # optional
```

If `better-sqlite3` fails to build, install the "Desktop development with C++" workload from Visual Studio Build Tools and run `npm install` again.

On first launch, create a local user ID and password. The password is stored as a salted hash on this computer. Use **Settings & Sync → Factory reset** to clear local business data; it requires the account password, keeps the sign-in account, and does not change the OneDrive workbook.

## 2. Register the Azure app (needed once, for OneDrive sync)

Your link (`1drv.ms/x/c/...`) is a personal OneDrive link, so register the app for personal accounts.

1. Go to https://portal.azure.com → **Microsoft Entra ID** → **App registrations** → **New registration**. (A free Azure/Entra account is enough; no paid subscription is needed.)
2. Name: `We Sell Irons Desktop`. Supported account types: **Accounts in any organizational directory and personal Microsoft accounts**.
3. Redirect URI: platform **Mobile and desktop applications**, value `http://localhost`. Click **Register**.
4. Open **Authentication** → under *Advanced settings* set **Allow public client flows = Yes** → Save.
5. Open **API permissions** → **Add a permission** → **Microsoft Graph** → **Delegated** → add `Files.ReadWrite`, `User.Read` (and `offline_access` if listed). No admin consent is needed for a personal account.
6. On the **Overview** page copy the **Application (client) ID**.
7. In the app: **Settings & Sync** → paste the client ID → **Save** → **Sign in with Microsoft**. Your browser opens, you approve, and the status dot in the sidebar turns to **Synced**.

No client secret is used (public client + PKCE). Tokens are cached encrypted with Windows DPAPI (`safeStorage`).

## 3. How sync works

| Piece | Behaviour |
|---|---|
| Local DB | Every save goes to SQLite first, so entry/printing/calling never wait for the network. |
| Queue | Each order/expense/payout change adds one row to `sync_queue` (de-duplicated per record). |
| Status | `Synced`, `Syncing...`, `Offline - Queued` (+ count), `Sync error`, `Sign in required`. Retries every 30 s and right after each save. |
| Link resolution | The share link is turned into a drive item via `GET /shares/u!{base64url}/driveItem`. |
| Sheets | `Orders`, `Expenses`, `Payouts` are created if missing (header row only written on an empty sheet). |
| Row matching | By ID in **column A**. Existing rows are updated in place, new rows are appended below the used range. Deleting a record clears its cells, never the row. |
| Formulas | List formula columns (e.g. `Z, AA`) under **Protected columns** in Settings. Those columns are never written; only the segments between them are. Writes are per-range, never whole-sheet. |
| Pull (Excel → app) | New order IDs found in Excel are imported. For existing orders, only *Status, Payment Done/Date, Courier Remitted, Remittance Amount, Advance Paid, Notes* follow Excel, and only if the Excel value changed since the last sync and nothing local is pending. |

The column order is defined in `src/shared/mapping.ts` (`ORDER_HEADERS`, `EXPENSE_HEADERS`, `PAYOUT_HEADERS`). If your existing sheet uses a different layout, edit that file (pulling matches by header **name**, pushing writes by **position**).

Local export/import: **Settings & Sync → Local import / export** (xlsx and csv). Contact lead files are imported from the **Calling CRM** screen.

## 4. Business rules implemented

- **Totals:** `total = qty × price − discount + delivery`; the discount toggle switches PKR ↔ %; `COD pending = total − advance`.
- **Weight-based delivery:** Each catalogue item stores its unit weight in kg and each order snapshots that weight. Overnight costs PKR 200 up to 2 kg, PKR 220 above 2 through 3 kg, PKR 240 above 3 through 4 kg, then PKR 140 per additional started kg. Logistics costs PKR 500 up to 5 kg, PKR 800 above 5 through 10 kg, then PKR 80 per additional started kg. Delivery adds 58% fuel, then 16% GST on the rate plus fuel, 2% insurance on the COD amount before insurance/handling, and COD handling (PKR 50 from PKR 5,000; PKR 100 from PKR 10,000; PKR 150 above PKR 20,000). A custom base fee is also available and receives the same surcharges. Customer receipts show item prices, the customer delivery fee and its paid status, any amount paid, and the remaining COD—not the surcharge breakdown.
- **Payment states:** *Payment Pending* and *Payment Done* are reciprocal; ticking Done stamps the date, unticking clears it. *Courier Remitted* is separate and stores the amount the courier actually transferred (default = COD − courier fee).
- **Amount received:** advance, plus (if remitted) remittance + the courier fee the courier deducted, or the full total for orders paid directly.
- **Net profit per order** = amount received − (product cost × qty + courier fee + bag cost + allocated marketing).
- **Ad budget:** Set the available ad budget in *Expenses & Ads*. Record ad-cost payouts in *Profit & Shareholder Payouts*; each payout reduces the budget and remains in ad-spend history for marketing-cost allocation. Product, packaging, and customer delivery-fee payouts are recorded as history only because order revenue and costs are already reflected in profit. Ad budget is not cleared by shareholder payouts.
- **Company expenses:** Date, reason and amount are recorded. Expenses reduce the profit pool before shares are calculated. The spendable company balance is limited so a new expense cannot reduce any shareholder's recalculated share below payouts already recorded.
- **Returned / RTO orders:** advance is kept, product cost is not charged (stock returns), courier fee and bag are a loss, no marketing is allocated.
- **Marketing:** total ad spend ÷ non-returned orders, or per-day spend ÷ that day's orders (choose in *Expenses & Ads*).
- **Distributable pool** = profit of *settled* orders (Payment Done or Returned) − all logged company expenses. Split by configurable shares (default Daniyal 40 / Muneeb 40 / Good 20). Earned − Paid = Remaining Owed. **Record payout / Settle** logs a payout and pushes it to Excel.
- **CRM:** phone numbers are normalised to `923XXXXXXXXX` (handles `0300…`, `+92300…`, `92300…`, `0092…`, `p:+92…`). Re-uploading updates the contact's extra fields and keeps notes/tags. Discarded numbers are never re-added by uploads until restored.

## 5. Printing and Calling CRM

- Receipts and waybills: *Receipt ▾* on each order → Print / PNG / PDF / Copy. Choose 80 mm thermal or A4, the printer, and **silent printing** in Settings.
- The Calling CRM imports contacts, opens the system calling app from a contact's phone number, keeps call notes and tags, and converts contacts into orders.

## 6. Build the Windows installer

Run on a Windows machine (native modules must be built for Windows):

```powershell
npm run dist
```

The installer is written to `release/We Sell Irons Setup 1.0.0.exe` (NSIS, per-user install, desktop shortcut). To add an app icon, put `icon.ico` (256×256) in a `build/` folder before running the command. The SQLite file lives in `%APPDATA%\we-sell-irons\wesellirons.db` — back it up occasionally.

## 7. Project layout

```
src/
  main/        index.ts (window) · db.ts (SQLite schema + queries) · ipc.ts · print.ts
    sync/      auth.ts (MSAL) · graph.ts (Graph Excel client) · engine.ts (queue, push, pull, status)
  preload/     index.ts (whitelisted IPC bridge)
  renderer/    src/App.tsx · pages/ (Orders, OrderForm, CRM, Catalog, Expenses, Profit, Settings) · components/ · lib/
  shared/      types · calc (profit engine) · phone · mapping (Excel row ↔ order)
```

SQLite tables: `products`, `orders`, `expenses`, `ad_spend`, `shareholder_payouts`, `crm_contacts` (`extra` JSON, `tags` JSON, `status` active/discarded), `crm_notes`, `settings`, `sync_queue`, `sync_state`.

## 8. Known limits

- Live OneDrive sync could not be tested here because it needs your Microsoft sign-in. The Graph calls follow Microsoft's documented workbook API; if your account returns an error, it appears in the sidebar status and in Settings, and nothing is lost (items stay queued).
- Back up your Excel workbook once before the first sync.
