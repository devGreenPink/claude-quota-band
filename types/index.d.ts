export type QuotaSettings = {
  style: 'hud' | 'text'
  show: 'both' | '5h' | '7d'
  layout: 'auto' | 'row' | 'stacked'
  toasts: boolean
  warnAt: number[]
  yellowAt: number
  redAt: number
}

export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

declare module 'claude-code' {
  interface PluginState {
    'quota-band': {
      limits: Limit[]
      limitsAt: number
      warned: string[]
      prefs: QuotaSettings
      prefsError: string
    }
  }
}
