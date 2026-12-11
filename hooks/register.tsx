import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit, Sample } from '../types'

const limits = atom({ plugin: 'quota-band', key: 'limits' } as const, [] as Limit[])
const warned = atom({ plugin: 'quota-band', key: 'warned' } as const, [] as string[])
const samples = atom(
  { plugin: 'quota-band', key: 'samples' } as const,
  {} as Record<string, Sample[]>,
)

const THRESHOLDS = [95, 80]
const LABEL: Record<string, string> = { five_hour: '5h', seven_day: '7d' }

// Rate is measured over this much recent history, from at least this span.
const RATE_WINDOW_MS = 60 * 60 * 1000
const MIN_SPAN_MS = 5 * 60 * 1000
// Warn when the projection says the limit is this close.
const WARN_AHEAD_MS = 30 * 60 * 1000

const colorOf = (p: number) => (p >= 85 ? 'red' : p >= 60 ? 'yellow' : 'green')

const bar = (p: number) => {
  const n = Math.max(0, Math.min(10, Math.round(p / 10)))
  return '█'.repeat(n) + '░'.repeat(10 - n)
}

const clock = (d: Date, withDate: boolean) => {
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return withDate ? `${d.getDate()}/${d.getMonth() + 1} ${hh}:${mm}` : `${hh}:${mm}`
}

const resetText = (iso: string | undefined, kind: string) =>
  iso ? ` · reset ${clock(new Date(iso), kind !== 'five_hour')}` : ''

const windowId = (l: Limit) => `${l.kind}:${l.resetsAt ?? ''}`

const pick = (list: Limit[]): Limit[] =>
  list.filter(l => LABEL[l.kind]).map(l => ({ ...l }))

// When the limit is projected to hit 100% at the recent rate, if before reset.
const projectFull = (l: Limit, history: Sample[] | undefined, now: number) => {
  if (!history || history.length < 2 || l.percentUsed >= 100) return null
  const recent = history.filter(s => now - s.t <= RATE_WINDOW_MS)
  if (recent.length < 2) return null
  const first = recent[0]
  const last = recent[recent.length - 1]
  const span = last.t - first.t
  const gained = last.p - first.p
  if (span < MIN_SPAN_MS || gained <= 0) return null
  const at = now + ((100 - l.percentUsed) / gained) * span
  const resetAt = l.resetsAt ? Date.parse(l.resetsAt) : Infinity
  return at < resetAt ? at : null
}

export const register: Register = on => {
  on('session.measure', async ($, e, next) => {
    const list = pick(e.rateLimits)
    const now = await $.clock.now()
    await update($, limits, () => list)

    const history = await update($, samples, old => {
      const out: Record<string, Sample[]> = {}
      for (const l of list) {
        const id = windowId(l)
        const prev = (old ?? {})[id] ?? []
        out[id] = [...prev, { t: now, p: l.percentUsed }]
          .filter(s => now - s.t <= RATE_WINDOW_MS * 2)
          .slice(-60)
      }
      return out
    })

    const done = await read($, warned)
    const fresh: string[] = []
    for (const l of list) {
      const hit = THRESHOLDS.find(t => l.percentUsed >= t)
      if (hit !== undefined && !done.includes(`${windowId(l)}:${hit}`)) {
        fresh.push(`${windowId(l)}:${hit}`)
        $.ui.toast(
          `⚠ Quota ${LABEL[l.kind]} ใช้ไป ${Math.round(l.percentUsed)}%${resetText(l.resetsAt, l.kind)}`,
        )
      }

      const full = projectFull(l, history[windowId(l)], now)
      const etaId = `${windowId(l)}:eta`
      if (full !== null && full - now <= WARN_AHEAD_MS && !done.includes(etaId)) {
        fresh.push(etaId)
        $.ui.toast(
          `⚠ Quota ${LABEL[l.kind]} ใช้เร็ว จะเต็มราว ${clock(new Date(full), false)} (ก่อน reset)`,
        )
      }
    }
    if (fresh.length > 0) {
      await update($, warned, old => [...(old ?? []), ...fresh].slice(-40))
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    let list = await read($, limits)
    if (list.length === 0) {
      list = pick((await $.session.usage()).rateLimits)
    }
    if (e.props.hasSurvey || list.length === 0) return next(e)

    const history = await read($, samples)
    const now = await $.clock.now()
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="row" gap={3}>
        {list.map(l => {
          const full = projectFull(l, history[windowId(l)], now)
          return (
            <Text key={l.kind}>
              <Text dimColor>{LABEL[l.kind]} </Text>
              <Text color={colorOf(l.percentUsed)}>
                {bar(l.percentUsed)} {Math.round(l.percentUsed)}%
              </Text>
              <Text dimColor>{resetText(l.resetsAt, l.kind)}</Text>
              {full !== null && (
                <Text color="red">
                  {' '}· เต็มราว {clock(new Date(full), l.kind !== 'five_hour')}
                </Text>
              )}
            </Text>
          )
        })}
      </Box>
    )
  })
}
