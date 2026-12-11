import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit, Sample } from '../types'

const limits = atom({ plugin: 'quota-band', key: 'limits' } as const, [] as Limit[])
const limitsAt = atom({ plugin: 'quota-band', key: 'limitsAt' } as const, 0)
const warned = atom({ plugin: 'quota-band', key: 'warned' } as const, [] as string[])
const samples = atom(
  { plugin: 'quota-band', key: 'samples' } as const,
  {} as Record<string, Sample[]>,
)

// Shared by every session, so a quiet session shows what a busy one measured.
const SHARED_KEY = 'latest'
const SYNC_MS = 15 * 1000

const LABEL: Record<string, string> = { five_hour: '5h', seven_day: '7d' }
const THRESHOLDS = [95, 80]
const BAR_WIDTH = 10
const TRACK = '#3a3a3a'

const RATE_WINDOW_MS = 60 * 60 * 1000
const MIN_SPAN_MS = 5 * 60 * 1000
const WARN_AHEAD_MS = 30 * 60 * 1000

const colorOf = (p: number) => (p >= 85 ? 'red' : p >= 60 ? 'yellow' : 'green')

const bar = (p: number) => {
  const n = Math.max(0, Math.min(BAR_WIDTH, Math.round(p / 10)))
  return { used: '█'.repeat(n), rest: '█'.repeat(BAR_WIDTH - n) }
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

type Shared = { at: number; limits: Limit[] }

const isShared = (v: unknown): v is Shared =>
  typeof v === 'object' && v !== null && Array.isArray((v as Shared).limits) &&
  typeof (v as Shared).at === 'number'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const sync = async () => {
      const shared = await $.store.get(SHARED_KEY)
      if (isShared(shared) && shared.at > (await read($, limitsAt))) {
        await update($, limits, () => pick(shared.limits))
        await update($, limitsAt, () => shared.at)
      }
    }
    await sync()
    $.clock.every(SYNC_MS, sync)

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const list = pick(e.rateLimits)
    if (list.length === 0) return next(e)
    const now = await $.clock.now()
    await update($, limits, () => list)
    await update($, limitsAt, () => now)
    await $.store.set(SHARED_KEY, { at: now, limits: list })

    const history = await update($, samples, old => {
      const out: Record<string, Sample[]> = {}
      for (const l of list) {
        const id = windowId(l)
        out[id] = [...((old ?? {})[id] ?? []), { t: now, p: l.percentUsed }]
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
      <Box flexDirection="row" flexWrap="wrap" borderStyle="round" borderDimColor paddingX={1} columnGap={2}>
        {list.map((l, i) => {
          const b = bar(l.percentUsed)
          const full = projectFull(l, history[windowId(l)], now)
          return (
            <Text key={l.kind} wrap="truncate-end">
              {i > 0 && <Text dimColor>│  </Text>}
              <Text dimColor>{LABEL[l.kind]} </Text>
              <Text mono color={colorOf(l.percentUsed)}>{b.used}</Text>
              <Text mono color={TRACK}>{b.rest}</Text>
              <Text color={colorOf(l.percentUsed)} bold> {Math.round(l.percentUsed)}%</Text>
              <Text dimColor>{resetText(l.resetsAt, l.kind)}</Text>
              {full !== null && (
                <Text color="red">
                  {' · '}เต็มราว {clock(new Date(full), l.kind !== 'five_hour')}
                </Text>
              )}
            </Text>
          )
        })}
      </Box>
    )
  })
}
