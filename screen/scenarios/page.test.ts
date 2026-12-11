// Claude Code Desktop as it draws: the trees the app's engine gives (desktop.ts) drawn by the app's own
// drawing code in a headless Chrome (page.ts), a picture each in screen/out/, light and dark. From the
// author's ask (2026-12-07) that what the app shows be seen and fixed without them at the screen. A check
// reads what the page laid out: the rows, the buttons, and whether any of it is out of sight. The pictures
// show the rest: look at them.

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'

import { ASKS, buttonsOf, desktopEngine, openDesktop, textsOf } from '../desktop'
import type { Desktop, Node } from '../desktop'
import { appBundle, chromeFor, openPage, pageAsks } from '../page'
import type { Page } from '../page'

setDefaultTimeout(180000)

const FIRST = 'The build passed on the main branch.'
const FIRST_JA = 'main ブランチでビルドが通りました。'
const SECOND = 'Two tests are still slow.'
const SECOND_JA = 'テストが2つまだ遅いままです。'
const REPLY = `${FIRST}\n\n${SECOND}`
const TYPED = 'ビルドの状態を教えてください。'
const ENGLISH = 'Tell me the status of the build.'
const LONG_JA = 'ビルドは main ブランチで通りましたが、統合テストのうち2つが30秒を超えていて、CI 全体の時間の半分近くを占めています。'
const LONG_EN = 'The build passed on main, but two of the integration tests take over 30 seconds and account for nearly half of the whole CI time.'
const TABLE = '| テスト | 時間 |\n| --- | --- |\n| 統合 A | 34秒 |\n| 統合 B | 31秒 |'
const TABLE_EN = '| Test | Time |\n| --- | --- |\n| Integration A | 34 s |\n| Integration B | 31 s |'

const it = desktopEngine() && appBundle() && chromeFor() ? test : test.skip
let d: Desktop | undefined
const pages: Page[] = []

beforeAll(async () => {
  if (!(desktopEngine() && appBundle() && chromeFor())) return
  for (const mode of ['dark', 'light'] as const) pages.push(await openPage({ mode }))
  d = await openDesktop({ columns: pages[0].columns, script: { replies: [REPLY, REPLY], small: { translate: { [FIRST]: FIRST_JA, [SECOND]: SECOND_JA }, toTarget: { [TYPED]: ENGLISH } }, smallDelayMs: 200 } })
  await d.attach()
})
afterAll(async () => {
  await d?.close()
  for (const page of pages) await page.close()
})

/** Draws a tree on every page and checks what every page shows of it. */
async function drawn(name: string, component: 'AbovePrompt' | 'AssistantMessage' | 'UserMessage', tree: Node | null, on = pages) {
  const all = []
  for (const page of on) {
    const shown = await page.draw(name, component, tree)
    expect(shown.isNowrap).toBe(true)
    expect(shown.isCut).toBe(false)
    expect(shown.rewrapped).toEqual([])
    all.push(shown)
  }
  return all[0]
}

const reply = () => d!.reply('msg-1', REPLY)

// Every check on the app asks the engine as the page asks it. What the page asks with is read from the app's
// own code here: when an update changes it, this fails, and the stand-in (desktop.ts) follows.
const withApp = appBundle() ? test : test.skip
withApp('the stand-in for the page asks with what the page\'s code asks with', async () => {
  expect(ASKS).toEqual(await pageAsks())
})

it('a reply is drawn whole, and opened it shows the Japanese under each block', async () => {
  const closed = await drawn('reply', 'AssistantMessage', await reply())
  expect(closed.lines).toContain(FIRST)
  expect(closed.lines.some(line => line.includes('ALL JA OPEN'))).toBe(true)
  await d!.press(buttonsOf(await reply()).find(b => b.props?.key === 'all-open')!)
  const tree = await d!.shown({ reply: 'msg-1', text: REPLY }, t => textsOf(t).some(line => line.includes(SECOND_JA)), 'the Japanese never opened')
  const opened = await drawn('reply-open', 'AssistantMessage', tree)
  expect(opened.lines.some(line => line.includes(FIRST_JA))).toBe(true)
})

it('the settings form fits the band the app gives it, on every view', async () => {
  await d!.send('/immerse')
  const main = await d!.shown('band', t => textsOf(t).includes('Immerse settings'), 'the form never showed')
  const shown = await drawn('settings', 'AbovePrompt', main)
  expect(shown.buttons.some(label => label.includes('Close'))).toBe(true)
  expect(shown.buttons.some(label => label.includes('Read aloud'))).toBe(true)

  await d!.press(buttonsOf(main).find(b => String(b.props?.label).startsWith('Level'))!)
  const level = await d!.shown('band', t => textsOf(t).some(line => line.includes('Back')), 'Level never opened')
  expect((await drawn('settings-level', 'AbovePrompt', level)).buttons.some(label => label.includes('Level 4'))).toBe(true)

  await d!.press(buttonsOf(level).find(b => String(b.props?.label).includes('Back'))!)
  const back = await d!.shown('band', t => textsOf(t).some(line => line.startsWith('Your language')), 'Back never went back')
  await d!.press(buttonsOf(back).find(b => String(b.props?.label).startsWith('Your language'))!)
  const languages = await d!.shown('band', t => textsOf(t).some(line => line.includes('More')), 'the languages never opened')
  expect((await drawn('settings-languages', 'AbovePrompt', languages)).buttons.some(label => label.includes('More'))).toBe(true)
})

it('while a Japanese draft is typed its English shows above the box, and the sent message has the English under it', async () => {
  // The form left open by the check before is closed first: while it is open the band is the form.
  for (let form = await d!.band(); textsOf(form).some(line => line.startsWith('Immerse settings')); form = await d!.band()) {
    await d!.press(buttonsOf(form).find(b => b.props?.hotkey === '0')!)
    await Bun.sleep(300)
  }
  await d!.edit(TYPED)
  const typing = await d!.shown('band', t => textsOf(t).some(line => line.includes(ENGLISH)), 'the English of the draft never showed')
  expect((await drawn('typing', 'AbovePrompt', typing)).lines.some(line => line.includes(ENGLISH))).toBe(true)
  await d!.send(TYPED)
  // The engine writes the message back as it went, the English; the page had it as typed. Either row reads the same.
  for (const [name, text] of [['sent', ENGLISH], ['sent-as-typed', TYPED]] as const) {
    const sent = await d!.shown({ sent: `user-${name}`, text }, t => textsOf(t).some(line => line.includes('↳')), `the sent message (${name}) got no line under it`)
    expect((await drawn(name, 'UserMessage', sent)).lines.join(' ')).toContain(ENGLISH)
  }
})

it('at level 2 a Japanese reply has its English under it, its table too, and nothing runs off the page', async () => {
  const two = await openDesktop({
    columns: pages[0].columns,
    options: { readingLevel: '2' },
    script: { replies: [`${LONG_JA}\n\n${TABLE}`], small: { translateBack: { [LONG_JA]: LONG_EN }, tableBack: { [TABLE]: TABLE_EN } }, smallDelayMs: 200 },
  })
  try {
    await two.attach()
    const tree = await two.shown({ reply: 'msg-2', text: `${LONG_JA}\n\n${TABLE}` }, t => textsOf(t).some(line => line.includes('nearly half')) && textsOf(t).some(line => line.includes('Integration A')), 'the English never came beside the Japanese')
    const shown = await drawn('level-2', 'AssistantMessage', tree)
    expect(shown.lines.some(line => line.includes('統合 A'))).toBe(true)
  } finally {
    await two.close()
  }
})

it('at level 3 on a wide page a paragraph and a table each have the Japanese beside them', async () => {
  const wide = await openPage({ width: 1100 })
  const three = await openDesktop({
    columns: wide.columns,
    options: { readingLevel: '3' },
    script: { replies: [`${LONG_EN}\n\n${TABLE_EN}`], small: { translate: { [LONG_EN]: LONG_JA }, table: { [TABLE_EN]: TABLE } } },
  })
  try {
    await three.attach()
    const tree = await three.shown({ reply: 'msg-3', text: `${LONG_EN}\n\n${TABLE_EN}` }, t => textsOf(t).some(line => line.includes('半分')) && textsOf(t).some(line => line.includes('統合 A')), 'the Japanese never came beside the English')
    expect(JSON.stringify(tree)).toContain('tables-beside-1')
    await drawn('level-3-wide', 'AssistantMessage', tree, [wide])
  } finally {
    await three.close()
    await wide.close()
  }
})
