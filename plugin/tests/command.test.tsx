// `/immerse`: the settings as one form above the prompt, and the shortcuts beside it. The form is Buttons alone,
// the one control every surface draws and presses (a click, a tap, or its number in an empty prompt box), so one
// test body runs on every surface: terminal, desktop, vscode and mobile.
import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'cc-immerse',
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

/** What sits beneath the plugin: settings written and the keyboard moved, each call kept. */
function world(on: any, kept: Record<string, unknown> = {}) {
  mock.store(on, kept)
  const seen = { set: [] as { key: string; value: unknown }[] }
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('config.set', (_: unknown, e: { key: string; value: unknown }) => {
    seen.set.push({ key: e.key, value: e.value })
    return { value: e.value }
  })
  const filled: { text: string; cursor?: number }[] = []
  on('prompt.fill', (_: unknown, e: { text: string; cursor?: number }) => {
    filled.push({ text: e.text, cursor: e.cursor })
    return { isFilled: true }
  })
  const immerse = ($: any, args: string) => $.command.run({ command: 'immerse', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true } })
  return { seen, immerse, filled }
}

const labels = async (ui: any): Promise<string[]> => (await ui.findAll({ type: 'Button' })).map((b: any) => String(b.props.label))

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
type Surface = (typeof SURFACES)[number]

/** A session as each surface starts one: someone at a terminal, or nobody there and an app's screen attaching. */
async function startOn($: any, on: any, surface: Surface) {
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  if (surface === 'terminal') return $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.session.attach({ surface, clientId: `${surface}:default` })
}

const bandOn = (surface: Surface) => ({ ...BAND, surface }) as const

const ROWS = ['Your language: Japanese ›', 'You are learning: English ›', 'Level: Level 4 · With Claude in English ›', 'Help while typing: On', 'Read aloud: Off']

for (const surface of SURFACES) {
  test(`before /immerse the band holds nothing of the settings (${surface})`, async ($, on) => {
    world(on)
    await startOn($, on, surface)
    const ui = await $.ui.mount(bandOn(surface))
    expect((await ui.findAll({ type: 'Button' })).length).toBe(0)
    await ui.unmount()
  })

  test(`/immerse lists the five settings, a row each with its value, each with its number, and a Close (${surface})`, async ($, on) => {
    const { immerse } = world(on)
    await startOn($, on, surface)
    expect(JSON.stringify(await immerse($, ''))).toContain('Settings are above the prompt.')
    const ui = await $.ui.mount(bandOn(surface))
    const buttons = await ui.findAll({ type: 'Button' })
    expect(buttons.map((b: any) => String(b.props.label))).toEqual(['Close', ...ROWS])
    expect(buttons.map((b: any) => b.props.hotkey)).toEqual(['0', '1', '2', '3', '4', '5'])
    // A plain button like the rest: `role="dismiss"` lets a page lay the band out as a note, which no type pins.
    expect((buttons[0] as any).props.role).toBeUndefined()
    await ui.unmount()
  })

  test(`a row shows its choices in place, the one in force marked; a pick writes it and returns to the list (${surface})`, async ($, on) => {
    const { seen, immerse } = world(on)
    await startOn($, on, surface)
    await immerse($, '')
    const ui = await $.ui.mount(bandOn(surface))
    await ui.press({ key: 'level' })
    const buttons = await ui.findAll({ type: 'Button' })
    expect(buttons.map((b: any) => String(b.props.label))).toEqual([
      '← Back',
      '○ Off — Nothing is done to replies',
      '○ Level 1 — With Claude in Japanese · English on click',
      '○ Level 2 — With Claude in Japanese · English beside it',
      '○ Level 3 — With Claude in English · Japanese beside it',
      '● Level 4 — With Claude in English · Japanese on click',
    ])
    expect(buttons.map((b: any) => b.props.hotkey)).toEqual(['0', '1', '2', '3', '4', '5'])
    await ui.press({ key: 'level-2' })
    expect(seen.set).toEqual([{ key: 'cc-immerse.readingLevel', value: '2' }])
    expect((await labels(ui))[0]).toBe('Close')
    await ui.unmount()
  })

  test(`← Back returns to the list (${surface})`, async ($, on) => {
    const { seen, immerse } = world(on)
    await startOn($, on, surface)
    await immerse($, '')
    const ui = await $.ui.mount(bandOn(surface))
    await ui.press({ key: 'level' })
    await ui.press({ key: 'back' })
    expect(await labels(ui)).toEqual(['Close', ...ROWS])
    expect(seen.set).toEqual([])
    await ui.unmount()
  })

  test(`a switch flips where it is (${surface})`, async ($, on) => {
    const { seen, immerse } = world(on)
    await startOn($, on, surface)
    await immerse($, '')
    const ui = await $.ui.mount(bandOn(surface))
    await ui.press({ key: 'typingHelp' })
    expect(seen.set).toEqual([{ key: 'cc-immerse.typingHelp', value: false }])
    expect((await labels(ui))[0]).toBe('Close')
    await ui.unmount()
  })

  // At a terminal only a bare digit in an empty prompt box presses a band button: the types promise nothing
  // for a letter, which is typed into the box. So every choice is a digit away, nine at a time.
  test(`every language is reached by digits alone: eight a page and 9 for the next (${surface})`, async ($, on) => {
    const { seen, immerse } = world(on)
    await startOn($, on, surface)
    await immerse($, '')
    const ui = await $.ui.mount(bandOn(surface))
    await ui.press({ key: 'native' })
    const offered: string[] = []
    for (let page = 0; page < 3; page++) {
      const buttons = await ui.findAll({ type: 'Button' })
      // 0 Back, the choices from 1, and 9 the next page.
      expect(buttons.map((b: any) => b.props.hotkey)).toEqual(['0', ...buttons.slice(1, -1).map((_: unknown, i: number) => String(i + 1)), '9'])
      const more = buttons.find((b: any) => b.key === 'more')
      expect((more as any)?.props.hotkey).toBe('9')
      offered.push(...buttons.filter((b: any) => b.key !== 'back' && b.key !== 'more').map((b: any) => String(b.props.label)))
      await ui.press({ key: 'more' })
    }
    expect(offered.length).toBe(21)
    expect(new Set(offered).size).toBe(21)
    // After the last page, the first again.
    const korean = (await ui.findAll({ type: 'Button' })).find((b: any) => String(b.props.label).includes('Korean'))
    await ui.press({ key: korean?.key as string })
    expect(seen.set).toEqual([{ key: 'cc-immerse.nativeLanguage', value: 'Korean' }])
    await ui.unmount()
  })

  test(`Close takes the list away, and the prompt box is never touched (${surface})`, async ($, on) => {
    const { immerse, filled } = world(on)
    await startOn($, on, surface)
    await immerse($, '')
    const ui = await $.ui.mount(bandOn(surface))
    await ui.press({ key: 'level' })
    await ui.press({ key: 'back' })
    await ui.press({ key: 'close' })
    expect((await ui.findAll({ type: 'Button' })).length).toBe(0)
    expect(filled).toEqual([])
    await ui.unmount()
  })

  // From the author's report in the desktop app (2026-12-08): with the form left open, a draft got no line
  // above the box until a message had been sent. The band holds one of the two; a draft's line is what the
  // person is writing for, so the form gives way to it as it gives way to a message sent.
  test(`regression: with the form open, a draft typed gets its line above the box, and the form gives way (${surface})`, async ($, on) => {
    const { immerse } = world(on)
    const clock = mock.clock(on)
    on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }))
    on('prompt.edit', (_: unknown, e: { text: string; cursor: number }) => ({ text: e.text, cursor: e.cursor }))
    await startOn($, on, surface)
    await immerse($, '')
    const typed = 'もっとかっこいい名前ないかね'
    await ($ as any).prompt.edit({ origin: { kind: 'composer' }, text: typed, cursor: typed.length, start: typed.length, end: typed.length, inputText: '' })
    await clock.advance(3000)
    await clock.settle()
    const ui = await $.ui.mount(bandOn(surface))
    expect(await ui.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
    expect((await ui.findAll({ type: 'Button' })).length).toBe(0)
    await ui.unmount()
  })

  test(`with the form open, a command being typed leaves the form where it is (${surface})`, async ($, on) => {
    const { immerse } = world(on)
    const clock = mock.clock(on)
    on('prompt.edit', (_: unknown, e: { text: string; cursor: number }) => ({ text: e.text, cursor: e.cursor }))
    await startOn($, on, surface)
    await immerse($, '')
    await ($ as any).prompt.edit({ origin: { kind: 'composer' }, text: '/immerse', cursor: 8, start: 8, end: 8, inputText: '' })
    await clock.advance(3000)
    await clock.settle()
    const ui = await $.ui.mount(bandOn(surface))
    expect(await labels(ui)).toContain('Close')
    await ui.unmount()
  })
}

// A terminal session looked at from the desktop app or the phone is drawn by that screen alone: the form does
// not show there (the author's report, 2026-12-11: "Settings are above the prompt", and nothing above it).
// The same settings are worked by words, with the form's own numbers, and the command's answer shows on
// every screen.
test('regression: /immerse from a screen the form cannot be drawn on answers with the settings as text', async ($, on) => {
  const { immerse } = world(on)
  await startOn($, on, 'terminal')
  const answer = await ($ as any).command.run({ command: 'immerse', args: '', origin: { kind: 'bridge' }, presentation: { isFullscreen: true } })
  expect(answer.text).toContain('3  Level: Level 4 · With Claude in English')
  expect(answer.text).toContain('/immerse 3')
  // The terminal's own screen is not given a form nobody there asked for.
  const ui = await $.ui.mount(bandOn('terminal'))
  expect((await ui.findAll({ type: 'Button' })).length).toBe(0)
  await ui.unmount()
  // Typed at the terminal itself, the answer is as it was, and the form is there.
  expect((await immerse($, '')).text).toBe('Settings are above the prompt.')
})

// Seen in the app (2026-12-11, a terminal session opened there): the engine's question dialog shows, with its
// labels to click. So `/immerse` from the bridge also asks, one question after another until one is dismissed.
test('regression: /immerse from the bridge asks the settings as questions: a level picked is written, and the first question comes back', async ($, on) => {
  const { seen } = world(on)
  const clock = mock.clock(on)
  const asked: string[][] = []
  const answers = ['Level: Level 4 · With Claude in English', 'Level 2 — With Claude in Japanese · English beside it']
  on('tool.call', { tool: 'AskUserQuestion' }, ((_: unknown, e: any) => {
    const q = e.questions[0]
    asked.push(q.options.map((o: any) => o.label))
    const answer = answers.shift()
    if (answer === undefined) return { deny: 'dismissed' }
    return { result: { questions: e.questions, answers: { [q.question]: answer } } }
  }) as any)
  await startOn($, on, 'terminal')
  await ($ as any).command.run({ command: 'immerse', args: '', origin: { kind: 'bridge' }, presentation: { isFullscreen: true } })
  await clock.advance(2000)
  await clock.settle()
  expect(asked[0]).toEqual(['Level: Level 4 · With Claude in English', 'Help while typing: On', 'Read aloud: Off', 'Languages: Japanese → English'])
  expect(asked[1]?.[1]).toBe('Level 2 — With Claude in Japanese · English beside it')
  expect(seen.set).toEqual([{ key: 'cc-immerse.readingLevel', value: '2' }])
  // Asked again from the top once the write is done, and left alone once dismissed.
  expect(asked.length).toBe(3)
})

for (const surface of SURFACES) {
  test(`/immerse with a row's number lists its choices, and with a second number picks one (${surface})`, async ($, on) => {
    const { immerse, seen } = world(on)
    await startOn($, on, surface)
    const choices = await immerse($, '3')
    expect(choices.text).toContain('3  ○ Level 2 — With Claude in Japanese · English beside it')
    expect(seen.set).toEqual([])
    const picked = await immerse($, '3 3')
    expect(seen.set).toEqual([{ key: 'cc-immerse.readingLevel', value: '2' }])
    expect(picked.text).toBe('Level: Level 2 — With Claude in Japanese · English beside it')
  })

  test(`/immerse with a switch's number flips it, and /immerse list shows the settings as text (${surface})`, async ($, on) => {
    const { immerse, seen } = world(on)
    await startOn($, on, surface)
    expect((await immerse($, '5')).text).toBe('Read aloud: On')
    expect(seen.set).toEqual([{ key: 'cc-immerse.readAloud', value: true }])
    expect((await immerse($, 'list')).text).toContain('1  Your language: Japanese')
    expect((await immerse($, '9')).text).toContain('Usage')
  })
}

test('under the list, a preview of the level in force: what is typed, what Claude gets, how the reply is read', async ($, on) => {
  const { immerse } = world(on)
  await immerse($, '')
  const ui = await $.ui.mount(BAND)
  // Level 4: the message is sent in English with the Japanese beside it, and Claude answers in English.
  expect(await ui.find({ type: 'Text', text: '❯ ビルドの状態は？' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Claude gets: What is the build status\?/ })).toBeDefined()
  expect(Boolean((await ui.find({ type: 'Text', text: /The build passed/ }))?.props.dimColor)).toBe(false)
  await ui.unmount()
})

test('the preview under the list is of the level in force: a table at level 4, closed behind its mark', async ($, on) => {
  const { immerse } = world(on)
  await immerse($, '')
  const ui = await $.ui.mount(BAND)
  // Level 4: the reply is in English, so its table is, drawn as Claude Code draws a table. The sentence is the
  // block shown open; the Japanese table stays behind its mark, so that the list keeps its rows.
  const front = (await ui.find({ type: 'Markdown', text: /Passed/ })) as any
  expect(front).toBeDefined()
  expect(Boolean(front?.props.dimColor)).toBe(false)
  expect(((await ui.find({ type: 'Text', text: /ビルド成功です/ })) as any)?.props.dimColor).toBe(true)
  expect(await ui.find({ type: 'Text', text: /成功 / })).toBeUndefined()
  await ui.unmount()
})

test('the preview under the list is of the level in force: at level 2 both languages show, the English table beside the Japanese one, faint', { options: { readingLevel: '2' } }, async ($, on) => {
  const { immerse } = world(on)
  await immerse($, '')
  const ui = await $.ui.mount(BAND)
  const tables = (await ui.findAll({ type: 'Text' })) as any[]
  const native = tables.findIndex(t => /成功/.test(t.text) && t.props.dimColor !== true)
  const learned = tables.findIndex(t => /Passed/.test(t.text) && t.props.dimColor === true)
  expect(native).toBeGreaterThanOrEqual(0)
  expect(learned).toBeGreaterThan(native)
  expect(await ui.find({ type: 'Markdown', text: /成功/ })).toBeUndefined()
  await ui.unmount()
})

test('in a band too short for the tables the preview keeps to its two sentences, so the list stays on the screen', async ($, on) => {
  const { immerse } = world(on)
  await immerse($, '')
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, maxRows: 17 } })
  expect(await ui.find({ type: 'Text', text: /Two tests failed/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Passed/ })).toBeUndefined()
  await ui.unmount()
})

// --- the shortcuts ----------------------------------------------------------------------------------

test('/immerse off sets the level to Off and typing help off', { options: { readingLevel: '2' } }, async ($, on) => {
  const { seen, immerse } = world(on)
  await immerse($, 'off')
  expect(seen.set).toEqual([
    { key: 'cc-immerse.readingLevel', value: 'Off' },
    { key: 'cc-immerse.typingHelp', value: false },
  ])
})

test('/immerse on brings back what /immerse off switched off, as it was', { options: { readingLevel: 'Off', typingHelp: false } }, async ($, on) => {
  const { seen, immerse } = world(on, { beforeOff: { readingLevel: '2', typingHelp: true } })
  await immerse($, 'on')
  expect(seen.set).toEqual([
    { key: 'cc-immerse.readingLevel', value: '2' },
    { key: 'cc-immerse.typingHelp', value: true },
  ])
})

test('/immerse on with nothing remembered brings back level 4, and leaves alone what is on', { options: { readingLevel: 'Off' } }, async ($, on) => {
  const { seen, immerse } = world(on)
  await immerse($, 'on')
  expect(seen.set).toEqual([{ key: 'cc-immerse.readingLevel', value: '4' }])
})

// That /immerse open survives the reload a setting causes is checked on a real screen (screen/scenarios/settings.test.ts):
// the test kit does not load a module twice.

test('with reading Off, /immerse open says so', { options: { readingLevel: 'Off' } }, async ($, on) => {
  const { immerse } = world(on)
  expect(JSON.stringify(await immerse($, 'open'))).toContain('Reading is off')
})

// A screen that looks at a terminal session from elsewhere shows a command's answer and nothing the plugin
// draws (seen in the app, 2026-12-11). So what is drawn under a sent message, and a reply's translations, can
// also be had as a command's answer: `/immerse last` and `/immerse shown`, typed by the person.
const U = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const SAID = 'もっとかっこいい名前ないかね'
const SAID_EN = 'Is there a cooler name for this?'

async function said($: any, on: any, text: string, answer: string) {
  const { immerse } = world(on)
  const clock = mock.clock(on)
  on('model.complete', () => ({ value: { isAnswered: true as const, text: answer, usage: U } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await startOn($, on, 'terminal')
  await $.prompt.submit({ text, origin: { kind: 'bridge' } })
  await clock.advance(10)
  await clock.settle()
  return immerse
}

test('/immerse last, level 4: the English that the last message was sent as', async ($, on) => {
  const immerse = await said($, on, SAID, SAID_EN)
  expect((await immerse($, 'last')).text).toBe(`↳ ${SAID_EN}`)
})

test('/immerse last, level 1: the English of a message sent as typed, marked as only shown', { options: { readingLevel: '1' } }, async ($, on) => {
  const immerse = await said($, on, SAID, SAID_EN)
  expect((await immerse($, 'last')).text).toBe(`↳ EN ▸ ${SAID_EN}`)
})

test('/immerse last after an English message: the corrected sentence and the notes', async ($, on) => {
  const immerse = await said($, on, 'I want to testing the correction feature with this sentence', 'I want to test the correction feature with this sentence.\n---\n- want to のあとは動詞の原形')
  expect((await immerse($, 'last')).text).toBe('↳ I want to test the correction feature with this sentence.\n- want to のあとは動詞の原形')
})

// The plugin ran `/immerse last` itself after a message from the bridge. The engine skips the calling plugin's
// own hooks, so the command had no answer and every message got an error line under its reply (seen on a real
// screen, 2026-12-11: "cc-immerse registered /immerse but no answer came back").
test('regression: after a message from the bridge the plugin runs no command of its own', async ($, on) => {
  const ran: string[] = []
  on('command.run', (_: unknown, e: { command: string; args: string; origin: { kind: string } }) => {
    if (e.origin.kind === 'plugin') ran.push(`${e.command} ${e.args}`)
    return { text: '' }
  })
  const clock = mock.clock(on)
  mock.store(on, {})
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: SAID_EN, usage: U } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await startOn($, on, 'terminal')
  await ($ as any).prompt.submit({ text: SAID, origin: { kind: 'bridge' } })
  await clock.advance(3000)
  await clock.settle()
  expect(ran).toEqual([])
})

test('/immerse last with nothing kept says so', async ($, on) => {
  const { immerse } = world(on)
  await startOn($, on, 'terminal')
  expect((await immerse($, 'last')).text).toContain('Nothing')
})

test('/immerse shown: the latest reply\'s translations as text, block by block', async ($, on) => {
  const { immerse } = world(on)
  const clock = mock.clock(on)
  on('model.complete', (_: unknown, e: { prompt: string }) => ({ value: { isAnswered: true as const, text: e.prompt.includes('build passed') ? 'ビルドが通りました。' : 'テストが2つまだ遅いです。', usage: U } }))
  on('turn.start', () => ({ turnId: 't1' }))
  await startOn($, on, 'terminal')
  await ($ as any).turn.start({ turnId: 't1' })
  const ui = await $.ui.mount({ plugin: 'cc-immerse', component: 'AssistantMessage', requestId: 'm1', surface: 'terminal', props: { text: 'The build passed on the main branch.\n\nTwo tests are still slow.', isFirstOfReply: true }, viewport: { columns: 100, rows: 40 } })
  await clock.advance(10)
  await immerse($, 'open')
  await clock.advance(100)
  await clock.settle()
  expect((await immerse($, 'shown')).text).toBe('JA ▸\nビルドが通りました。\n\nテストが2つまだ遅いです。')
  await ui.unmount()
})

// Seen in the author's desktop session (2026-12-11): the plugin had loaded again while the session was off
// screen, and `/immerse` typed next was no command: it went to Claude as words. The command was made known
// only once a screen had attached. It is made known as the session starts, screen or none.
test('regression: /immerse is a command from the start of a session no screen has attached to yet', async ($, on) => {
  const registered: string[] = []
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', (_: unknown, e: { name: string }) => {
    registered.push(e.name)
    return { value: { command: e.name } }
  })
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  expect(registered).toEqual(['immerse'])
})
