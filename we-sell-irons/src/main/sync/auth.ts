import { PublicClientApplication, type ICachePlugin } from '@azure/msal-node'
import { app, safeStorage, shell } from 'electron'
import fs from 'fs'
import path from 'path'

// offline_access is added automatically by MSAL so refresh tokens are issued.
export const SCOPES = ['Files.ReadWrite', 'User.Read']
const cacheFile = () => path.join(app.getPath('userData'), 'msal-cache.bin')

const cachePlugin: ICachePlugin = {
  async beforeCacheAccess(ctx) {
    try {
      const buf = fs.readFileSync(cacheFile())
      ctx.tokenCache.deserialize(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8'))
    } catch { /* no cache yet */ }
  },
  async afterCacheAccess(ctx) {
    if (!ctx.cacheHasChanged) return
    const s = ctx.tokenCache.serialize()
    fs.writeFileSync(cacheFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : Buffer.from(s))
  }
}

let pca: PublicClientApplication | null = null
let currentId = ''
function client(clientId: string) {
  if (!pca || currentId !== clientId) {
    pca = new PublicClientApplication({
      auth: { clientId, authority: 'https://login.microsoftonline.com/common' },
      cache: { cachePlugin }
    })
    currentId = clientId
  }
  return pca
}

/** Opens the system browser for Microsoft sign-in; MSAL listens on a loopback http://localhost port. */
export async function signIn(clientId: string): Promise<string | null> {
  const res = await client(clientId).acquireTokenInteractive({
    scopes: SCOPES,
    openBrowser: async (url) => { await shell.openExternal(url) },
    successTemplate: '<html><body style="font-family:sans-serif;padding:40px"><h2>Signed in</h2><p>You can close this tab and return to We Sell Irons.</p></body></html>',
    errorTemplate: '<html><body style="font-family:sans-serif;padding:40px"><h2>Sign-in failed</h2><p>{{error}}</p></body></html>'
  })
  return res?.account?.username ?? null
}

export async function getToken(clientId: string): Promise<{ token: string; account: string } | null> {
  const c = client(clientId)
  const accounts = await c.getTokenCache().getAllAccounts()
  if (!accounts.length) return null
  try {
    const r = await c.acquireTokenSilent({ scopes: SCOPES, account: accounts[0] })
    return { token: r.accessToken, account: accounts[0].username }
  } catch {
    return null
  }
}

export async function signOut(clientId: string) {
  const c = client(clientId)
  for (const a of await c.getTokenCache().getAllAccounts()) await c.getTokenCache().removeAccount(a)
}
