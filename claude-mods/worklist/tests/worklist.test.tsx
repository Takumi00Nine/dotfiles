import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'worklist',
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

const HALF = '# 作業一覧\n- [x] 整理\n- [ ] 試し\n\n## 全部終わってから\n- push\n- [x] 報告\n'

async function start($: any, on: any, file: { text: string | null }) {
  const clock = mock.clock(on, { now: 0 })
  mock.env(on, { HOME: '/home/me' })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.read', (_: unknown, e: any) => {
    expect(e.path).toBe('/home/me/.claude/logs/worklist/s1.md')
    if (file.text === null) throw new Error('ENOENT')

    return { value: file.text }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  return clock
}

test('残りと、全部終わってからすることを出す', async ($, on) => {
  await start($, on, { text: HALF })
  const ui = await $.ui.mount(BAND)
  for (const text of [/2のうち1終わり/, /^残り1$/, /☐ 試し/, /全部終わってから：push$/])
    expect(await ui.find({ type: 'Text', text })).toBeDefined()
  expect(JSON.stringify(await ui.find({ key: 'left' }))).toContain('試し')
  expect(JSON.stringify(await ui.find({ key: 'done' }))).toContain('整理')
  await ui.unmount()
})

const MANY = ['一', '二', '三', '四', '五'].map(name => `- [x] ${name}`).join('\n')

test('終わった分は新しい3つだけ出し、ボタンで全部見える', async ($, on) => {
  await start($, on, { text: MANY })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /✓ 五/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /✓ 二/ })).toBeUndefined()
  await ui.press({ key: 'toggle' })
  expect(await ui.find({ type: 'Text', text: /✓ 一/ })).toBeDefined()
  await ui.unmount()
})

test('残りは折り返し、終わった分は「…」で切る', async ($, on) => {
  await start($, on, { text: HALF })
  const ui = await $.ui.mount(BAND)
  const left = JSON.stringify(await ui.find({ key: 'left' }))
  expect(left).toContain('"wrap":"wrap"')
  expect(left).not.toContain('truncate-end')
  expect(JSON.stringify(await ui.find({ key: 'done' }))).toContain('truncate-end')
  await ui.unmount()
})

test('狭い画面では縦に並べる', async ($, on) => {
  await start($, on, { text: HALF })
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 40 } })
  expect(JSON.stringify(await ui.find({ key: 'done' }))).toContain('100%')
  await ui.unmount()
})

test('一覧が書き換わると、表示も変わる', async ($, on) => {
  const file = { text: HALF as string | null }
  const clock = await start($, on, file)
  file.text = HALF.replace('- [ ] 試し', '- [x] 試し')
  await clock.advance(3000)
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /^全部終わり$/ })).toBeDefined()
  await ui.unmount()
})

test('一覧が無い会話では何も出さない', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>本体の表示</Text>
  })
  await start($, on, { text: null })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /本体の表示/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /作業一覧/ })).toBeUndefined()
  await ui.unmount()
})
