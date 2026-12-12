// Recording 6 of the README: `/immerse` puts a form of buttons above the prompt, the same one every app's
// screen draws: a row a setting with its value and its number, a row's choices one number away, 0 to go back
// or close, and under the list a preview of the level in force. A number pressed in the empty prompt box
// presses the row; nothing is put in the box. A pick is in force for the next reply. Also the shortcuts.

import { expect, setDefaultTimeout, test } from 'bun:test'

import { open } from '../term'
import type { Session } from '../term'

const FIRST = 'The build passed on the main branch.'
const FIRST_JA = 'main ブランチでビルドが通りました。'
const SECOND = 'Two tests are still slow.'
const SECOND_JA = 'テストが2つまだ遅いままです。'
const REPLY = `${FIRST}\n\n${SECOND}`
const ASKED = 'What is the build status?'

setDefaultTimeout(180000)

function session(record?: string, options: Record<string, string | boolean> = {}): Promise<Session> {
  return open({
    cols: 150,
    rows: 44,
    record,
    options,
    script: { replies: [REPLY, REPLY], small: { translate: { [FIRST]: FIRST_JA, [SECOND]: SECOND_JA }, fix: { [ASKED]: 'OK' } }, smallDelayMs: 300 },
  })
}

/** Runs a slash command and waits for what it brings. */
async function command(s: Session, text: string, answer: string | RegExp): Promise<void> {
  await s.type(text)
  await Bun.sleep(600)
  await s.press('Enter')
  await s.waitFor(answer)
  await Bun.sleep(700)
}

/**
 * Waits for a written setting to show in the list. A write loads the plugin again, and a key pressed before the
 * list is drawn anew can be lost (a fixed wait failed once in eight runs); then a moment for the redraw to settle.
 */
async function written(s: Session, row: RegExp): Promise<void> {
  await s.waitFor(row)
  await Bun.sleep(700)
}

/**
 * Presses a key that follows a write, and once more if the screen did not answer it. A write loads the plugin
 * again, and for a moment after it no key of the form is taken: how long depends on the machine (with other
 * sessions at work here it failed two runs in six, the released plugin too). A person presses again.
 */
async function keyAfterWrite(s: Session, name: string, answered: (rows: string[]) => boolean): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await s.press(name)
    const end = Date.now() + 1500
    while (Date.now() < end) {
      if (answered(await list(s))) return
      await Bun.sleep(100)
    }
  }
}

/** Presses keys one after another, as a person does. */
async function keys(s: Session, ...names: string[]): Promise<void> {
  for (const name of names) {
    // Every key of the form changes what the form shows. How long the screen takes to answer depends on the
    // machine (with other sessions at work, a fixed wait failed two runs in six, the released plugin too), so
    // the answer is waited for; a key the screen never answered is pressed once more, as a person does.
    const before = (await list(s)).join('\n')
    for (let attempt = 0; attempt < 2; attempt++) {
      await s.press(name)
      const end = Date.now() + 2500
      while (Date.now() < end && (await list(s)).join('\n') === before) await Bun.sleep(100)
      if ((await list(s)).join('\n') !== before) break
    }
    await Bun.sleep(300)
  }
}

/** The list as drawn: from its title down to the prompt box. */
async function list(s: Session): Promise<string[]> {
  const screen = await s.screen()
  const from = screen.findIndex(line => line.startsWith('Immerse settings'))
  const to = screen.findIndex((line, i) => i > from && /^─{20}/.test(line))
  return from < 0 ? [] : screen.slice(from, to < 0 ? undefined : to).filter(line => line.trim() !== '')
}
const rowOf = (rows: string[], name: string): string => rows.find(line => line.includes(name)) ?? ''
/** What the prompt box holds: the row under the list's rule, with its `❯` taken off. */
async function box(s: Session): Promise<string> {
  const screen = await s.screen()
  const rule = screen.findIndex(line => /^─{20}/.test(line))
  return (screen[rule + 1] ?? '').replace(/^❯\s?/, '').trim()
}

test('/immerse by numbers: the list with the level in force previewed, a level picked, the next reply drawn at it', async () => {
  const s = await session('settings')
  try {
    await command(s, '/immerse', 'Immerse settings')
    let rows = await list(s)
    // Full width, from the left edge: nothing of it beside the conversation.
    expect(rows[0]?.startsWith('Immerse settings')).toBe(true)
    for (const name of ['Your language', 'You are learning', 'Level:', 'Help while typing', 'Read aloud', 'Close']) expect({ name, isListed: rowOf(rows, name) !== '' }).toEqual({ name, isListed: true })
    // The row says in which language the person and Claude talk; the preview shows that exchange.
    expect(rowOf(rows, 'Level:')).toContain('Level 4 · With Claude in English')
    expect(rows.some(line => line.startsWith('Preview · Level 4'))).toBe(true)
    expect(rows.some(line => line.includes('Claude gets: What is the build status?'))).toBe(true)
    expect(rows.some(line => line.includes('Claude answers in English'))).toBe(true)
    await s.shot('settings-1-list')
    // The prompt box is the person's: nothing was put in it.
    expect(await box(s)).toBe('')

    // 3: Level, its choices in place, the one in force marked.
    await keys(s, '3')
    rows = await list(s)
    expect(rows[0]).toContain('Immerse settings › Level')
    expect(rowOf(rows, 'Level 4')).toContain('●')
    expect(rowOf(rows, 'Level 2')).toContain('○')
    await s.shot('settings-2-reading')

    // 3 again: level 2, written; back on the list, the row saying so, the preview the exchange at level 2:
    // sent as typed, Claude answers in Japanese, and the two languages side by side.
    await keys(s, '3')
    await written(s, /Level: Level 2 · With Claude in Japanese/)
    rows = await list(s)
    expect(rows[0]).not.toContain('› Level')
    expect(rowOf(rows, 'Level:')).toContain('Level 2 · With Claude in Japanese')
    expect(rows.some(line => line.includes('Claude gets: ビルドの状態は？'))).toBe(true)
    expect(rows.some(line => line.includes('Claude answers in Japanese'))).toBe(true)
    const sample = rowOf(rows, 'ビルド成功です。')
    expect(sample.indexOf('ビルド成功です。')).toBeLessThan(sample.indexOf('The build passed.'))
    expect(sample.indexOf('The build passed.')).toBeGreaterThan(0)
    await s.shot('settings-3-level-2')

    // A message sent takes the list away, and the reply is at level 2.
    await s.ask(ASKED)
    expect((await s.screen()).some(line => line.includes('Prompt dropped'))).toBe(false)
    await s.waitFor(FIRST_JA)
    expect(await list(s)).toEqual([])
    const after = await s.screen()
    const r = after.findIndex(line => line.includes(FIRST_JA))
    expect((after[r] ?? '').indexOf(FIRST_JA)).toBeLessThan((after[r] ?? '').indexOf('The build passed'))
    expect((after[r] ?? '').indexOf('The build passed')).toBeGreaterThan(0)
    await s.shot('settings-4-reply')
    expect(s.model.unscripted).toEqual([])
  } finally {
    await s.close()
  }
})

test('numbers: 3 shows the levels, 2 picks level 1, 0 closes', async () => {
  const s = await session()
  try {
    await command(s, '/immerse', 'Immerse settings')
    await keys(s, '3')
    expect((await list(s))[0]).toContain('Immerse settings › Level')
    await keys(s, '2')
    await written(s, /Level: Level 1 · With Claude in Japanese/)
    expect(rowOf(await list(s), 'Level:')).toContain('Level 1 · With Claude in Japanese')
    await keyAfterWrite(s, '0', rows => rows.length === 0)
    expect(await list(s)).toEqual([])
    // The numbers were taken by the list, not typed into the prompt box.
    expect(await box(s)).toBe('')
  } finally {
    await s.close()
  }
})

test('a switch flips where it is, and a language is picked from the list of all of them', async () => {
  const s = await session()
  try {
    await command(s, '/immerse', 'Immerse settings')
    await keys(s, '4')
    await written(s, /Help while typing: Off/)
    expect(rowOf(await list(s), 'Help while typing')).toContain('Off')
    await keyAfterWrite(s, '1', rows => (rows[0] ?? '').includes('› Your language'))
    expect((await list(s))[0]).toContain('Immerse settings › Your language')
    // Eight a page and 9 for the next, all by digits; after the last page, the first again.
    const seen: string[] = []
    for (let page = 0; page < 3; page++) {
      seen.push(...(await list(s)))
      await keys(s, '9')
    }
    for (const name of ['Korean', 'Spanish', 'Hindi', 'Hebrew', 'Vietnamese']) expect({ name, isListed: rowOf(seen, name) !== '' }).toEqual({ name, isListed: true })
    expect(rowOf(seen, 'English ·')).toBe('')
    expect(rowOf(await list(s), 'Korean')).toContain('2:')
    await keys(s, '2')
    await written(s, /Your language: Korean/)
    const rows = await list(s)
    expect(rowOf(rows, 'Your language')).toContain('Korean')
  } finally {
    await s.close()
  }
})

test('regression: /immerse open finds the latest reply after /immerse off and /immerse on', async () => {
  // Seen 2026-11-16: each answered "No reply to open yet". A setting written loads the plugin again, and
  // the latest reply was kept only in the module.
  const s = await session()
  try {
    await s.ask(ASKED, 'FIX ▸')
    await command(s, '/immerse off', 'Immerse is off')
    await Bun.sleep(3500)
    await command(s, '/immerse on', 'Immerse is on')
    await Bun.sleep(3500)
    await command(s, '/immerse open', /Opened \d+ block|No reply to open/)
    expect(await s.rowOf('Opened 2 block')).toBeGreaterThanOrEqual(0)
    await s.waitFor(SECOND_JA)
  } finally {
    await s.close()
  }
})

test('/immerse off lands every one of its writes, and /immerse on brings back what was set', async () => {
  const s = await session(undefined, { readingLevel: '2' })
  try {
    await command(s, '/immerse off', 'Immerse is off')
    await Bun.sleep(3500)
    await s.type(ASKED)
    await Bun.sleep(2500)
    expect((await s.screen()).some(line => line.startsWith('FIX ▸'))).toBe(false)
    await s.press('Ctrl+U')
    await command(s, '/immerse', 'Immerse settings')
    let rows = await list(s)
    expect(rowOf(rows, 'Level:')).toContain('Off')
    expect(rowOf(rows, 'Help while typing')).toContain('Off')
    await keys(s, '0')
    await command(s, '/immerse on', 'Immerse is on')
    await Bun.sleep(3500)
    await command(s, '/immerse', 'Immerse settings')
    rows = await list(s)
    expect(rowOf(rows, 'Level:')).toContain('Level 2 · With Claude in Japanese')
    expect(rowOf(rows, 'Help while typing')).toContain('On')
  } finally {
    await s.close()
  }
})

test('which language Claude gets, changed in the list: after level 1 is picked, a Japanese message arrives in Japanese, with nothing beside it', async () => {
  const typed = 'ビルドの状態を教えてください。'
  const english = 'Tell me the status of the build.'
  const s = await open({ cols: 150, rows: 44, script: { replies: ['ビルドは通りました。', 'ビルドは通りました。'], small: { toTarget: { [typed]: english } }, smallDelayMs: 300 } })
  try {
    await command(s, '/immerse', 'Immerse settings')
    await keys(s, '3', '2')
    await written(s, /Level: Level 1 · With Claude in Japanese/)
    expect(rowOf(await list(s), 'Level:')).toContain('Level 1 · With Claude in Japanese')
    await keys(s, '0')
    await s.ask(typed, `EN ▸ ${english}`)
    expect(s.model.turns[0]).toContain(typed)
    expect(s.model.turns[0]).not.toContain(english)
    expect(s.model.turns[0]).not.toContain('<original-message')
  } finally {
    await s.close()
  }
})

test('0 goes back from a row’s choices, and then closes the list', async () => {
  const s = await session()
  try {
    await command(s, '/immerse', 'Immerse settings')
    await keys(s, '3')
    expect((await list(s))[0]).toContain('Immerse settings › Level')
    await keys(s, '0')
    expect((await list(s))[0]).not.toContain('› Level')
    await keyAfterWrite(s, '0', rows => rows.length === 0)
    expect(await list(s)).toEqual([])
    expect(await box(s)).toBe('')
  } finally {
    await s.close()
  }
})

test('on a short terminal the whole form stays in the band, so every digit presses its row', async () => {
  // Fable's review, 2026-12-05: a digit presses only a button in the band's window, and the band is half the
  // terminal high. At 24 rows the preview did not fit under the list and was cut off behind "↓ 10 more".
  const s = await open({ cols: 80, rows: 24, script: { replies: [REPLY] } })
  try {
    await command(s, '/immerse', 'Immerse settings')
    await s.shot('settings-short')
    const rows = await list(s)
    expect(rows[0]).toContain('Immerse settings')
    expect(rowOf(rows, 'Read aloud')).not.toBe('')
    // The preview is left out where it has no rows, not cut off behind "↓ n more".
    expect((await s.screen()).some(line => /↓ \d+ more/.test(line))).toBe(false)
    await keys(s, '1')
    expect((await list(s))[0]).toContain('Immerse settings › Your language')
    await keys(s, '0', '0')
    expect(await list(s)).toEqual([])
  } finally {
    await s.close()
  }
})
