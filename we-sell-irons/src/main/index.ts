import { app, BrowserWindow, shell } from 'electron'
import path from 'path'
import { initDb } from './db'
import { registerIpc } from './ipc'
import { syncEngine } from './sync/engine'

const isDev = !app.isPackaged

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'We Sell Irons',
    backgroundColor: '#f8fafc',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  })
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
  if (isDev && process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(path.join(__dirname, '../renderer/index.html'))
  return win
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()

app.whenReady().then(() => {
  initDb()
  const win = createWindow()
  registerIpc(win)
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus() })
})

app.on('window-all-closed', () => { syncEngine.stop(); app.quit() })
