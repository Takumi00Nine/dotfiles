import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Codex, Limit } from '../types'

const limits = atom({ plugin: 'usage-bars', key: 'limits' } as const, [], {
  shape: 'limits-1',
})
const codex = atom({ plugin: 'usage-bars', key: 'codex' } as const, null, {
  shape: 'codex-1',
})

const ROWS = [
  { kind: 'five_hour', name: '5時間' },
  { kind: 'seven_day', name: '週間' },
]

// 文字のマス単位。列は画面が狭いと縮む。
const LABEL_WIDTH = 8
const COLUMN_WIDTH = 38
const BAR_HEIGHT = 0.6

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** 「↻ 20:40」。今日でなければ「↻ 明日5:00」「↻ 12/27 5:00」。 */
function resetText(resetsAt: string | undefined, now: number, offset: number) {
  if (!resetsAt) return ''
  const at = Date.parse(resetsAt)
  if (Number.isNaN(at)) return ''
  if (at <= now) return 'リセット済み'

  // 時差を足してから UTC として読むと、その土地の日付と時刻になる。
  const local = new Date(at + offset * HOUR)
  const dayOf = (ms: number) => Math.floor((ms + offset * HOUR) / (24 * HOUR))
  const days = dayOf(at) - dayOf(now)
  const time = `${local.getUTCHours()}:${String(local.getUTCMinutes()).padStart(2, '0')}`
  if (days === 0) return `↻ ${time}`
  if (days === 1) return `↻ 明日${time}`

  return `↻ ${local.getUTCMonth() + 1}/${local.getUTCDate()} ${time}`
}

/** usage-fetch の保存ファイルを Claude と同じ形にそろえる。 */
function parseCodex(text: string, now: number, staleMs: number): Codex {
  const data = JSON.parse(text)
  const found: Limit[] = []
  for (const { kind } of ROWS) {
    const used = data[kind]?.used_percent
    const epoch = data[kind]?.resets_at_epoch
    if (typeof used !== 'number') continue
    found.push({
      kind,
      percentUsed: used,
      ...(typeof epoch === 'number' && {
        resetsAt: new Date(epoch * 1000).toISOString(),
      }),
    })
  }

  return { limits: found, isStale: !(now - data.fetched_at * 1000 <= staleMs) }
}

async function refreshCodex($: EngineInterface, path: string, staleMs: number) {
  let next: Codex = { limits: [], isStale: false }
  try {
    const home = (await $.env.get('HOME')) ?? ''
    const text = await $.fs.read(path.replace(/^~(?=\/)/, home))
    next = parseCodex(text, await $.clock.now(), staleMs)
  } catch {
    // 読めないことは表示で伝える（limits が空）。
  }
  await update($, codex, () => next)
}

export const register: Register = (on, options) => {
  const warnBelow = Number(options.warnBelow)
  const dangerBelow = Number(options.dangerBelow)
  const offset = Number(options.utcOffsetHours)
  const codexCache = String(options.codexCache ?? '')
  const staleMs = Number(options.staleMinutes) * MINUTE

  on('session.start', async ($, e, next) => {
    const { rateLimits } = await $.session.usage()
    if (rateLimits.length > 0) await update($, limits, () => rateLimits)
    if (codexCache !== '') {
      await refreshCodex($, codexCache, staleMs)
      $.clock.every(MINUTE, () => refreshCodex($, codexCache, staleMs))
    }

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.rateLimits.length > 0) await update($, limits, () => e.rateLimits)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const claudeLimits = await read($, limits)
    const codexNow = await read($, codex)
    const now = await $.clock.now()
    const isTerminal = e.surface === 'terminal'

    const columns = [
      { id: 'claude', title: 'Claude', known: claudeLimits, empty: '次の返事のあとに表示' },
      ...(codexCache !== '' && codexNow !== null
        ? [
            {
              id: 'codex',
              title: codexNow.isStale ? 'Codex（古い値）' : 'Codex',
              known: codexNow.limits,
              empty: '使用率を読めません',
            },
          ]
        : []),
    ]

    const meter = (limit: Limit) => {
      const left = Math.max(0, Math.min(100, Math.round(100 - limit.percentUsed)))
      const color =
        left <= dangerBelow ? 'error' : left <= warnBelow ? 'warning' : 'success'

      return (
        <Box gap={1} alignItems="center">
          <Box
            width={12}
            flexShrink={0}
            height={isTerminal ? 1 : BAR_HEIGHT}
            backgroundColor={isTerminal ? 'userMessageBackground' : 'promptBorder'}
          >
            <Box width={`${left}%`} height="100%" backgroundColor={color} />
          </Box>
          <Box width={5} flexShrink={0} justifyContent="flex-end">
            <Text bold color={left <= warnBelow ? color : undefined}>
              {left}%
            </Text>
          </Box>
          <Text dimColor wrap="truncate-end">
            {resetText(limit.resetsAt, now, offset)}
          </Text>
        </Box>
      )
    }

    // 見出しと棒を列ごとに1つの箱へ入れる＝左端が必ずそろう。
    return (
      <Box>
        <Box flexDirection="column" width={LABEL_WIDTH} flexShrink={0}>
          <Text dimColor>残り</Text>
          {ROWS.map(({ name }) => (
            <Text>{name}</Text>
          ))}
        </Box>
        {columns.map(({ id, title, known, empty }) => (
          <Box
            key={id}
            flexDirection="column"
            width={COLUMN_WIDTH}
            minWidth={0}
            flexShrink={1}
          >
            <Text bold>{title}</Text>
            {ROWS.map(({ kind }, row) => {
              const limit = known.find(one => one.kind === kind)
              const note = known.length > 0 ? '制限なし' : row === 0 ? empty : ' '

              return (
                <Box key={`${id}-${kind}`}>
                  {limit ? meter(limit) : <Text dimColor>{note}</Text>}
                </Box>
              )
            })}
          </Box>
        ))}
      </Box>
    )
  })
}
