import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Item, Worklist } from '../types'

const list = atom({ plugin: 'worklist', key: 'list' } as const, null, {
  shape: 'list-1',
})
const isOpen = atom({ plugin: 'worklist', key: 'isOpen' } as const, false)

// 終わった分をふだん見せる数。
const DONE_ROWS = 3
// 文字のマス単位。これより狭い画面では縦に並べる。
const NARROW_COLUMNS = 60

/** worklist-remind.sh と同じ読み方。作業が1つも無ければ null。 */
function parse(text: string): Worklist | null {
  const items: Item[] = []
  const last: Item[] = []
  let isLast = false
  for (const line of text.split('\n')) {
    if (line.startsWith('## 全部終わってから')) {
      isLast = true
      continue
    }
    const found = /^- (?:\[([ x])\] )?(.+)$/.exec(line)
    if (!found || (!isLast && found[1] === undefined)) continue
    const item = { name: found[2] ?? '', isDone: found[1] === 'x' }
    if (isLast) last.push(item)
    else items.push(item)
  }

  return items.length > 0 ? { items, last } : null
}

async function refresh($: EngineInterface, folder: string) {
  let next: Worklist | null = null
  try {
    const home = (await $.env.get('HOME')) ?? ''
    const id = await $.session.id()
    next = parse(await $.fs.read(`${folder.replace(/^~(?=\/)/, home)}/${id}.md`))
  } catch {
    // 一覧がまだ無い会話では何も出さない。
  }
  if (JSON.stringify(next) === JSON.stringify(await read($, list))) return
  await update($, list, () => next)
}

export const register: Register = (on, options) => {
  const folder = String(options.folder)
  const every = Number(options.refreshSeconds) * 1000

  on('session.start', async ($, e, next) => {
    await refresh($, folder)
    $.clock.every(every, () => refresh($, folder))

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, list)
    if (e.props.hasSurvey || now === null) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const showsDone = await read($, isOpen)
    const done = now.items.filter(item => item.isDone)
    const left = now.items.filter(item => !item.isDone)
    const after = now.last.filter(item => !item.isDone)

    // 新しく終わったものが上。
    const recent = [...done].reverse()
    const shown = showsDone ? recent : recent.slice(0, DONE_ROWS)
    const isNarrow = e.props.bodyColumns < NARROW_COLUMNS
    const column = isNarrow
      ? ({ width: '100%' } as const)
      : ({ width: '50%', minWidth: 0, flexShrink: 1 } as const)

    return (
      <Box flexDirection="column" width="100%">
        <Box gap={1}>
          <Text bold>作業一覧</Text>
          <Text dimColor>
            {now.items.length}のうち{done.length}終わり
          </Text>
        </Box>
        <Box flexDirection={isNarrow ? 'column' : 'row'} width="100%">
          <Box key="left" flexDirection="column" paddingRight={isNarrow ? 0 : 2} {...column}>
            <Text bold color={left.length > 0 ? 'warning' : 'success'}>
              {left.length > 0 ? `残り${left.length}` : '全部終わり'}
            </Text>
            {left.map(item => (
              <Text wrap="wrap">☐ {item.name}</Text>
            ))}
            {after.length > 0 && (
              <Text dimColor wrap="wrap">
                全部終わってから：{after.map(item => item.name).join('、')}
              </Text>
            )}
          </Box>
          {done.length > 0 && (
            <Box key="done" flexDirection="column" {...column}>
              <Text bold color="success">
                終わり{done.length}
              </Text>
              {shown.map(item => (
                <Text dimColor wrap="truncate-end">
                  ✓ {item.name}
                </Text>
              ))}
              {done.length > DONE_ROWS && (
                <Box>
                  <Button
                    key="toggle"
                    label={showsDone ? `${DONE_ROWS}つだけにする` : `ほか${done.length - DONE_ROWS}件も見る`}
                    onPress={() => update($, isOpen, open => !open)}
                  />
                </Box>
              )}
            </Box>
          )}
        </Box>
      </Box>
    )
  })
}
