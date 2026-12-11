export type Limit = { kind: string; percentUsed: number; resetsAt?: string }
export type Sample = { t: number; p: number }

declare module 'claude-code' {
  interface PluginState {
    'quota-band': {
      limits: Limit[]
      limitsAt: number
      warned: string[]
      samples: Record<string, Sample[]>
    }
  }
}
