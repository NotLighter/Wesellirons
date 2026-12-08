interface Window {
  api: {
    invoke: (channel: string, ...args: unknown[]) => Promise<any>
    onSyncStatus: (cb: (s: any) => void) => () => void
  }
}
