import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'usage-bars',
  component: 'AbovePrompt',
  requestId: 'band',
  surface: 'desktop',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const NOW = Date.parse('2026-12-20T07:00:00Z') // 日本時間 16:00

const cases = [
  { title: '余裕がある', used: 4, at: '2026-12-20T11:40:00Z', left: '96%', when: '↻ 20:40', color: 'success' },
  { title: '明日のリセット', used: 52, at: '2026-12-20T20:00:00Z', left: '48%', when: '↻ 明日5:00', color: 'success' },
  { title: '境目で黄色', used: 70, at: '2026-12-26T20:00:00Z', left: '30%', when: '↻ 12/27 5:00', color: 'warning' },
  { title: '境目で赤', used: 90, at: '2026-12-20T11:40:00Z', left: '10%', when: '↻ 20:40', color: 'error' },
  { title: '使い切り超過', used: 103, at: '2026-12-20T11:40:00Z', left: '0%', when: '↻ 20:40', color: 'error' },
  { title: 'リセット時刻を過ぎた', used: 80, at: '2026-12-20T06:00:00Z', left: '20%', when: 'リセット済み', color: 'warning' },
]

for (const c of cases) {
  test(c.title, async ($, on) => {
    mock.clock(on, { now: NOW })
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.usage', () => ({
      value: {
        startedAt: NOW,
        context: {},
        rateLimits: [{ kind: 'five_hour', percentUsed: c.used, resetsAt: c.at }],
      } as never,
    }))
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

    const ui = await $.ui.mount(BAND)
    expect((await ui.find({ type: 'Text', text: /%$/ }))?.text).toBe(c.left)
    expect(await ui.find({ type: 'Text', text: c.when })).toBeDefined()
    expect(JSON.stringify(await ui.find({ key: 'claude-five_hour' }))).toContain(c.color)
    await ui.unmount()
  })
}

test('まだ数字が無いときは案内を出す', async ($, on) => {
  mock.clock(on, { now: NOW })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /次の返事のあと/ })).toBeDefined()
  await ui.unmount()
})

const cache = (over: object = {}) =>
  JSON.stringify({
    fetched_at: NOW / 1000 - 30,
    five_hour: { used_percent: 99, resets_at_epoch: Date.parse('2026-12-20T08:54:00Z') / 1000 },
    seven_day: { used_percent: 15, resets_at_epoch: Date.parse('2026-12-27T01:54:00Z') / 1000 },
    ...over,
  })

const codexCases = [
  { title: 'Codex 両方の枠', text: cache(), see: ['1%', '↻ 17:54', '85%', '↻ 12/27 10:54'], label: /^Codex$/ },
  { title: 'Codex 5時間枠の制限なし', text: cache({ five_hour: null }), see: ['85%', '制限なし'], label: /^Codex$/ },
  { title: 'Codex 取得が止まっている', text: cache({ fetched_at: NOW / 1000 - 3600 }), see: ['1%'], label: /^Codex（古い値）$/ },
  { title: 'Codex ファイルが壊れている', text: '{', see: [], label: /^使用率を読めません$/ },
  { title: 'Codex ファイルが無い', text: null, see: [], label: /^使用率を読めません$/ },
]

for (const c of codexCases) {
  test(c.title, async ($, on) => {
    mock.clock(on, { now: NOW })
    mock.env(on, { HOME: '/home/me' })
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.usage', () => ({ value: { startedAt: NOW, context: {}, rateLimits: [] } as never }))
    on('fs.read', (_, e) => {
      expect(e.path).toBe('/home/me/.cache/claude-codex-usage/codex-cache.json')
      if (c.text === null) throw new Error('ENOENT')

      return { value: c.text }
    })
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

    const ui = await $.ui.mount(BAND)
    expect(await ui.find({ type: 'Text', text: c.label })).toBeDefined()
    for (const text of c.see) expect(await ui.find({ type: 'Text', text })).toBeDefined()
    await ui.unmount()
  })
}

test('Codex は1分後に新しい値へ変わる', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home/me' })
  let text = cache()
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: NOW, context: {}, rateLimits: [] } as never }))
  on('fs.read', () => ({ value: text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  text = cache({ five_hour: { used_percent: 0, resets_at_epoch: NOW / 1000 + 18000 } })
  await clock.advance(60_000)

  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: '100%' })).toBeDefined()
  await ui.unmount()
})

test('見出しと棒は同じ列の箱に入り、3行になる', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home/me' })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: NOW, context: {}, rateLimits: [] } as never }))
  on('fs.read', () => ({ value: cache() }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount(BAND)
  const column = JSON.stringify(await ui.find({ key: 'codex' }))
  for (const part of ['Codex', 'codex-five_hour', 'codex-seven_day']) expect(column).toContain(part)
  await ui.unmount()
})
