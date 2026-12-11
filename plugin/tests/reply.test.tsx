// A reply as the plugin draws it. A test here stands in for the engine: it mounts the plugin's drawing of
// one message and presses its marks, so the plugin's screen behaviour is checked with no person watching.
import { expect, mock, test } from 'claude-code/testing'

const USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const reply = (text: string, requestId = 'm1') =>
  ({
    plugin: 'cc-immerse',
    component: 'AssistantMessage',
    requestId,
    surface: 'terminal',
    props: { text, isFirstOfReply: true },
    viewport: { columns: 80, rows: 40 },
  }) as const

test('in an English reply each block has one mark, a Japanese block among them too: it stays as written, its English behind the mark', async $ => {
  const ui = await $.ui.mount(reply('The first paragraph.\n\nこれは日本語の段落です。\n\nThe third paragraph.'))
  const marks = (await ui.findAll({ type: 'Button' })).filter(b => b.props.label === '▸')
  expect(marks.map(b => b.key)).toEqual(['g0', 'g1', 'g2'])
  await ui.unmount()
})

test('a press opens the translation under the block, and a second press closes it', async ($, on) => {
  const clock = mock.clock(on)
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'これは一行の段落です。', usage: USAGE } }))
  const ui = await $.ui.mount(reply('This is a one-line paragraph.'))

  await ui.press({ key: 'g0' })
  await clock.advance(10)
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /一行の段落/ }))?.text).toBe('これは一行の段落です。')
  expect((await ui.find({ type: 'Button', key: 'g0' }))?.props.label).toBe('▾')

  await ui.press({ key: 'g0' })
  expect(await ui.find({ type: 'Text', text: /一行の段落/ })).toBe(undefined)
  expect((await ui.find({ type: 'Button', key: 'g0' }))?.props.label).toBe('▸')
  await ui.unmount()
})

test('nothing is translated until a block is opened', async ($, on) => {
  let calls = 0
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: '訳', usage: USAGE } }
  })
  const ui = await $.ui.mount(reply('One paragraph.\n\nAnother paragraph.\n\nA third paragraph.'))
  expect(calls).toBe(0)
  await ui.unmount()
})

test('regression: a paragraph longer than the window is drawn in rows that fit it', async $ => {
  const long = 'This sentence is here to be long enough that it cannot fit in a window of forty columns. '.repeat(3)
  const ui = await $.ui.mount({ ...reply(long), viewport: { columns: 40, rows: 40 } })
  const rows = (await ui.findAll({ type: 'Text' })).filter(t => t.text.trim().length > 2)
  expect(rows.length > 3).toBe(true)
  for (const row of rows) expect(row.text.length <= 40).toBe(true)
  await ui.unmount()
})

test('regression: the text reaches the small model marked as text to translate, so a short title is not answered as a message', async ($, on) => {
  const clock = mock.clock(on)
  let asked = { system: '', prompt: '' }
  on('model.complete', (_: unknown, e: { system?: string; prompt: string }) => {
    asked = { system: e.system ?? '', prompt: e.prompt }
    return { value: { isAnswered: true as const, text: '私があなたにお願いしたいこと', usage: USAGE } }
  })
  const ui = await $.ui.mount(reply('What I need from you today'))
  await ui.press({ key: 'g0' })
  await clock.advance(10)
  await clock.settle()
  expect(asked.prompt).toBe('<text>\nWhat I need from you today\n</text>')
  expect(asked.system).toContain('<text>')
  expect(asked.system).toMatch(/never (answer|reply)/i)
  await ui.unmount()
})

// Seen on the author's screen under a heading with a list: one translation came back in Spanish, and the
// others with their Markdown marks, drawn as they came.

test('regression: a translation in another language is asked for once more, and the second answer is what is shown', async ($, on) => {
  const clock = mock.clock(on)
  const systems: string[] = []
  on('model.complete', (_: unknown, e: { system?: string }) => {
    systems.push(String(e.system))
    const text = systems.length === 1 ? 'La compilación pasó en la rama principal sin errores.' : 'main ブランチでビルドが通りました。'
    return { value: { isAnswered: true as const, text, usage: USAGE } }
  })
  const ui = await $.ui.mount(reply('The build passed on the main branch.'))
  await ui.press({ key: 'g0' })
  await clock.advance(10)
  await clock.settle()
  expect(systems.length).toBe(2)
  expect(systems[1]).toContain('must be in Japanese')
  expect(await ui.find({ type: 'Text', text: /ビルドが通りました/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /compilación/ })).toBeUndefined()
  await ui.unmount()
})

test('regression: a translation that kept its Markdown is drawn as the reply is, with no marks showing', async ($, on) => {
  const clock = mock.clock(on)
  on('model.complete', () => ({ value: { isAnswered: true as const, text: '## チェック\n\n- **テスト:** `regression:` を先に書きました。\n- 141件が通っています。', usage: USAGE } }))
  const ui = await $.ui.mount(reply('## Checks\n\n- **Tests:** written first as `regression:`.\n- 141 pass.'))
  await ui.press({ key: 'g0' })
  await clock.advance(10)
  await clock.settle()
  const behind = ((await ui.findAll({ type: 'Text' })) as any[]).filter(t => t.props.dimColor === true)
  const drawn = behind.map(t => t.text).join('\n')
  expect(drawn).toContain('チェック')
  expect(drawn).toContain('141件が通っています')
  expect(drawn.includes('##')).toBe(false)
  expect(drawn.includes('**')).toBe(false)
  expect(drawn.includes('`')).toBe(false)
  await ui.unmount()
})

// Seen on the author's screen: a table opened to the same English table, shown as its translation.
test('regression: a translation still in another language after the second try is not shown; the block says so', async ($, on) => {
  const clock = mock.clock(on)
  let calls = 0
  const table = '| Role | Result |\n| --- | --- |\n| Repository Services | Passed after the first interview |'
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: table, usage: USAGE } }
  })
  const ui = await $.ui.mount(reply(table))
  await ui.press({ key: 'g0' })
  await clock.advance(10)
  await clock.settle()
  expect(calls).toBe(2)
  expect(await ui.find({ type: 'Text', text: /✗ .*Japanese/ })).toBeDefined()
  // The table is on the screen once, as the reply, and not a second time as its own translation.
  expect((await ui.findAll({ type: 'Text', text: /Repository Services/ })).length).toBe(0)
  await ui.unmount()
})

test('regression: a wide table opens to a translation in grey rows the plugin draws, not to a table drawn by Claude Code', async ($, on) => {
  const clock = mock.clock(on)
  const wide = '| Role | Result | What was missing |\n| --- | --- | --- |\n| Repository Services | Passed | Only Go, Kubernetes, Rust and gRPC, and all of them are helpful or examples in the list of the keywords |'
  const wideJa = '| 職種 | 結果 | 足りなかったもの |\n| --- | --- | --- |\n| リポジトリサービス | 通過 | Go、Kubernetes、Rust、gRPC だけで、いずれもキーワード一覧では「あれば望ましい」か例示の扱いでした。ほかの必須要件はすべて職務経歴書と一致していました |'
  on('model.complete', () => ({ value: { isAnswered: true as const, text: wideJa, usage: USAGE } }))
  const ui = await $.ui.mount(reply(wide))
  await ui.press({ key: 'g0' })
  await clock.advance(10)
  await clock.settle()
  const behind = ((await ui.findAll({ type: 'Text' })) as any[]).filter(t => /通過|リポジトリ/.test(t.text))
  expect(behind.length).toBeGreaterThan(0)
  for (const row of behind) expect(row.props.dimColor).toBe(true)
  expect(await ui.find({ type: 'Markdown', text: /通過/ })).toBeUndefined()
  await ui.unmount()
})

test('regression: a link in a drawn paragraph is a link that opens where it goes, the translation\'s too', async ($, on) => {
  const clock = mock.clock(on)
  on('model.complete', () => ({ value: { isAnswered: true as const, text: '出典: [Built In: Envisio](https://builtin.com/company/envisio)', usage: USAGE } }))
  const ui = await $.ui.mount(reply('Source: [Built In: Envisio](https://builtin.com/company/envisio), and the notes.'))
  const front = (await ui.findAll({ type: 'Link' })) as any[]
  expect(front.map(l => l.props.href)).toEqual(['https://builtin.com/company/envisio'])
  await ui.press({ key: 'g0' })
  await clock.advance(10)
  await clock.settle()
  expect(((await ui.findAll({ type: 'Link' })) as any[]).length).toBe(2)
  await ui.unmount()
})

// A surface shows a hover as a pointer moves over it (the types, `BoxHoverProps`); a phone has a finger, which
// rests nowhere. There the mark beside each block is drawn at rest, so it can be tapped.
test('on the phone every mark is drawn at rest, not waiting for a pointer to rest on its block', async $ => {
  const hidden = async (surface: 'terminal' | 'mobile') => {
    const ui = await $.ui.mount({ ...reply('The first paragraph.\n\nThe second paragraph.'), surface })
    const boxes = await ui.findAll({ type: 'Box' })
    const n = boxes.filter((b: any) => b.props.display === 'none').length
    await ui.unmount()
    return n
  }
  expect(await hidden('terminal')).toBeGreaterThan(0)
  expect(await hidden('mobile')).toBe(0)
})

test('regression: away from a terminal a reply has no bullet of its own, as the desktop app draws none before a reply', async $ => {
  const bullets = async (surface: 'terminal' | 'desktop' | 'vscode' | 'mobile') => {
    const ui = await $.ui.mount({ ...reply('The first paragraph.\n\nThe second paragraph.'), surface })
    const n = JSON.stringify(await ui.drawn()).split('●').length - 1
    await ui.unmount()
    return n
  }
  expect(await bullets('terminal')).toBe(1)
  // The desktop app's was seen; the other apps' pages are taken to be as it is.
  for (const surface of ['desktop', 'vscode', 'mobile'] as const) expect(await bullets(surface)).toBe(0)
})
