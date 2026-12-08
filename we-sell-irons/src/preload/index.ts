import { contextBridge, ipcRenderer } from 'electron'

const ALLOWED = ['auth', 'settings', 'products', 'orders', 'expenses', 'ads', 'payouts', 'crm', 'doc', 'file', 'sync']

const api = {
  invoke: (channel: string, ...args: unknown[]) => {
    if (!ALLOWED.includes(channel.split(':')[0])) throw new Error('Blocked IPC channel: ' + channel)
    return ipcRenderer.invoke(channel, ...args)
  },
  onSyncStatus: (cb: (s: unknown) => void) => {
    const fn = (_: unknown, s: unknown) => cb(s)
    ipcRenderer.on('sync:status', fn)
    return () => ipcRenderer.removeListener('sync:status', fn)
  }
}

contextBridge.exposeInMainWorld('api', api)
export type Api = typeof api
