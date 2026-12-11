import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit } from '../types'

const limits = atom({ plugin: 'quota-band', key: 'limits' } as const, [] as Limit[])
const limitsAt = atom({ plugin: 'quota-band', key: 'limitsAt' } as const, 0)
const warned = atom({ plugin: 'quota-band', key: 'warned' } as const, [] as string[])

// Shared by every session, so a quiet session shows what a busy one measured.
const SHARED_KEY = 'latest'
const SYNC_MS = 15 * 1000

const LABEL: Record<string, string> = { five_hour: '5h', seven_day: '7d' }
const BAR_WIDTH = 10
const TRACK = '#3a3a3a'

type Config = {
  style: 'hud' | 'text'
  show: 'both' | '5h' | '7d'
  layout: 'auto' | 'row' | 'stacked'
  toasts: boolean
  warnAt: number[]
  yellowAt: number
  redAt: number
}

const DEFAULTS: Config = {
  style: 'hud',
  show: 'both',
  layout: 'auto',
  toasts: true,
  warnAt: [95, 80],
  yellowAt: 60,
  redAt: 85,
}

const pickOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T =>
  allowed.includes(v as T) ? (v as T) : d

// Read the person's settings; anything out of range falls back to the default.
const readConfig = (o: Readonly<Record<string, unknown>> | undefined): Config => {
  const opt = o ?? {}
  const pct = (v: unknown) => typeof v === 'number' && v > 0 && v <= 100
  const warnAt = typeof opt.warnAt === 'string'
    ? opt.warnAt.split(',').map(x => Number(x.trim())).filter(pct)
    : []
  let yellowAt = pct(opt.yellowAt) ? (opt.yellowAt as number) : DEFAULTS.yellowAt
  let redAt = pct(opt.redAt) ? (opt.redAt as number) : DEFAULTS.redAt
  if (yellowAt >= redAt) {
    yellowAt = DEFAULTS.yellowAt
    redAt = DEFAULTS.redAt
  }
  return {
    style: pickOf(opt.style, ['hud', 'text'] as const, DEFAULTS.style),
    show: pickOf(opt.show, ['both', '5h', '7d'] as const, DEFAULTS.show),
    layout: pickOf(opt.layout, ['auto', 'row', 'stacked'] as const, DEFAULTS.layout),
    toasts: typeof opt.toasts === 'boolean' ? opt.toasts : DEFAULTS.toasts,
    warnAt: warnAt.length > 0 ? [...new Set(warnAt)].sort((a, b) => b - a) : DEFAULTS.warnAt,
    yellowAt,
    redAt,
  }
}

let cfg: Config = DEFAULTS

const colorOf = (p: number) => (p >= cfg.redAt ? 'red' : p >= cfg.yellowAt ? 'yellow' : 'green')

const bar = (p: number) => {
  const n = Math.max(0, Math.min(BAR_WIDTH, Math.round(p / 10)))
  return { used: '█'.repeat(n), rest: '█'.repeat(BAR_WIDTH - n) }
}

// ---- SVG HUD bars (desktop) ----

const HEX = { green: '#3ee08f', yellow: '#f5c542', red: '#ff5a5f' } as const
const hexOf = (p: number) => HEX[colorOf(p) as keyof typeof HEX]

const BAR_W = 220
const BAR_W_MIN = 120
const BAR_H = 30

const pts = (list: [number, number][]) => list.map(([x, y]) => `${x},${y}`).join(' ')

// A bar with cut ends: outer frame from y0 to y1, pointed at both sides.
const hexBar = (x0: number, x1: number, y0: number, y1: number, cut: number) => {
  const mid = (y0 + y1) / 2
  return pts([[x0 + cut, y0], [x1 - cut, y0], [x1, mid], [x1 - cut, y1], [x0 + cut, y1], [x0, mid]])
}

const glow = (id: string, blur: number) =>
  `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%">` +
  `<feGaussianBlur stdDeviation="${blur}" result="b"/>` +
  `<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`

const frame = (W: number) =>
  `<polygon points="${hexBar(1.5, W - 1.5, 6, BAR_H - 6, 9)}" fill="#22272b" stroke="#5b636b" stroke-width="1.5"/>` +
  `<polygon points="${hexBar(6, W - 6, 9.5, BAR_H - 9.5, 6)}" fill="#171b1e" stroke="#2f363b" stroke-width="1"/>`

const svgDoc = (W: number, body: string, defs: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${BAR_H}" viewBox="0 0 ${W} ${BAR_H}">` +
  `<defs>${defs}</defs>${body}</svg>`

// 5h: one continuous glowing fill, accent dashes above and below the frame.
const solidBar = (p: number, W: number) => {
  const c = hexOf(p)
  const inner = hexBar(6, W - 6, 9.5, BAR_H - 9.5, 6)
  const span = W - 12
  const w = Math.max(0, Math.min(span, (Math.min(100, p) / 100) * span))
  const fill =
    w > 0
      ? `<g clip-path="url(#in)" filter="url(#g)">` +
        `<rect x="6" y="9.5" width="${Math.max(w, 10).toFixed(1)}" height="${BAR_H - 19}" fill="url(#lg)"/></g>`
      : ''
  const accents =
    `<polygon points="${pts([[W * 0.58, 0.5], [W * 0.76, 0.5], [W * 0.74, 4], [W * 0.6, 4]])}" fill="${c}" filter="url(#g)" opacity="0.9"/>` +
    `<polygon points="${pts([[W * 0.24, BAR_H - 4], [W * 0.39, BAR_H - 4], [W * 0.41, BAR_H - 0.5], [W * 0.22, BAR_H - 0.5]])}" fill="${c}" filter="url(#g)" opacity="0.9"/>`
  const defs =
    glow('g', 2) +
    `<clipPath id="in"><polygon points="${inner}"/></clipPath>` +
    `<linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="${c}" stop-opacity="0.95"/>` +
    `<stop offset="1" stop-color="${c}" stop-opacity="0.75"/></linearGradient>`
  return svgDoc(W, frame(W) + fill + accents, defs)
}

// 7d: ten slanted cells, lit up to the used share; small dash marks as trim.
const segmentBar = (p: number, W: number) => {
  const c = hexOf(p)
  const n = 10
  const lit = Math.max(0, Math.min(n, Math.round(p / 10)))
  const x0 = 11
  const x1 = W - 11
  const gap = 3
  const cw = (x1 - x0 - gap * (n - 1)) / n
  const y0 = 10.5
  const y1 = BAR_H - 10.5
  const slant = 3
  let cells = ''
  for (let i = 0; i < n; i++) {
    const a = x0 + i * (cw + gap)
    const shape = pts([[a + slant, y0], [a + cw + slant, y0], [a + cw - slant, y1], [a - slant, y1]])
    cells += i < lit
      ? `<polygon points="${shape}" fill="${c}" opacity="${(0.75 + 0.25 * ((i + 1) / lit)).toFixed(2)}" filter="url(#g)"/>`
      : `<polygon points="${shape}" fill="#232a2e" stroke="#343c41" stroke-width="0.8"/>`
  }
  const dashes = (x: number, y: number) =>
    [0, 5, 10].map(d => `<polygon points="${pts([[x + d + 1.5, y], [x + d + 4, y], [x + d + 2.5, y + 2.5], [x + d, y + 2.5]])}" fill="${c}" opacity="0.8"/>`).join('')
  const trim =
    `<polyline points="${pts([[W - 70, 5.5], [W - 64, 1.5], [W - 22, 1.5]])}" fill="none" stroke="#5b636b" stroke-width="1.2"/>` +
    dashes(W - 44, 2.2) + dashes(W * 0.45, BAR_H - 4.5)
  return svgDoc(W, frame(W) + cells + trim, glow('g', 1.6))
}

const ICON_STOPWATCH =
  '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9aa1a8" stroke-width="2" stroke-linecap="round">' +
  '<circle cx="12" cy="14" r="7.5"/><path d="M12 14V10.5M10 2.5h4M12 2.5v4M18.5 6.5l1.5-1.5"/></svg>'

const ICON_CALENDAR =
  '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9aa1a8" stroke-width="2" stroke-linecap="round">' +
  '<rect x="3" y="5" width="15" height="15" rx="2"/><path d="M3 10h15M7.5 3v4M13.5 3v4"/>' +
  '<path d="M16 15.5a4 4 0 0 1 6.5-1M22.5 12v2.5H20M22 19a4 4 0 0 1-6.5 1M15.5 22.5V20H18"/></svg>'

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

type Shared = { at: number; limits: Limit[] }

const isShared = (v: unknown): v is Shared =>
  typeof v === 'object' && v !== null && Array.isArray((v as Shared).limits) &&
  typeof (v as Shared).at === 'number'

export const register: Register = (on, options) => {
  cfg = readConfig(options)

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

    const done = await read($, warned)
    const fresh: string[] = []
    for (const l of list) {
      const hit = cfg.warnAt.find(t => l.percentUsed >= t)
      if (cfg.toasts && hit !== undefined && !done.includes(`${windowId(l)}:${hit}`)) {
        fresh.push(`${windowId(l)}:${hit}`)
        $.ui.toast(
          `⚠ Quota ${LABEL[l.kind]} ใช้ไป ${Math.round(l.percentUsed)}%${resetText(l.resetsAt, l.kind)}`,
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
    const wanted = cfg.show === 'both' ? null : cfg.show === '5h' ? 'five_hour' : 'seven_day'
    if (wanted) list = list.filter(l => l.kind === wanted)
    if (e.props.hasSurvey || list.length === 0) return next(e)

    const els = $.ui.resolve(e)
    const { Box, Text } = els

    if (cfg.style === 'hud' && 'Svg' in els) {
      const { Svg } = els
      // Cells one meter takes at full size (icon, label, bar, %, reset), and both side by side.
      const cols = e.props.bodyColumns
      const isWide =
        cfg.layout === 'row' || (cfg.layout === 'auto' && (cols >= 128 || list.length === 1))
      const barW = isWide ? BAR_W : Math.max(BAR_W_MIN, Math.min(BAR_W, Math.floor((cols - 34) * 7)))
      const meter = (l: Limit) => (
        <Box key={l.kind} flexDirection="row" alignItems="center" columnGap={1}>
          <Svg
            source={l.kind === 'five_hour' ? ICON_STOPWATCH : ICON_CALENDAR}
            alt={l.kind === 'five_hour' ? '5 hour window' : '7 day window'}
            width={18}
            height={18}
          />
          <Box width={3}>
            <Text>{LABEL[l.kind]}</Text>
          </Box>
          <Svg
            source={l.kind === 'five_hour' ? solidBar(l.percentUsed, barW) : segmentBar(l.percentUsed, barW)}
            alt={`${LABEL[l.kind]} quota ${Math.round(l.percentUsed)}% used`}
            width={barW}
            height={BAR_H}
          />
          <Box width={5}>
            <Text color={hexOf(l.percentUsed)} bold>{Math.round(l.percentUsed)}%</Text>
          </Box>
          <Text dimColor wrap="truncate-end">{resetText(l.resetsAt, l.kind).replace(/^ /, '')}</Text>
        </Box>
      )
      return isWide ? (
        <Box flexDirection="row" alignItems="center" paddingX={1} columnGap={3}>
          {list.map((l, i) => (
            <Box key={l.kind} flexDirection="row" alignItems="center" columnGap={3}>
              {i > 0 && <Text dimColor>│</Text>}
              {meter(l)}
            </Box>
          ))}
        </Box>
      ) : (
        <Box flexDirection="column" paddingX={1}>
          {list.map(meter)}
        </Box>
      )
    }

    return (
      <Box flexDirection={cfg.layout === 'stacked' ? 'column' : 'row'} flexWrap={cfg.layout === 'row' ? 'nowrap' : 'wrap'} borderStyle="round" borderDimColor paddingX={1} columnGap={2}>
        {list.map((l, i) => {
          const b = bar(l.percentUsed)
          return (
            <Text key={l.kind} wrap="truncate-end">
              {i > 0 && <Text dimColor>│  </Text>}
              <Text dimColor>{LABEL[l.kind]} </Text>
              <Text mono color={colorOf(l.percentUsed)}>{b.used}</Text>
              <Text mono color={TRACK}>{b.rest}</Text>
              <Text color={colorOf(l.percentUsed)} bold> {Math.round(l.percentUsed)}%</Text>
              <Text dimColor>{resetText(l.resetsAt, l.kind)}</Text>
            </Text>
          )
        })}
      </Box>
    )
  })
}
