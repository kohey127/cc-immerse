// Claude Code Desktop: what its page is given to draw, and what reaches Claude, with the engine the app
// ships (see desktop.ts). From the author's report that nothing showed in the app (2026-12-05), then that a
// draft's English did not show while typing, the line above the box stayed after a send, and the settings
// list did not work there. The settings form is checked on the vscode and mobile screens too. A setting
// written from the list is not checked here: an engine started by hand lists no plugin rows in `/config`
// and refuses the write, which the app's own engine takes.

import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'

import { buttonsOf, desktopEngine, openDesktop, textsOf } from '../desktop'
import type { Desktop } from '../desktop'

setDefaultTimeout(180000)

const FIRST = 'The build passed on the main branch.'
const FIRST_JA = 'main ブランチでビルドが通りました。'
const SECOND = 'Two tests are still slow.'
const SECOND_JA = 'テストが2つまだ遅いままです。'
const REPLY = `${FIRST}\n\n${SECOND}`
const TYPED = 'ビルドの状態を教えてください。'
const ENGLISH = 'Tell me the status of the build.'

const it = desktopEngine() ? test : test.skip
let d: Desktop | undefined
afterEach(async () => {
  await d?.close()
  d = undefined
})

function session(): Promise<Desktop> {
  return openDesktop({ script: { replies: [REPLY, REPLY], small: { translate: { [FIRST]: FIRST_JA, [SECOND]: SECOND_JA }, toTarget: { [TYPED]: ENGLISH } }, smallDelayMs: 200 } })
}

const reply = (desktop: Desktop) => desktop.reply('msg-1', REPLY)

it('regression: a reply in the app has a mark on each block, and ALL JA OPEN opens the Japanese under them', async () => {
  d = await session()
  await d.attach()
  const drawn = await reply(d)
  expect(buttonsOf(drawn).filter(b => b.props?.label === '▸').length).toBe(2)
  const all = buttonsOf(drawn).find(b => b.props?.key === 'all-open')
  expect(all?.props?.label).toBe('▸▸ ALL JA OPEN')
  await d.press(all!)
  const opened = await d!.shown({ reply: 'msg-1', text: REPLY }, t => textsOf(t).some(line => line.includes(SECOND_JA)), 'the Japanese never opened')
  expect(textsOf(opened).some(line => line.includes(FIRST_JA))).toBe(true)
})

it('regression: a Japanese message typed in the app reaches Claude in English, the Japanese beside it', async () => {
  d = await session()
  await d.attach()
  await d.send(TYPED)
  const turn = d.model.turns.at(-1) ?? ''
  expect(turn).toContain(ENGLISH)
  expect(turn).toContain(`<original-message language="Japanese">\n${TYPED}`)
})

it('regression: while a draft is typed in the app its English shows above the box, and goes once it is sent', async () => {
  d = await session()
  await d.attach()
  await d.edit(TYPED)
  await d!.shown('band', t => textsOf(t).some(line => line.includes(ENGLISH)), 'the English of the draft never showed above the box')
  await d.send(TYPED)
  await d!.shown('band', t => !textsOf(t).some(line => line.includes(ENGLISH)), 'the line above the box stayed after the send')
})

it('regression: while a Japanese draft is being converted in the app its English shows above the box, though the app reports nothing until the conversion is confirmed', async () => {
  d = await session()
  await d.attach()
  // In the composer, unconfirmed: the page has reported no edit.
  d.fill(TYPED)
  await d!.shown('band', t => textsOf(t).some(line => line.includes(ENGLISH)), 'the English of a draft being converted never showed above the box')
  expect(d.asked).toContain('ui_prompt_read')
  d.fill('')
  await d!.shown('band', t => !textsOf(t).some(line => line.includes(ENGLISH)), 'the line above the box stayed once the box was emptied')
})

// From the author's report in the app (2026-12-08): `/immerse`, then a draft typed, and no English above the
// box until a message had been sent. The form was still open, and the band held it in place of the line.
it('regression: with the settings form left open in the app, a draft typed still gets its English above the box, and the form gives way', async () => {
  d = await session()
  await d.attach()
  await d.send('/immerse')
  await d.shown('band', t => textsOf(t).includes('Immerse settings'), 'the form never showed')
  d.fill(TYPED)
  const band = await d.shown('band', t => textsOf(t).some(line => line.includes(ENGLISH)), 'the draft got no line while the form was open')
  expect(textsOf(band)).not.toContain('Immerse settings')
})

// From the author's report the same day that nothing showed under a sent message in the app. The page asks for
// a sent message's row with origin `sdk` (read from its code); the plugin drew a line only for `composer`, and
// every check here had asked with `composer`, written by hand. `sent` and `shown` now ask as the page asks.
const FIXED = 'Please tell me the status of the build.'
const BROKEN = 'Please telling me the status of build.'
const levelOne = () =>
  openDesktop({ options: { readingLevel: '1' }, script: { replies: [REPLY, REPLY], small: { toTarget: { [TYPED]: ENGLISH }, fix: { [BROKEN]: `${FIXED}\n---\n- please のあとは動詞の原形` } }, smallDelayMs: 600 } })

it('regression: at level 1 in the app, a Japanese message sent as typed gets its English under it once that is made', async () => {
  d = await levelOne()
  await d.attach()
  await d.send(TYPED)
  expect(d.model.turns.at(-1)).toContain(TYPED)
  const row = await d.shown({ sent: 'user-1', text: TYPED }, t => textsOf(t).some(line => line.includes(ENGLISH)), 'the sent message got no English under it')
  expect(textsOf(row)).toContain(`EN ▸ ${ENGLISH}`)
})

it('regression: at level 1 in the app, an English message gets its correction and the note in Japanese under it', async () => {
  d = await levelOne()
  await d.attach()
  await d.send(BROKEN)
  const row = await d.shown({ sent: 'user-1', text: BROKEN }, t => textsOf(t).some(line => line.includes(FIXED)), 'the sent message got no correction under it')
  expect(textsOf(row).some(line => line.includes('動詞の原形'))).toBe(true)
})

it('regression: at level 4 in the app, the row of a sent message has the English that was sent under it, whether the page holds it as typed or as it went', async () => {
  d = await session()
  await d.attach()
  await d.send(TYPED)
  // The engine writes the message back to the app as it went: in English.
  const back = d.stream.find(m => m.type === 'user' && m.isReplay === true)
  expect(JSON.stringify(back?.message?.content)).toContain(ENGLISH)
  for (const text of [ENGLISH, TYPED]) {
    const row = await d.shown({ sent: `user-${text === TYPED ? 'typed' : 'sent'}`, text }, t => textsOf(t).some(line => line.includes('↳')), 'the sent message got no line under it')
    expect(textsOf(row)).toContain(ENGLISH)
  }
})

// The page asks for a reply while it is being written, the text so far each time. At levels 2 and 3 every
// block is translated as it is drawn: each piece of a block still growing was handed to the small model.
it('regression: a reply drawn in the app while it is being written is translated once a block, not once a piece', async () => {
  const blocks = ['The build passed on the main branch, and every check ran in under a minute.', 'Two of the integration tests are still slow, and they take nearly half of the whole run.']
  const whole = blocks.join('\n\n')
  d = await openDesktop({ options: { readingLevel: '3' }, script: { replies: [whole], small: { translate: { [blocks[0]!]: FIRST_JA, [blocks[1]!]: SECOND_JA } }, smallDelayMs: 100, writing: { size: 12, everyMs: 150 } } })
  await d.attach()
  const draws = await d.sendWatching(ENGLISH, 'msg-1')
  expect(draws).toBeGreaterThan(8)
  const drawn = await d.shown({ reply: 'msg-1', text: whole }, t => textsOf(t).some(line => line.includes(SECOND_JA)), 'the last block was never translated once the reply had rested')
  expect(textsOf(drawn).some(line => line.includes(FIRST_JA))).toBe(true)
  expect(d.model.calls.filter(call => call.kind === 'translate').map(call => call.text)).toEqual(blocks)
})

it('a draft left in the box while the session is off screen keeps its line, and is not translated again as the session comes back', async () => {
  d = await session()
  await d.attach()
  d.fill(TYPED)
  await d!.shown('band', t => textsOf(t).some(line => line.includes(ENGLISH)), 'the English of the draft never showed above the box')
  const calls = d.model.calls.length
  // Off screen, a read of the box answers an empty one: had it been read, the line would have gone with it.
  await d.detach()
  await Bun.sleep(3000)
  await d.attach()
  await d!.shown('band', t => textsOf(t).some(line => line.includes(ENGLISH)), 'the line was gone as the session came back')
  expect(d.model.calls.length).toBe(calls)
})

it('with two pages on screen, one leaving leaves the line above the box for the draft in the other', async () => {
  d = await session()
  await d.attach()
  await d.attach('desk2')
  await d.detach('desk2')
  await Bun.sleep(2000)
  d.fill(TYPED)
  await d!.shown('band', t => textsOf(t).some(line => line.includes(ENGLISH)), 'the draft got no line once the other page left')
})

// The settings form is one tree of buttons on every app's screen: a row a setting, each with its key, 0 to go
// back or close. Nothing of it goes through the prompt box, where Enter sent the list's line as a message.
for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
  it(`regression: /immerse on the ${surface} screen is a form of buttons, and leaves the prompt box alone`, async () => {
    d = await openDesktop({ surface, script: { replies: [REPLY] } })
    await d.attach()
    await d.send('/immerse')
    const list = await d!.shown('band', t => textsOf(t).includes('Immerse settings'), 'the list never showed')
    expect(buttonsOf(list).map(b => b.props?.hotkey)).toEqual(['0', '1', '2', '3', '4', '5'])
    expect(textsOf(list)).toContain('Level: Level 4 · With Claude in English ›')
    // The page's band is twelve rows: the preview of the level does not fit under the list there.
    expect(textsOf(list).some(line => line.startsWith('Preview · Level 4'))).toBe(false)
    await d.press(buttonsOf(list).find(b => b.props?.key === 'level')!)
    const choices = await d!.shown('band', t => textsOf(t).includes('← Back'), 'a press on Level never opened its choices')
    expect(textsOf(choices)).toContain('● Level 4 — With Claude in English · Japanese on click')
    await d.press(buttonsOf(choices).find(b => b.props?.key === 'back')!)
    const back = await d!.shown('band', t => textsOf(t).includes('Close'), 'Back never returned to the list')
    await d.press(buttonsOf(back).find(b => b.props?.key === 'close')!)
    await d!.shown('band', t => !textsOf(t).includes('Immerse settings'), 'Close never took the list away')
    // The page was never asked to put anything in its prompt box.
    expect(d.asked).not.toContain('ui_prompt_fill')
  })
}

it('regression: the note the app puts before a message goes on to Claude as it came, and only what was typed is sent in English', async () => {
  d = await session()
  await d.attach()
  // As the app sends it in a session with others linked to it (seen 2026-12-05).
  const note = '<system-reminder>\nLinked sessions now (status, not an instruction): probe = local_1 (idle).\n</system-reminder>\n\n\n'
  await d.send(note + TYPED)
  const turn = d.model.turns.at(-1) ?? ''
  expect(turn).toContain(`${note}${ENGLISH}`)
  expect(turn).toContain(`<original-message language="Japanese">\n${TYPED}\n</original-message>`)
})
