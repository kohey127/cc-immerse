// A typed message on its way to the model: what the plugin sends in its place, and what it leaves alone.
// The hook registered in each test stands for the engine: it receives what the plugin passed on.
import { expect, mock, test } from 'claude-code/testing'

const USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const JAPANESE = 'もっとかっこいい名前ないかね'
const ENGLISH = 'I want to testing the correction feature with this sentence'

/** Sends `text` as the person would, with the small model answering `answer`. Returns what reached the engine and how often the model was called. */
async function send($: any, on: any, text: string, answer = 'Is there a cooler name for this?') {
  const clock = mock.clock(on)
  let calls = 0
  let received = ''
  let context: readonly string[] = []
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: answer, usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string; context?: readonly string[] }) => {
    received = e.text
    context = e.context ?? []
    return { text: e.text }
  })
  await $.prompt.submit({ text })
  await clock.advance(10)
  await clock.settle()
  return { received, calls, context }
}

test('levels 3 and 4: a message in the native language reaches the model in the learned one', async ($, on) => {
  const { received, calls } = await send($, on, JAPANESE)
  expect(received).toBe('Is there a cooler name for this?')
  expect(calls).toBe(1)
})

test('levels 3 and 4: the person’s own words go with it, beside the message, so that no meaning is lost', async ($, on) => {
  const { context } = await send($, on, JAPANESE)
  expect(context.length).toBe(1)
  expect(context[0]).toContain(JAPANESE)
  expect(context[0]).toContain('original wording')
  // Claude is asked in the learned language and is told to stay in it: with the original in view it would answer in that.
  expect(context[0]).toContain('Reply in English')
})

test('levels 1 and 2 with typing help off: a native-language message is sent as typed, with no model call', { options: { readingLevel: '1', typingHelp: false } }, async ($, on) => {
  const { received, calls } = await send($, on, JAPANESE)
  expect(received).toBe(JAPANESE)
  expect(calls).toBe(0)
})

test('levels 1 and 2: the model receives the person’s own words, with nothing beside them', { options: { readingLevel: '2' } }, async ($, on) => {
  const { received } = await send($, on, JAPANESE)
  expect(received).toBe(JAPANESE)
})

test('a message in the learned language is sent as typed and corrected beside the conversation', async ($, on) => {
  const { received, calls } = await send($, on, ENGLISH, 'I want to test the correction feature with this sentence.\n---\n- want to + 原形')
  expect(received).toBe(ENGLISH)
  expect(calls).toBe(1)
})

test('typing help off: a message in the learned language costs no model call', { options: { typingHelp: false } }, async ($, on) => {
  const { received, calls } = await send($, on, ENGLISH)
  expect(received).toBe(ENGLISH)
  expect(calls).toBe(0)
})

test('Off with typing help off: nothing is done to anything typed', { options: { readingLevel: 'Off', typingHelp: false } }, async ($, on) => {
  expect((await send($, on, JAPANESE)).received).toBe(JAPANESE)
})

test('a third language is sent as typed, with no model call', async ($, on) => {
  const korean = '이 함수를 리팩터링해 주세요'
  const { received, calls } = await send($, on, korean)
  expect(received).toBe(korean)
  expect(calls).toBe(0)
})

test('a slash command and a word or two are sent as typed, with no model call', async ($, on) => {
  const { received, calls } = await send($, on, 'yes')
  expect(received).toBe('yes')
  expect(calls).toBe(0)
})

// --- a pair that shares its letters: the model says which language it is ------------------------------

const SPANISH = { options: { nativeLanguage: 'Spanish' } }
const TYPED = 'Por favor cambia el nombre de esta variable'

test('shared alphabet, judged native: the message reaches the model in the learned language', SPANISH, async ($, on) => {
  const { received, calls } = await send($, on, TYPED, 'N\nPlease rename this variable.')
  expect(received).toBe('Please rename this variable.')
  expect(calls).toBe(1)
})

test('shared alphabet, judged to be the learned language: sent as typed', SPANISH, async ($, on) => {
  const typed = 'Please rename this variable for me'
  const { received, calls } = await send($, on, typed, 'T\nOK')
  expect(received).toBe(typed)
  expect(calls).toBe(1)
})

test('shared alphabet, judged neither: sent as typed', SPANISH, async ($, on) => {
  const { received } = await send($, on, TYPED, 'X')
  expect(received).toBe(TYPED)
})

test('shared alphabet with nothing to do either way costs no model call', { options: { nativeLanguage: 'Spanish', readingLevel: '1', typingHelp: false } }, async ($, on) => {
  const { received, calls } = await send($, on, TYPED, 'N\nPlease rename this variable.')
  expect(received).toBe(TYPED)
  expect(calls).toBe(0)
})

// Seen on the author's screen: commentary in English where the correction should have been.
const CHATTY = 'The message is in English, and it is not quite natural. "Want to testing" should be "want to test", and the sentence needs a full stop at its end. A natural version would be:\n\nI want to test the correction feature with this sentence.'
const GOOD = 'I want to test the correction feature with this sentence.\n---\n- want to のあとは動詞の原形'

const typedMessage = (text: string) =>
  ({ plugin: 'cc-immerse', component: 'UserMessage', requestId: 'u1', surface: 'terminal', props: { text, origin: { kind: 'composer' }, isExpanded: false }, viewport: { columns: 80, rows: 40 } }) as const

test('regression: a correction that came back as commentary is asked for once more, and the second answer is what is shown', async ($, on) => {
  const clock = mock.clock(on)
  const systems: string[] = []
  on('model.complete', (_: unknown, e: { system?: string }) => {
    systems.push(String(e.system))
    return { value: { isAnswered: true as const, text: systems.length === 1 ? CHATTY : GOOD, usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await ($ as any).prompt.submit({ text: ENGLISH })
  await clock.advance(10)
  await clock.settle()
  expect(systems.length).toBe(2)
  expect(systems[1]).toContain('part 2 in Japanese')
  const ui = await $.ui.mount(typedMessage(ENGLISH))
  expect(await ui.find({ type: 'Text', text: 'I want to test the correction feature with this sentence.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /want to のあとは動詞の原形/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /not quite natural/ })).toBeUndefined()
  await ui.unmount()
})

test('regression: commentary twice over shows nothing, never the commentary', async ($, on) => {
  const clock = mock.clock(on)
  let calls = 0
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: CHATTY, usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await ($ as any).prompt.submit({ text: ENGLISH })
  await clock.advance(10)
  await clock.settle()
  expect(calls).toBe(2)
  const ui = await $.ui.mount(typedMessage(ENGLISH))
  expect(await ui.find({ type: 'Text', text: /not quite natural/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /↳/ })).toBeUndefined()
  await ui.unmount()
})

// Seen in the author's sessions: at level 1, in a session that had been in English, a message typed in
// Japanese went as typed and Claude went on answering in English, which the plugin then translated, block
// by block, into Japanese.
test('regression: level 1, a native-language message goes as typed with a note beside it to answer in that language', { options: { readingLevel: '1' } }, async ($, on) => {
  const { received, context, calls } = await send($, on, JAPANESE)
  expect(received).toBe(JAPANESE)
  expect(context).toEqual(['Reply in Japanese, the language of their message.'])
  // One call, for the English shown under the message (no preview was made of this draft); the note costs none.
  expect(calls).toBe(1)
})

test('level 2: the same note', { options: { readingLevel: '2' } }, async ($, on) => {
  const { received, context } = await send($, on, JAPANESE)
  expect(received).toBe(JAPANESE)
  expect(context).toEqual(['Reply in Japanese, the language of their message.'])
})

test('level 1, a message in the learned language: nothing is said to Claude, which answers in the language it is asked in', { options: { readingLevel: '1' } }, async ($, on) => {
  const { received, context } = await send($, on, ENGLISH, 'OK')
  expect(received).toBe(ENGLISH)
  expect(context).toEqual([])
})

test('Off: nothing is said to Claude', { options: { readingLevel: 'Off' } }, async ($, on) => {
  const { received, context } = await send($, on, JAPANESE)
  expect(received).toBe(JAPANESE)
  expect(context).toEqual([])
})

// The author, at level 2: "why does the English not show after sending?" While typing it shows above the
// prompt box, and it was gone once the message was sent.
test('regression: level 2, a native-language message sent as typed has its English under it, marked as only shown', { options: { readingLevel: '2' } }, async ($, on) => {
  const { received } = await send($, on, JAPANESE)
  expect(received).toBe(JAPANESE)
  const ui = await $.ui.mount(typedMessage(JAPANESE))
  expect(await ui.find({ type: 'Text', text: 'EN ▸ Is there a cooler name for this?' })).toBeDefined()
  await ui.unmount()
})

test('the English the preview already made is shown under the message, with no further call', { options: { readingLevel: '1' } }, async ($, on) => {
  const clock = mock.clock(on)
  let calls = 0
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  // The preview has done this draft: its English is in the draft's state.
  const draft = { src: JAPANESE, english: 'Is there a cooler name for this?', status: 'done', label: 'EN', sends: false }
  on('state.get', ((_: unknown, e: { key: string }) => ({ value: { value: e.key === 'draft' ? draft : undefined, version: e.key === 'draft' ? 1 : 0 } })) as any)
  await ($ as any).prompt.submit({ text: JAPANESE })
  await clock.advance(10)
  await clock.settle()
  expect(calls).toBe(0)
})

test('help while typing off: nothing is shown under the message and nothing is asked', { options: { readingLevel: '2', typingHelp: false } }, async ($, on) => {
  const { calls } = await send($, on, JAPANESE)
  expect(calls).toBe(0)
  const ui = await $.ui.mount(typedMessage(JAPANESE))
  expect(await ui.find({ type: 'Text', text: /EN ▸/ })).toBeUndefined()
  await ui.unmount()
})

// Read aloud: the learned-language line under a sent message is spoken with edge-tts and afplay, as the
// author's syntax project reads its sentences.

/** Sends `text` with read aloud as set, and keeps every command run. `edgeTts`: whether edge-tts is there. */
async function sendAloud($: any, on: any, text: string, answer: string, edgeTts = true) {
  const clock = mock.clock(on)
  const runs: string[][] = []
  const spoken: string[] = []
  on('model.complete', () => ({ value: { isAnswered: true as const, text: answer, usage: USAGE } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('process.run', ((_: unknown, e: { argv: readonly string[] }) => {
    runs.push([...e.argv])
    if (e.argv[0] === 'edge-tts' && !edgeTts) throw new Error('spawn edge-tts ENOENT')
    const stdout = e.argv[0] === 'say' ? 'Kyoko               ja_JP    # こんにちは\nSamantha            en_US    # Hello! My name is Samantha.' : ''
    return { value: { exitCode: 0, stdout, stderr: '' } }
  }) as any)
  // The sound plays as a child of its own, so that switching read aloud off, which loads the plugin again,
  // stops it where it is.
  on('process.spawn', (async function* (_: unknown, e: { argv: readonly string[] }) {
    runs.push(['spawn', ...e.argv])
    return { value: { code: 0, signal: null } }
  }) as any)
  on('audio.speak', ((_: unknown, e: { text: string; voice?: string }) => {
    spoken.push(`${e.voice ?? '(default)'}: ${e.text}`)
    return { value: { synthesizer: 'say' } }
  }) as any)
  await $.prompt.submit({ text })
  await clock.advance(10)
  await clock.settle()
  await clock.advance(10)
  await clock.settle()
  return { runs, spoken }
}

test('level 4, read aloud on: the English that was sent is read in an English voice, then played', { options: { readAloud: true } }, async ($, on) => {
  const { runs } = await sendAloud($, on, JAPANESE, 'Is there a cooler name for this?')
  const tts = runs.find(r => r[0] === 'edge-tts') ?? []
  expect(tts).toContain('en-US-AriaNeural')
  expect(tts).toContain('Is there a cooler name for this?')
  const file = tts[tts.indexOf('--write-media') + 1]
  expect(runs.some(r => r[0] === 'spawn' && r[1] === 'afplay' && r[2] === file)).toBe(true)
})

test('level 2, read aloud on: the English shown under the message is read', { options: { readingLevel: '2', readAloud: true } }, async ($, on) => {
  const { runs } = await sendAloud($, on, JAPANESE, 'Is there a cooler name for this?')
  expect(runs.find(r => r[0] === 'edge-tts')).toContain('Is there a cooler name for this?')
})

test('an English message with a correction: the corrected sentence is read', { options: { readAloud: true } }, async ($, on) => {
  const { runs } = await sendAloud($, on, ENGLISH, 'I want to test the correction feature with this sentence.\n---\n- want to のあとは原形')
  expect(runs.find(r => r[0] === 'edge-tts')).toContain('I want to test the correction feature with this sentence.')
})

test('read aloud off, as with nothing set: no command is run', async ($, on) => {
  const { runs, spoken } = await sendAloud($, on, JAPANESE, 'Is there a cooler name for this?')
  expect(runs).toEqual([])
  expect(spoken).toEqual([])
})

test('without edge-tts a system voice of the learned language reads it', { options: { readAloud: true } }, async ($, on) => {
  const { spoken } = await sendAloud($, on, JAPANESE, 'Is there a cooler name for this?', false)
  expect(spoken).toEqual(['Samantha: Is there a cooler name for this?'])
})

// Seen in the author's link-life session with read aloud on: a background task's notification came in as a
// prompt, the plugin took it for a message typed in Japanese, and read its English aloud at length. At levels
// 3 and 4 it would have sent the notification to Claude in English in place of what it said.
const NOTIFICATION = '<task-notification>\n<task-id>a591f05f9dfd2df75</task-id>\n<summary>記事の下書きを書き終えました。読者役のテストも通っています。</summary>\n</task-notification>'

test('regression: a background task\'s notification is left alone: sent as it came, nothing said beside it, nothing read aloud', { options: { readAloud: true } }, async ($, on) => {
  const clock = mock.clock(on)
  let calls = 0
  const runs: string[][] = []
  let received: { text?: string; context?: readonly string[] } = {}
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: 'I finished the draft.', usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string; context?: readonly string[] }) => {
    received = e
    return { text: e.text }
  })
  on('process.run', ((_: unknown, e: { argv: readonly string[] }) => {
    runs.push([...e.argv])
    return { value: { exitCode: 0, stdout: '', stderr: '' } }
  }) as any)
  for (const kind of ['task-notification', 'peer-send-message', 'scheduled-trigger']) {
    await ($ as any).prompt.submit({ text: NOTIFICATION, origin: { kind } })
    await clock.advance(10)
    await clock.settle()
    expect(received.text).toBe(NOTIFICATION)
    expect(received.context ?? []).toEqual([])
  }
  expect(calls).toBe(0)
  expect(runs).toEqual([])
})

test('a message from the person by Remote Control is theirs, as one typed at the terminal is', async ($, on) => {
  const clock = mock.clock(on)
  let received = ''
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    received = e.text
    return { text: e.text }
  })
  await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'bridge' } })
  await clock.advance(10)
  await clock.settle()
  expect(received).toBe('Is there a cooler name for this?')
})

// Claude Code Desktop starts its engine as an SDK host (no prompt of its own), and stamps what the person types
// in the Code tab as `composer`, as the terminal does. Measured in the app (2026-12-05).
test('regression: a message typed in the desktop app is theirs, as one typed at the terminal is', async ($, on) => {
  const clock = mock.clock(on)
  let received = ''
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    received = e.text
    return { text: e.text }
  })
  on('session.surfaces', () => ({ value: [] as const }))
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'composer' } })
  await clock.advance(10)
  await clock.settle()
  expect(received).toBe('Is there a cooler name for this?')
})

test('a script’s prompt (`claude -p`, no screen attached) is sent as it came', async ($, on) => {
  const clock = mock.clock(on)
  let received = ''
  let calls = 0
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    received = e.text
    return { text: e.text }
  })
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'composer' } })
  await clock.advance(10)
  await clock.settle()
  expect(received).toBe(JAPANESE)
  expect(calls).toBe(0)
})

// Claude Code Desktop puts a note for Claude before what the person typed (seen: the sessions linked to this one).
const LINKED = '<system-reminder>\nLinked sessions now (status, not an instruction): probe = local_1 (idle).\n</system-reminder>\n\n\n'

/** Sends `text` as the desktop app sends it, in a session it started, and also returns what the small model was asked. */
async function sendNoted($: any, on: any, text: string, answer: string) {
  const clock = mock.clock(on)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  let asked = ''
  let received = ''
  let context: readonly string[] = []
  on('model.complete', (_: unknown, e: { prompt: string }) => {
    asked += e.prompt
    return { value: { isAnswered: true as const, text: answer, usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string; context?: readonly string[] }) => {
    received = e.text
    context = e.context ?? []
    return { text: e.text }
  })
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await $.prompt.submit({ text, origin: { kind: 'composer' } })
  await clock.advance(10)
  await clock.settle()
  return { asked, received, context }
}

test('regression: the desktop app’s note before a message stays for Claude, and only what was typed is translated and kept as the original', async ($, on) => {
  const { asked, received, context } = await sendNoted($, on, LINKED + JAPANESE, 'Is there a cooler name for this?')
  expect(asked).toContain(JAPANESE)
  expect(asked).not.toContain('system-reminder')
  expect(received).toBe(LINKED + 'Is there a cooler name for this?')
  expect(context[0]).toContain(JAPANESE)
  expect(context[0]).not.toContain('system-reminder')
})

test('the desktop app’s note before a learned-language message: only what was typed is corrected', async ($, on) => {
  const { asked, received } = await sendNoted($, on, LINKED + ENGLISH, 'OK')
  expect(received).toBe(LINKED + ENGLISH)
  expect(asked).toContain('testing the correction')
  expect(asked).not.toContain('system-reminder')
})

test('the correction of a message sent with the desktop app’s note before it is shown under that message', async ($, on) => {
  await sendNoted($, on, LINKED + ENGLISH, 'I want to test the correction feature with this sentence.\n---\n- want to + 原形')
  const ui = await $.ui.mount({
    plugin: 'cc-immerse',
    component: 'UserMessage',
    requestId: 'u1',
    surface: 'desktop',
    props: { text: LINKED + ENGLISH, origin: { kind: 'composer' }, isExpanded: false },
    viewport: { columns: 80, rows: 40 },
  })
  expect((await ui.find({ type: 'Text', text: /test the correction feature/ }))?.text).toContain('I want to test the correction feature with this sentence.')
  await ui.unmount()
})

// The row of a sent message as the desktop app's page asks for it (read from its code, 2026-12-08): the
// origin it gives is `sdk` whoever sent the message, where the terminal gives `composer`, and `isExpanded` is
// true. From the author's report that nothing showed under a sent message in the app. Away from a terminal
// `sdk` is the person's own row; a row that is not theirs says its real origin there.
const pageRow = (text: string) =>
  ({ plugin: 'cc-immerse', component: 'UserMessage', requestId: 'u1', surface: 'desktop', props: { text, origin: { kind: 'sdk' }, isExpanded: true }, viewport: { columns: 80, rows: 40 } }) as const

test('regression: in the desktop app, level 4: the row of a sent message shows what was typed and the English that was sent under it', async ($, on) => {
  await sendNoted($, on, LINKED + JAPANESE, 'Is there a cooler name for this?')
  const ui = await $.ui.mount(pageRow('Is there a cooler name for this?'))
  expect((await ui.find({ type: 'Text', text: /cooler name/ }))?.text).toBe('Is there a cooler name for this?')
  expect(await ui.find({ type: 'Text', text: /↳/ })).toBeDefined()
  await ui.unmount()
})

// The engine writes a sent message back to the app as it went (`--replay-user-messages`: the English), and the
// page had the message as typed before that. Which of the two its row holds was not measured: either way the
// row reads as typed, the English that was sent under it.
test('in the desktop app, level 4: a row that still holds the message as typed has the English that was sent under it', async ($, on) => {
  await sendNoted($, on, LINKED + JAPANESE, 'Is there a cooler name for this?')
  const ui = await $.ui.mount(pageRow(JAPANESE))
  expect((await ui.find({ type: 'Text', text: /cooler name/ }))?.text).toBe('Is there a cooler name for this?')
  expect(await ui.find({ type: 'Text', text: /EN ▸/ })).toBeUndefined()
  await ui.unmount()
})

// Seen in the real app (2026-12-11): two messages typed while Claude was working went as one, a blank line
// between them, and the page kept a row for each as typed. Neither row's text was the message's, so neither
// had a line. The English that was sent goes under the last of them.
test('regression: in the desktop app, level 4: two messages that went as one have the English that was sent under the last row', async ($, on) => {
  const second = 'もっと短くしてほしい'
  await sendNoted($, on, `${JAPANESE}\n\n${second}`, 'Is there a cooler name for this? I want it shorter.')
  const last = await $.ui.mount(pageRow(second))
  expect((await last.find({ type: 'Text', text: /cooler name/ }))?.text).toBe('Is there a cooler name for this? I want it shorter.')
  await last.unmount()
  const first = await $.ui.mount({ ...pageRow(JAPANESE), requestId: 'u0' })
  expect(await first.find({ type: 'Text', text: /↳/ })).toBeUndefined()
  await first.unmount()
})

test('regression: in the desktop app, level 1: a message sent as typed has its English under it', { options: { readingLevel: '1' } }, async ($, on) => {
  await sendNoted($, on, JAPANESE, 'Is there a cooler name for this?')
  const ui = await $.ui.mount(pageRow(JAPANESE))
  expect((await ui.find({ type: 'Text', text: /cooler name/ }))?.text).toBe('EN ▸ Is there a cooler name for this?')
  await ui.unmount()
})

test('regression: in the desktop app, level 1: an English message has its correction under it', { options: { readingLevel: '1' } }, async ($, on) => {
  await sendNoted($, on, ENGLISH, 'I want to test the correction feature with this sentence.\n---\n- want to + 原形')
  const ui = await $.ui.mount(pageRow(ENGLISH))
  expect((await ui.find({ type: 'Text', text: /test the correction feature/ }))?.text).toContain('I want to test the correction feature with this sentence.')
  expect((await ui.find({ type: 'Text', text: /原形/ }))?.text).toContain('want to + 原形')
  await ui.unmount()
})

// Found by a second reader of the change (2026-12-08). The line under a row is kept by the row's text: a
// sentence sent again another way must not keep the line of the time before.
test('in the desktop app, a sentence sent in English once and then as typed (the English could not be made) does not keep the English under it', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  let isUp = true
  on('model.complete', () => ({ value: isUp ? { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } : { isAnswered: false as const, reason: 'overloaded' } }) as any)
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'composer' } })
  await clock.advance(10)
  await clock.settle()
  isUp = false
  const AGAIN = `${JAPANESE}？`
  await ($ as any).prompt.submit({ text: AGAIN, origin: { kind: 'composer' } })
  await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'composer' } })
  await clock.advance(10)
  await clock.settle()
  const ui = await $.ui.mount(pageRow(JAPANESE))
  expect(await ui.find({ type: 'Text', text: /cooler name/ })).toBeUndefined()
  await ui.unmount()
})

// A row that is not the person's own has no line, though its text be one the person once sent: at the
// terminal a row says where it came from; an app's page says so for every row but the person's own (`sdk`).
for (const [surface, origin] of [['terminal', 'peer'], ['terminal', 'task-notification'], ['desktop', 'peer'], ['desktop', 'scheduled-trigger']] as const) {
  test(`a ${origin} row on the ${surface} screen whose text is one the person once sent is left as it came`, async ($, on) => {
    const clock = mock.clock(on)
    on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
    on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
    await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'composer' } })
    await clock.advance(10)
    await clock.settle()
    const ui = await $.ui.mount({ ...typedMessage('Is there a cooler name for this?'), surface, props: { text: 'Is there a cooler name for this?', origin: { kind: origin }, isExpanded: true } } as any)
    expect(await ui.find({ type: 'Text', text: /↳/ })).toBeUndefined()
    await ui.unmount()
  })
}

test('a message from the phone at the terminal has its line under it, as one typed there has', async ($, on) => {
  const clock = mock.clock(on)
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'bridge' } })
  await clock.advance(10)
  await clock.settle()
  const ui = await $.ui.mount({ ...typedMessage('Is there a cooler name for this?'), props: { text: 'Is there a cooler name for this?', origin: { kind: 'bridge' }, isExpanded: false } })
  expect(await ui.find({ type: 'Text', text: /↳/ })).toBeDefined()
  await ui.unmount()
})

test('regression: in the desktop app the line above the prompt box goes once the message is sent', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.edit', (_: unknown, e: { text: string; cursor: number }) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  // The app reports the box as the person types (a conversion once it is confirmed).
  await ($ as any).prompt.edit({ origin: { kind: 'composer' }, text: JAPANESE, cursor: JAPANESE.length, start: JAPANESE.length, end: JAPANESE.length, inputText: '' })
  await clock.advance(3000)
  await clock.settle()
  const typing = await $.ui.mount(band)
  expect(await typing.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
  await typing.unmount()
  // Sent: the app empties its box, and does not say so to the engine.
  await ($ as any).prompt.submit({ text: JAPANESE, origin: { kind: 'composer' } })
  await clock.advance(3000)
  await clock.settle()
  const sent = await $.ui.mount(band)
  expect(await sent.find({ type: 'Text', text: /cooler name/ })).toBe(undefined)
  await sent.unmount()
})

test('regression: in the desktop app a draft being converted (Japanese input) shows its English above the box, though the app reports nothing until the conversion is confirmed', async ($, on) => {
  const clock = mock.clock(on)
  // The app's composer as the page reads it. Empty as the screen attaches; then the person starts converting.
  let box = ''
  let reads = 0
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.detach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.read', () => {
    reads++
    return { value: { text: box, cursor: box.length } }
  })
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  await clock.advance(1000)
  await clock.settle()
  // The text being converted is in the box; the app reports no edit until the conversion is confirmed.
  box = JAPANESE
  await clock.advance(3000)
  await clock.settle()
  const typing = await $.ui.mount(band)
  expect(await typing.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
  await typing.unmount()
  // The session leaves the screen: the box is not read while no page holds it (a read then answers an empty box).
  await ($ as any).session.detach({ surface: 'desktop', clientId: 'desktop:default', reason: 'detached' })
  box = ''
  const before = reads
  await clock.advance(3000)
  await clock.settle()
  expect(reads).toBe(before)
  const away = await $.ui.mount(band)
  expect(await away.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
  await away.unmount()
})

test('in the desktop app the line above the box does not come back for a message just sent, read before the app has emptied its box', async ($, on) => {
  const clock = mock.clock(on)
  let box = ''
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  await clock.advance(1000)
  await clock.settle()
  box = JAPANESE
  await clock.advance(3000)
  await clock.settle()
  // One more character, and sent before the box was read again; the box still holds it for a moment.
  box = `${JAPANESE}？`
  await ($ as any).prompt.submit({ text: box, origin: { kind: 'composer' } })
  await clock.advance(3000)
  await clock.settle()
  const sent = await $.ui.mount(band)
  expect(await sent.find({ type: 'Text', text: /cooler name/ })).toBe(undefined)
  await sent.unmount()
})

test('regression: loaded again in the desktop app (a setting written from the list) with the page on screen but not yet listed, the plugin comes back on as the page draws', async ($, on) => {
  const clock = mock.clock(on)
  let box = ''
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  // Seen in the app on 2026-12-05: a load with the page attached heard `[]` here.
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  // The page asks for the band, as it does while the session is on screen.
  const first = await $.ui.mount(band)
  await first.unmount()
  await clock.advance(1000)
  await clock.settle()
  box = JAPANESE
  await clock.advance(3000)
  await clock.settle()
  const typing = await $.ui.mount(band)
  expect(await typing.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
  await typing.unmount()
})

test('loaded again in the desktop app, a band asked for before the start is heard switches the plugin on as a desktop one', async ($, on) => {
  const clock = mock.clock(on)
  let box = ''
  let filled = 0
  // The session's state outlives the reload: the list was open as the setting was written.
  const state = new Map<string, unknown>([['menu', { view: 'main', cursor: 'level' }]])
  on('state.get', ((_: unknown, e: { key: string; id?: string }) => ({ value: { value: state.get(`${e.key}/${e.id ?? ''}`) ?? state.get(e.key), version: 1 } })) as any)
  on('state.set', ((_: unknown, e: { key: string; id?: string; value: unknown }) => {
    state.set(e.id ? `${e.key}/${e.id}` : e.key, e.value)
    return { value: { version: 2 } }
  }) as any)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
  on('prompt.fill', () => {
    filled++
    return { isFilled: true }
  })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  // A setting written from the list loaded the plugin again; the page asks for the band before the start is heard.
  const first = await $.ui.mount(band)
  await first.unmount()
  await clock.advance(100)
  await clock.settle()
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  // The list is closed; the band is drawn again without it.
  state.set('menu', null)
  const closed = await $.ui.mount(band)
  await closed.unmount()
  box = JAPANESE
  await clock.advance(3000)
  await clock.settle()
  const typing = await $.ui.mount(band)
  expect(await typing.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
  await typing.unmount()
  // The person's box in the app is theirs: the list's line is never put in it.
  expect(filled).toBe(0)
})

test('in the desktop app a read of the box answered after the message went brings no line back', async ($, on) => {
  const clock = mock.clock(on)
  const SENT = `${JAPANESE}？`
  let box = ''
  let hold: ((v: unknown) => void) | undefined
  let isHeld = false
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('prompt.read', async () => {
    const text = box
    if (isHeld) {
      isHeld = false
      await new Promise(resolve => (hold = resolve))
    }
    return { value: { text, cursor: text.length } }
  })
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  await clock.advance(1000)
  await clock.settle()
  // A read of the draft as it stood is under way as the finished message is sent; it answers after the send.
  box = JAPANESE
  isHeld = true
  await clock.advance(300)
  box = SENT
  await ($ as any).prompt.submit({ text: SENT, origin: { kind: 'composer' } })
  hold?.(undefined)
  // The app has not emptied its box yet.
  await clock.advance(3000)
  await clock.settle()
  const sent = await $.ui.mount(band)
  expect(await sent.find({ type: 'Text', text: /cooler name/ })).toBe(undefined)
  await sent.unmount()
})

test('a desktop screen attaching while the plugin starts sets it going once', async ($, on) => {
  let registered = 0
  let answer = () => {}
  const listed = new Promise<void>(resolve => (answer = resolve))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  // The roster is asked for at the start, and answers only after the page has attached.
  on('session.surfaces', async () => {
    await listed
    return { value: ['desktop'] as const }
  })
  on('command.register', () => {
    registered++
    return { value: { command: 'immerse' } }
  })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  const starting = ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  answer()
  await starting
  expect(registered).toBe(1)
})

test('loaded again by a pick on a page, the form is drawn while the start still waits on the screens', async ($, on) => {
  // Fable's review, 2026-12-05: the start switched the plugin off while it asked for the screens, and a band
  // drawn meanwhile was drawn empty, with nothing to draw it again.
  let answer = () => {}
  const listed = new Promise<void>(resolve => (answer = resolve))
  const state = new Map<string, unknown>([['menu', { view: 'main', page: 0 }]])
  on('state.get', ((_: unknown, e: { key: string }) => ({ value: { value: state.get(e.key), version: 1 } })) as any)
  on('state.set', ((_: unknown, e: { key: string; value: unknown }) => {
    state.set(e.key, e.value)
    return { value: { version: 2 } }
  }) as any)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.surfaces', async () => {
    await listed
    return { value: ['desktop'] as const }
  })
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  const starting = ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  const ui = await $.ui.mount(band)
  expect((await ui.findAll({ type: 'Button' })).length).toBe(6)
  await ui.unmount()
  answer()
  await starting
})

test('the box is not read once the page has left, even while the roster still lists it as it goes', async ($, on) => {
  const clock = mock.clock(on)
  let reads = 0
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.detach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: ['desktop'] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('prompt.read', () => {
    reads++
    return { value: { text: '', cursor: 0 } }
  })
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await clock.advance(1000)
  await clock.settle()
  await ($ as any).session.detach({ surface: 'desktop', clientId: 'desktop:default', reason: 'detached' })
  const before = reads
  await clock.advance(3000)
  await clock.settle()
  expect(reads).toBe(before)
})

test('loaded again with two pages on screen, one leaving leaves the box read for the other: the pages outlive the load', async ($, on) => {
  // Fable's review, 2026-12-05: a setting written reloads the module, and the pages it knew were in a variable of it.
  const clock = mock.clock(on)
  let reads = 0
  const state = new Map<string, unknown>([['pages', ['desk-a', 'desk-b']]])
  on('state.get', ((_: unknown, e: { key: string }) => ({ value: { value: state.get(e.key), version: 1 } })) as any)
  on('state.set', ((_: unknown, e: { key: string; value: unknown }) => {
    state.set(e.key, e.value)
    return { value: { version: 2 } }
  }) as any)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.detach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: ['desktop'] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('prompt.read', () => {
    reads++
    return { value: { text: '', cursor: 0 } }
  })
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await clock.advance(1000)
  await clock.settle()
  await ($ as any).session.detach({ surface: 'desktop', clientId: 'desk-a', reason: 'detached' })
  const before = reads
  await clock.advance(3000)
  await clock.settle()
  expect(reads).toBeGreaterThan(before)
})

test('at the terminal, a message from the phone leaves the line above the box for the draft still being typed', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.edit', (_: unknown, e: { text: string; cursor: number }) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  await ($ as any).session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'terminal', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  await ($ as any).prompt.edit({ origin: { kind: 'composer' }, text: JAPANESE, cursor: JAPANESE.length, start: JAPANESE.length, end: JAPANESE.length, inputText: '' })
  await clock.advance(3000)
  await clock.settle()
  await ($ as any).prompt.submit({ text: 'Run the tests again please.', origin: { kind: 'bridge' } })
  await clock.advance(3000)
  await clock.settle()
  const ui = await $.ui.mount(band)
  expect(await ui.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
  await ui.unmount()
})

test('regression: a line above the box kept from before the plugin loaded again goes, once nothing is being typed', async ($, on) => {
  const clock = mock.clock(on)
  // Kept in the session's state, which outlives a reload; the box it came from was sent long ago (seen in the desktop app).
  let draft: unknown = { src: 'このテストの結果を短く教えてください', english: 'Please tell me the result of this test briefly.', status: 'done', label: 'EN', sends: true }
  on('state.get', ((_: unknown, e: { key: string }) => ({ value: { value: e.key === 'draft' ? draft : undefined, version: 1 } })) as any)
  on('state.set', ((_: unknown, e: { key: string; value: unknown }) => {
    if (e.key === 'draft') draft = e.value
    return { value: { version: 2 } }
  }) as any)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: ['desktop'] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await clock.advance(3000)
  await clock.settle()
  expect(draft ?? null).toBe(null)
})

test('a line above the box for a draft still in it stays when the plugin loads again (a setting changed)', async ($, on) => {
  const clock = mock.clock(on)
  let calls = 0
  let draft: unknown = { src: JAPANESE, english: 'Is there a cooler name for this?', status: 'done', label: 'EN', sends: true }
  on('state.get', ((_: unknown, e: { key: string }) => ({ value: { value: e.key === 'draft' ? draft : undefined, version: 1 } })) as any)
  on('state.set', ((_: unknown, e: { key: string; value: unknown }) => {
    if (e.key === 'draft') draft = e.value
    return { value: { version: 2 } }
  }) as any)
  on('model.complete', () => {
    calls++
    return { value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }
  })
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: ['desktop'] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('prompt.read', () => ({ value: { text: JAPANESE, cursor: JAPANESE.length } }))
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await clock.advance(3000)
  await clock.settle()
  expect((draft as { src?: string } | null)?.src).toBe(JAPANESE)
  expect(calls).toBe(0)
})

test('in the desktop app a message from the phone leaves the line above the box for the draft still in it', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: [] as const }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', () => ({ value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }))
  on('prompt.edit', (_: unknown, e: { text: string; cursor: number }) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await ($ as any).session.start({ cwd: '/', surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  const band = { plugin: 'cc-immerse', component: 'AbovePrompt', requestId: 'above-prompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 140, scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const
  await ($ as any).prompt.edit({ origin: { kind: 'composer' }, text: JAPANESE, cursor: JAPANESE.length, start: JAPANESE.length, end: JAPANESE.length, inputText: '' })
  await clock.advance(3000)
  await clock.settle()
  await ($ as any).prompt.submit({ text: 'Run the tests again please.', origin: { kind: 'bridge' } })
  await clock.advance(3000)
  await clock.settle()
  const ui = await $.ui.mount(band)
  expect(await ui.find({ type: 'Text', text: /cooler name/ })).toBeDefined()
  await ui.unmount()
})

test('at the terminal a message that begins with a note of its own is the person’s, all of it', async ($, on) => {
  const clock = mock.clock(on)
  let received = ''
  let asked = ''
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'immerse' } }))
  on('model.complete', (_: unknown, e: { prompt: string }) => {
    asked += e.prompt
    return { value: { isAnswered: true as const, text: 'Is there a cooler name for this?', usage: USAGE } }
  })
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    received = e.text
    return { text: e.text }
  })
  await ($ as any).session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await ($ as any).prompt.submit({ text: LINKED + JAPANESE, origin: { kind: 'composer' } })
  await clock.advance(10)
  await clock.settle()
  expect(asked).toContain('system-reminder')
  expect(received).toBe('Is there a cooler name for this?')
})
