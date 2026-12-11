import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit } from '../types'

const limits = atom({ plugin: 'quota-band', key: 'limits' } as const, [] as Limit[])

const warned = atom({ plugin: 'quota-band', key: 'warned' } as const, [] as string[])

const THRESHOLDS = [95, 80]

const LABEL: Record<string, string> = { five_hour: '5h', seven_day: '7d' }

const colorOf = (p: number) => (p >= 85 ? 'red' : p >= 60 ? 'yellow' : 'green')

const bar = (p: number) => {
  const n = Math.max(0, Math.min(10, Math.round(p / 10)))
  return '█'.repeat(n) + '░'.repeat(10 - n)
}

const resetText = (iso: string | undefined, kind: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  if (kind === 'five_hour') return ` · reset ${hh}:${mm}`
  return ` · reset ${d.getDate()}/${d.getMonth() + 1} ${hh}:${mm}`
}

const pick = (list: Limit[]): Limit[] =>
  list.filter(l => LABEL[l.kind]).map(l => ({ ...l }))

export const register: Register = on => {
  on('session.measure', async ($, e, next) => {
    const list = pick(e.rateLimits)
    await update($, limits, () => list)

    const done = await read($, warned)
    const fresh: string[] = []
    for (const l of list) {
      const hit = THRESHOLDS.find(t => l.percentUsed >= t)
      if (hit === undefined) continue
      const id = `${l.kind}:${l.resetsAt ?? ''}:${hit}`
      if (done.includes(id)) continue
      fresh.push(id)
      $.ui.toast(
        `⚠ Quota ${LABEL[l.kind]} ใช้ไป ${Math.round(l.percentUsed)}%${resetText(l.resetsAt, l.kind)}`,
      )
    }
    if (fresh.length > 0) {
      await update($, warned, old => [...(old ?? []), ...fresh].slice(-20))
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    let list = await read($, limits)
    if (list.length === 0) {
      list = pick((await $.session.usage()).rateLimits)
    }
    if (e.props.hasSurvey || list.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="row" gap={3}>
        {list.map(l => (
          <Text key={l.kind}>
            <Text dimColor>{LABEL[l.kind]} </Text>
            <Text color={colorOf(l.percentUsed)}>
              {bar(l.percentUsed)} {Math.round(l.percentUsed)}%
            </Text>
            <Text dimColor>{resetText(l.resetsAt, l.kind)}</Text>
          </Text>
        ))}
      </Box>
    )
  })
}
