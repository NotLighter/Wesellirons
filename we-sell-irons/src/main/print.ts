import { BrowserWindow, clipboard, dialog } from 'electron'
import fs from 'fs'

export interface DocOpts { silent?: boolean; printer?: string; format?: 'thermal' | 'a4'; name?: string }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function render(html: string, width: number) {
  const w = new BrowserWindow({ show: false, width, height: 1000, webPreferences: { sandbox: true } })
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    await sleep(120)
    return w
  } catch (error) {
    w.close()
    throw error
  }
}
const widthPx = (f?: string) => (f === 'a4' ? 794 : 302) // 80mm ≈ 302px at 96dpi
const thermalPageHeightMicrons = (heightPx: number) => Math.max(Math.round((heightPx / 96 + 0.3) * 25400), 76200)

export async function printHtml(html: string, o: DocOpts) {
  const w = await render(html, widthPx(o.format))
  try {
    await new Promise<void>((resolve, reject) => {
      w.webContents.print(
        { silent: !!o.silent, printBackground: true, deviceName: o.printer || undefined, margins: { marginType: 'none' } },
        (ok, reason) => (ok || reason === 'cancelled' ? resolve() : reject(new Error(reason)))
      )
    })
  } finally {
    w.close()
  }
}

async function capture(html: string, o: DocOpts) {
  const w = await render(html, widthPx(o.format))
  try {
    const h: number = await w.webContents.executeJavaScript('document.documentElement.scrollHeight')
    w.setContentSize(widthPx(o.format), Math.max(h, 200))
    await sleep(200)
    return await w.webContents.capturePage()
  } finally {
    w.close()
  }
}

export async function copyPng(html: string, o: DocOpts) {
  clipboard.writeImage(await capture(html, o))
  return true
}

export async function saveDoc(html: string, o: DocOpts & { kind: 'png' | 'pdf' }) {
  const ext = o.kind
  const { filePath, canceled } = await dialog.showSaveDialog({ defaultPath: `${o.name || 'document'}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
  if (canceled || !filePath) return null
  if (ext === 'png') {
    fs.writeFileSync(filePath, (await capture(html, o)).toPNG())
  } else {
    const w = await render(html, widthPx(o.format))
    try {
      const h: number = await w.webContents.executeJavaScript('document.documentElement.scrollHeight')
      const buf = await w.webContents.printToPDF({
        printBackground: true,
        pageSize: o.format === 'a4' ? 'A4' : { width: 80000, height: thermalPageHeightMicrons(h) }
      })
      fs.writeFileSync(filePath, buf)
    } finally {
      w.close()
    }
  }
  return filePath
}

export async function listPrinters(win: BrowserWindow) {
  return (await win.webContents.getPrintersAsync()).map((p) => ({ name: p.name, isDefault: p.isDefault }))
}
