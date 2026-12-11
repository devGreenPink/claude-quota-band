import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit, QuotaSettings } from '../types'

const limits = atom({ plugin: 'quota-band', key: 'limits' } as const, [] as Limit[])
const limitsAt = atom({ plugin: 'quota-band', key: 'limitsAt' } as const, 0)
const warned = atom({ plugin: 'quota-band', key: 'warned' } as const, [] as string[])

// Shared by every session, so a quiet session shows what a busy one measured.
const SHARED_KEY = 'latest'
const SYNC_MS = 15 * 1000

const LABEL: Record<string, string> = { five_hour: '5h', seven_day: '7d' }
const BAR_WIDTH = 10
const TRACK = '#3a3a3a'

type Config = QuotaSettings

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
  const raw = Array.isArray(opt.warnAt)
    ? opt.warnAt
    : typeof opt.warnAt === 'string' ? opt.warnAt.split(',') : []
  const warnAt = raw.map(x => Number(String(x).trim())).filter(pct)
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

const settings = atom({ plugin: 'quota-band', key: 'prefs' } as const, DEFAULTS)
const settingsError = atom({ plugin: 'quota-band', key: 'prefsError' } as const, '')
const SETTINGS_KEY = 'settings'
const PANE = 'quota-band-settings'

const colorOf = (p: number) => (p >= cfg.redAt ? 'red' : p >= cfg.yellowAt ? 'yellow' : 'green')

const bar = (p: number) => {
  const n = Math.max(0, Math.min(BAR_WIDTH, Math.round(p / 10)))
  return { used: '█'.repeat(n), rest: '█'.repeat(BAR_WIDTH - n) }
}

// ---- SVG HUD bars (desktop) ----

const HEX = { green: '#3ee08f', yellow: '#f5c542', red: '#ff5a5f' } as const
const hexOf = (p: number) => HEX[colorOf(p) as keyof typeof HEX]

const BAR_W = 160
const BAR_W_MIN = 70
const BAR_H = 26

const pts = (list: [number, number][]) =>
  list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

const glow = (id: string, blur: number) =>
  `<filter id="${id}" x="-50%" y="-80%" width="200%" height="260%">` +
  `<feGaussianBlur stdDeviation="${blur}" result="b"/>` +
  `<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`

// A parallelogram leaning right, `skew` px across its height.
const lean = (x0: number, x1: number, y0: number, y1: number, skew: number) =>
  pts([[x0 + skew, y0], [x1, y0], [x1 - skew, y1], [x0, y1]])

const SKEW = 7
const TOP = 5
const BOTTOM = BAR_H - 5
const STRIPE = 3
const STRIPE_GAP = 2.2

// Both windows draw the same bar: a slanted frame of thin slanted stripes, lit
// from the left up to the used share, with thin rails above and below.
const stripeBar = (p: number, W: number) => {
  const c = hexOf(p)
  const x0 = 6
  const x1 = W - 6
  const y0 = TOP + 3
  const y1 = BOTTOM - 3
  const n = Math.max(8, Math.floor((x1 - x0 - SKEW) / (STRIPE + STRIPE_GAP)))
  const lit = Math.max(0, Math.min(n, Math.round((Math.min(100, p) / 100) * n)))
  const lean3 = (y1 - y0) * (SKEW / (BOTTOM - TOP))
  let stripes = ''
  for (let i = 0; i < n; i++) {
    const a = x0 + 2 + i * (STRIPE + STRIPE_GAP)
    const shape = pts([[a + lean3, y0], [a + lean3 + STRIPE, y0], [a + STRIPE, y1], [a, y1]])
    stripes += i < lit
      ? `<polygon points="${shape}" fill="url(#lit)"/>`
      : `<polygon points="${shape}" fill="#2a3539" opacity="0.9"/>`
  }
  const litEnd = x0 + 2 + lit * (STRIPE + STRIPE_GAP)
  const rail = 'stroke="#56616a" stroke-width="1.1" fill="none"'
  const ticks = (x: number, y: number, k: number, color: string) =>
    Array.from({ length: k }, (_, i) =>
      `<line x1="${x + i * 3 + 1.5}" y1="${y - 1.2}" x2="${x + i * 3}" y2="${y + 1.2}" stroke="${color}" stroke-width="0.9"/>`,
    ).join('')
  const rails =
    // top: a short rail on the left, a long one on the right with tick marks
    `<polyline points="${pts([[W * 0.17, 1.5], [W * 0.29, 1.5], [W * 0.31, TOP]])}" ${rail}/>` +
    ticks(W * 0.6, 1.5, 4, '#56616a') +
    `<polyline points="${pts([[W * 0.68, 1.5], [W * 0.92, 1.5], [W * 0.94, TOP]])}" ${rail}/>` +
    // bottom: a glowing rail under the lit part, then ticks, and a short grey rail on the right
    (lit > 0
      ? `<line x1="${Math.max(x0 + 4, W * 0.08)}" y1="${BAR_H - 1.5}" x2="${Math.min(litEnd, W * 0.32).toFixed(1)}" y2="${BAR_H - 1.5}" stroke="${c}" stroke-width="1.6" filter="url(#g)"/>`
      : '') +
    ticks(W * 0.34, BAR_H - 1.5, 4, '#56616a') +
    `<polyline points="${pts([[W * 0.66, BOTTOM], [W * 0.68, BAR_H - 1.5], [W * 0.8, BAR_H - 1.5]])}" ${rail}/>`
  const haze =
    lit > 0
      ? `<ellipse cx="${(x0 + litEnd) / 2}" cy="${BOTTOM}" rx="${Math.max(10, (litEnd - x0) / 2)}" ry="3" fill="${c}" opacity="0.35" filter="url(#h)"/>`
      : ''
  const defs =
    glow('g', 1.4) +
    `<filter id="h" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="3"/></filter>` +
    `<linearGradient id="lit" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/>` +
    `<stop offset="0.35" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.8"/></linearGradient>`
  const body =
    haze +
    `<polygon points="${lean(1.5, W - 1.5, TOP, BOTTOM, SKEW)}" fill="#13181a" stroke="#4d5960" stroke-width="1.2"/>` +
    `<polygon points="${lean(3.5, W - 3.5, TOP + 1.5, BOTTOM - 1.5, SKEW - 0.5)}" fill="none" stroke="#2a3337" stroke-width="0.8"/>` +
    `<g filter="url(#g)">${stripes}</g>` +
    rails
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${BAR_H}" viewBox="0 0 ${W} ${BAR_H}">` +
    `<defs>${defs}</defs>${body}</svg>`
  )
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

export const register: Register = on => {

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'quota-settings',
      description: 'Open the quota band settings',
    })
    const saved = await $.store.get(SETTINGS_KEY)
    if (saved && typeof saved === 'object') {
      await update($, settings, () => readConfig(saved as Record<string, unknown>))
    }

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

    cfg = await read($, settings)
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
    cfg = await read($, settings)
    const wanted = cfg.show === 'both' ? null : cfg.show === '5h' ? 'five_hour' : 'seven_day'
    if (wanted) list = list.filter(l => l.kind === wanted)
    if (e.props.hasSurvey || list.length === 0) return next(e)

    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    const gear = (
      <Button
        key="settings"
        plain
        dimColor
        label="⚙"
        onPress={() => void $.ui.open({ id: PANE, title: 'Quota band settings', closeOnEscape: true })}
      />
    )

    if (cfg.style === 'hud' && 'Svg' in els) {
      const { Svg } = els
      // Cells one meter takes at full size (icon, label, bar, %, reset), and both side by side.
      const cols = e.props.bodyColumns
      // Cells the text of one meter takes (icon, label, %, reset, gaps); the bars get the rest.
      const TEXT_COLS = 30
      const PX_PER_COL = 7
      const fixed = TEXT_COLS * list.length + 6
      const rowBar = Math.floor(((cols - fixed) * PX_PER_COL) / list.length)
      const isWide =
        cfg.layout === 'row' || (cfg.layout === 'auto' && rowBar >= BAR_W_MIN)
      const barW = isWide
        ? Math.max(BAR_W_MIN, Math.min(BAR_W, rowBar))
        : Math.max(BAR_W_MIN, Math.min(BAR_W, (cols - TEXT_COLS - 6) * PX_PER_COL))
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
            source={stripeBar(l.percentUsed, barW)}
            alt={`${LABEL[l.kind]} quota ${Math.round(l.percentUsed)}% used`}
            width={barW}
            height={BAR_H}
          />
          <Box width={5}>
            <Text color={hexOf(l.percentUsed)} bold>{Math.round(l.percentUsed)}%</Text>
          </Box>
          <Box flexShrink={0}>
            <Text dimColor>{resetText(l.resetsAt, l.kind).replace(/^ · reset /, '↻ ')}</Text>
          </Box>
        </Box>
      )
      return isWide ? (
        <Box flexDirection="row" alignItems="center" paddingX={1} columnGap={2}>
          {list.map((l, i) => (
            <Box key={l.kind} flexDirection="row" alignItems="center" columnGap={2}>
              {i > 0 && <Text dimColor>│</Text>}
              {meter(l)}
            </Box>
          ))}
          <Box flexGrow={1} />
          {gear}
        </Box>
      ) : (
        <Box flexDirection="row" alignItems="flex-start" paddingX={1} columnGap={2}>
          <Box flexDirection="column">{list.map(meter)}</Box>
          <Box flexGrow={1} />
          {gear}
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
        <Box flexGrow={1} />
        {gear}
      </Box>
    )
  })

  on('command.run', { command: 'quota-settings' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Quota band settings', closeOnEscape: true })
    return { text: 'Quota band settings opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Select, Input } = $.ui.resolve(e)
    const cur = await read($, settings)
    const error = await read($, settingsError)

    // Every change goes through here: checked, kept for this session and the next.
    const save = async (patch: Partial<QuotaSettings>) => {
      const next = { ...(await read($, settings)), ...patch }
      await update($, settings, () => next)
      await update($, settingsError, () => '')
      await $.store.set(SETTINGS_KEY, next)
    }
    const fail = (msg: string) => update($, settingsError, () => msg)
    const pct = (v: string) => {
      const n = Number(v.trim())
      return Number.isFinite(n) && n > 0 && n <= 100 ? n : null
    }

    return (
      <Box flexDirection="column" rowGap={1} paddingX={1}>
        <Select
          key="style"
          label="รูปแบบหลอด"
          value={cur.style}
          options={[
            { value: 'hud', label: 'HUD (SVG บน desktop)' },
            { value: 'text', label: 'ตัวอักษร' },
          ]}
          onSelect={v => void save({ style: v === 'text' ? 'text' : 'hud' })}
        />
        <Select
          key="show"
          label="แสดง"
          value={cur.show}
          options={[
            { value: 'both', label: 'ทั้ง 5h และ 7d' },
            { value: '5h', label: '5h อย่างเดียว' },
            { value: '7d', label: '7d อย่างเดียว' },
          ]}
          onSelect={v => void save({ show: v === '5h' || v === '7d' ? v : 'both' })}
        />
        <Select
          key="layout"
          label="การวาง"
          value={cur.layout}
          options={[
            { value: 'auto', label: 'อัตโนมัติตามความกว้าง' },
            { value: 'row', label: 'แถวเดียว' },
            { value: 'stacked', label: 'ซ้อนกัน' },
          ]}
          onSelect={v => void save({ layout: v === 'row' || v === 'stacked' ? v : 'auto' })}
        />
        <Button
          key="toasts"
          label={`Toast เตือน: ${cur.toasts ? 'เปิด' : 'ปิด'}`}
          onPress={() => save({ toasts: !cur.toasts })}
        />
        <Input
          key="warnAt"
          label="เตือนที่ (%) คั่นด้วย ,"
          value={cur.warnAt.slice().sort((a, b) => a - b).join(',')}
          submitLabel="บันทึก"
          onSubmit={v => {
            const list = v.split(',').map(pct)
            if (list.length === 0 || list.some(n => n === null)) {
              void fail('เกณฑ์เตือนต้องเป็นตัวเลข 1–100 คั่นด้วย , เช่น 80,95')
              return
            }
            void save({ warnAt: [...new Set(list as number[])].sort((a, b) => b - a) })
          }}
        />
        <Input
          key="yellowAt"
          label="สีเหลืองตั้งแต่ (%)"
          value={String(cur.yellowAt)}
          submitLabel="บันทึก"
          onSubmit={v => {
            const n = pct(v)
            if (n === null || n >= cur.redAt) {
              void fail(`สีเหลืองต้องเป็น 1–100 และต่ำกว่าสีแดง (${cur.redAt})`)
              return
            }
            void save({ yellowAt: n })
          }}
        />
        <Input
          key="redAt"
          label="สีแดงตั้งแต่ (%)"
          value={String(cur.redAt)}
          submitLabel="บันทึก"
          onSubmit={v => {
            const n = pct(v)
            if (n === null || n <= cur.yellowAt) {
              void fail(`สีแดงต้องเป็น 1–100 และสูงกว่าสีเหลือง (${cur.yellowAt})`)
              return
            }
            void save({ redAt: n })
          }}
        />
        {error !== '' && <Text color="red">{error}</Text>}
        <Button key="reset" label="คืนค่าเริ่มต้น" onPress={() => save(DEFAULTS)} />
      </Box>
    )
  })
}
