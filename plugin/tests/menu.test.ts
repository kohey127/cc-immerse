// The settings form `/immerse` shows above the prompt: its rows, the choices of each, what a pick writes,
// the samples the preview of the level in force is made of, and how a row's choices are paged.
// Written before hooks/menu.ts was rewritten for the four rows.
import { expect, test } from 'claude-code/testing'

import { LANGUAGES, pairOf } from '../hooks/lang'
import { askOf, choicesText, questionOf, stepOf, hasRoomForPreview, hasRoomForTable, listText, pageOf, sampleIn, samplesOf, settingsRows } from '../hooks/menu'
import type { Row } from '../hooks/menu'

const JA_EN = pairOf('Japanese', 'English')
const rows = (options: Record<string, unknown> = {}) => settingsRows(options, JA_EN)
const row = (list: Row[], key: string): Row => {
  const found = list.find(r => r.key === key)
  if (!found) throw new Error(`no row ${key} in ${list.map(r => r.key).join(', ')}`)
  return found
}

test('four rows, each with what is set now; the level says in which language you and Claude talk', async () => {
  expect(rows().map(r => [r.name, r.shown])).toEqual([
    ['Your language', 'Japanese'],
    ['You are learning', 'English'],
    ['Level', 'Level 4 · With Claude in English'],
    ['Help while typing', 'On'],
    ['Read aloud', 'Off'],
  ])
  expect(row(rows({ readingLevel: '2' }), 'level').shown).toBe('Level 2 · With Claude in Japanese')
  expect(row(rows({ readingLevel: 'Off' }), 'level').shown).toBe('Off')
})

test('every row has exactly one choice in force, and every key is its own', async () => {
  for (const options of [{}, { readingLevel: 'Off', typingHelp: false }, { readingLevel: '1' }]) {
    const list = rows(options)
    const keys = list.flatMap(r => [r.key, ...r.choices.map(c => c.key)])
    expect(new Set(keys).size).toBe(keys.length)
    for (const r of list) {
      expect({ row: r.key, now: r.choices.filter(c => c.isNow).length }).toEqual({ row: r.key, now: 1 })
    }
  }
})

test('the levels: Off and four, each saying the language with Claude and where the other language is', async () => {
  const level = row(rows(), 'level')
  expect(level.choices.map(c => [c.label, c.about])).toEqual([
    ['Off', 'Nothing is done to replies'],
    ['Level 1', 'With Claude in Japanese · English on click'],
    ['Level 2', 'With Claude in Japanese · English beside it'],
    ['Level 3', 'With Claude in English · Japanese beside it'],
    ['Level 4', 'With Claude in English · Japanese on click'],
  ])
  expect(level.choices.map(c => c.set)).toEqual([{ readingLevel: 'Off' }, { readingLevel: '1' }, { readingLevel: '2' }, { readingLevel: '3' }, { readingLevel: '4' }])
})

test('each language row offers every language but the other one of the pair', async () => {
  const list = rows()
  expect(row(list, 'native').choices.length).toBe(21)
  expect(row(list, 'native').choices.some(c => c.label.startsWith('English'))).toBe(false)
  expect(row(list, 'native').choices.find(c => c.label.startsWith('Korean'))?.set).toEqual({ nativeLanguage: 'Korean' })
  expect(row(list, 'target').choices.find(c => c.isNow)?.label).toBe('English')
})

test('help while typing is a switch', async () => {
  const help = row(rows(), 'typingHelp')
  expect(help.isSwitch).toBe(true)
  expect(help.choices.map(c => [c.label, c.set])).toEqual([
    ['On', { typingHelp: true }],
    ['Off', { typingHelp: false }],
  ])
  expect(row(rows({ typingHelp: false }), 'typingHelp').shown).toBe('Off')
})

test('a pair other than Japanese and English: the names follow', async () => {
  const pair = pairOf('Korean', 'English')
  const list = settingsRows({ nativeLanguage: 'Korean', readingLevel: '1' }, pair)
  expect(row(list, 'level').shown).toBe('Level 1 · With Claude in Korean')
})

test('every language offered has a sample of its own for the preview: no placeholder is ever drawn', async () => {
  // Seen on the author's screen: "(Korean)" where the Korean sample should have been.
  expect(LANGUAGES.length).toBe(22)
  const seen = new Set<string>()
  for (const language of LANGUAGES) {
    const sample = sampleIn(language)
    const texts = [...sample.reply, sample.asked]
    expect({ language: language.name, isWhole: texts.every(text => text.trim() !== '' && !text.includes('(')) }).toEqual({ language: language.name, isWhole: true })
    seen.add(texts.join('|'))
  }
  // Each its own: none falls back to another's.
  expect(seen.size).toBe(22)
})

test('with Korean being learned, the preview of level 4 is in Korean', async () => {
  const pair = pairOf('Japanese', 'Korean')
  expect(samplesOf(pair).target.asked).toBe('빌드 상태가 어떤가요?')
})

test('every language has a table of its own for the preview: a header and one row', async () => {
  const seen = new Set<string>()
  for (const language of LANGUAGES) {
    const lines = sampleIn(language).table.split('\n')
    expect({ language: language.name, rows: lines.length, isTable: lines.every(line => line.startsWith('|') && line.endsWith('|')) }).toEqual({ language: language.name, rows: 3, isTable: true })
    seen.add(lines.join())
  }
  expect(seen.size).toBe(22)
})

test('the preview shows the table only where the band has rows for the list first, then the exchange with it', async () => {
  // One language behind its mark: the list, then 16 rows.
  expect(hasRoomForTable(21, 5, false)).toBe(true)
  expect(hasRoomForTable(20, 5, false)).toBe(false)
  // Both languages always shown: the two tables beside each other, 15 rows.
  expect(hasRoomForTable(22, 7, true)).toBe(true)
  expect(hasRoomForTable(21, 7, true)).toBe(false)
})

test('read aloud is a switch: Off with nothing set, Enter turns it On', async () => {
  const aloud = row(rows(), 'readAloud')
  expect(aloud.isSwitch).toBe(true)
  expect(aloud.choices.map(c => [c.label, c.set])).toEqual([
    ['On', { readAloud: true }],
    ['Off', { readAloud: false }],
  ])
  expect(aloud.shown).toBe('Off')
  expect(row(rows({ readAloud: true }), 'readAloud').shown).toBe('On')
})

// At a terminal only a bare digit in an empty prompt box presses a band button, so a row's choices are offered
// nine digits at a time: all of them where they are nine or fewer, else eight a page and 9 for the next.
test('nine choices or fewer are one page', async () => {
  expect(pageOf(5, 0)).toEqual({ from: 0, to: 5, page: 0, pages: 1 })
  expect(pageOf(9, 0)).toEqual({ from: 0, to: 9, page: 0, pages: 1 })
})

test('more than nine: eight a page, the last holding the rest, and past it the first again', async () => {
  expect(pageOf(21, 0)).toEqual({ from: 0, to: 8, page: 0, pages: 3 })
  expect(pageOf(21, 1)).toEqual({ from: 8, to: 16, page: 1, pages: 3 })
  expect(pageOf(21, 2)).toEqual({ from: 16, to: 21, page: 2, pages: 3 })
  expect(pageOf(21, 3)).toEqual({ from: 0, to: 8, page: 0, pages: 3 })
})

test('the preview is left out where the band has no rows for it under the list, and kept where its height is not said', async () => {
  // The list, then a gap, the title, four lines of the exchange (one may wrap) and up to three of the reply: 10 rows.
  expect(hasRoomForPreview(16, 6)).toBe(true)
  expect(hasRoomForPreview(15, 6)).toBe(false)
  expect(hasRoomForPreview(0, 6)).toBe(true)
})

// The same settings by words, for a screen the form cannot be drawn on (a terminal session looked at from the
// desktop app or the phone: seen by the author, 2026-12-11). The numbers are the form's own.
test('the settings as text: a line a row, with the number the form gives it', async () => {
  expect(listText(rows()).split('\n').slice(0, 5)).toEqual(['1  Your language: Japanese', '2  You are learning: English', '3  Level: Level 4 · With Claude in English', '4  Help while typing: On', '5  Read aloud: Off'])
  expect(listText(rows())).toContain('/immerse 3')
})

test('a row\'s choices as text: each with its number, the one in force marked', async () => {
  const text = choicesText(row(rows(), 'level'), 3)
  expect(text.split('\n').slice(0, 6)).toEqual(['Level', '1  ○ Off — Nothing is done to replies', '2  ○ Level 1 — With Claude in Japanese · English on click', '3  ○ Level 2 — With Claude in Japanese · English beside it', '4  ○ Level 3 — With Claude in English · Japanese beside it', '5  ● Level 4 — With Claude in English · Japanese on click'])
  expect(text).toContain('/immerse 3 2')
})

test('numbers after /immerse ask what the same presses on the form ask', async () => {
  const list = rows()
  expect(askOf(list, '').kind).toBe('list')
  expect(askOf(list, 'list').kind).toBe('list')
  const level = askOf(list, '3')
  expect(level.kind === 'choices' && level.row.key).toBe('level')
  const two = askOf(list, '3 3')
  expect(two.kind === 'set' && two.choice.set).toEqual({ readingLevel: '2' })
  // A switch flips with its number alone, as a press on its row does.
  const aloud = askOf(list, '5')
  expect(aloud.kind === 'set' && aloud.choice.set).toEqual({ readAloud: true })
  for (const bad of ['9', '3 9', '0', '3 0', 'x', '3 x']) expect(askOf(list, bad).kind).toBe('unknown')
})

// The same settings as questions, for a screen that shows the engine's question dialog and nothing the plugin
// draws (a terminal session opened in the desktop app: seen there, 2026-12-11). A question holds four labels
// at most, so the two languages share one; a pick leads to another question, or to what is written.
test('the first question offers the level, the two switches and the languages, each with what is set now', async () => {
  expect(questionOf(rows(), 'main').options).toEqual(['Level: Level 4 · With Claude in English', 'Help while typing: On', 'Read aloud: Off', 'Languages: Japanese → English'])
})

test('a switch picked flips; the level and the languages lead to a question of their own', async () => {
  const list = rows()
  const q = questionOf(list, 'main')
  expect(stepOf(list, 'main', q.options[1]!)).toEqual({ set: { typingHelp: false } })
  expect(stepOf(list, 'main', q.options[2]!)).toEqual({ set: { readAloud: true } })
  expect(stepOf(list, 'main', q.options[0]!)).toEqual({ view: 'level' })
  expect(stepOf(list, 'main', q.options[3]!)).toEqual({ view: 'languages' })
  expect(stepOf(list, 'main', 'something typed')).toBeNull()
})

test('every level is reached by a click: three a page, Off on the second, nothing to type', async () => {
  const list = rows()
  const first = questionOf(list, 'level')
  expect(first.options).toEqual(['Level 1 — With Claude in Japanese · English on click', 'Level 2 — With Claude in Japanese · English beside it', 'Level 3 — With Claude in English · Japanese beside it', 'More ›'])
  expect(first.question).not.toContain('Something else')
  expect(stepOf(list, 'level', first.options[1]!)).toEqual({ set: { readingLevel: '2' } })
  expect(stepOf(list, 'level', 'More ›')).toEqual({ view: 'level:1' })
  const second = questionOf(list, 'level:1')
  expect(second.options).toEqual(['Off — Nothing is done to replies', '‹ Back to the settings'])
  expect(stepOf(list, 'level:1', second.options[0]!)).toEqual({ set: { readingLevel: 'Off' } })
  expect(stepOf(list, 'level:1', '‹ Back to the settings')).toEqual({ view: 'main' })
})

test('every language is reached by a click, three a page; a name typed is taken too', async () => {
  const list = rows()
  const which = questionOf(list, 'languages')
  expect(which.options).toEqual(['Your language: Japanese', 'You are learning: English', '‹ Back to the settings'])
  expect(stepOf(list, 'languages', which.options[1]!)).toEqual({ view: 'target' })
  const seen = new Set<string>()
  let view = 'target'
  for (let guard = 0; guard < 20; guard++) {
    const q = questionOf(list, view)
    expect(q.options.length).toBeGreaterThanOrEqual(2)
    expect(q.options.length).toBeLessThanOrEqual(4)
    for (const label of q.options.slice(0, -1)) {
      const step = stepOf(list, view, label)
      seen.add(String(step && 'set' in step ? step.set.targetLanguage : ''))
    }
    const turn = stepOf(list, view, q.options.at(-1)!)
    if (!turn || !('view' in turn) || turn.view === 'main') break
    view = turn.view
  }
  // Every language but the two in force: the one learned now, and the person's own.
  expect(seen.size).toBe(LANGUAGES.length - 2)
  expect(stepOf(list, 'target', 'Deutsch')).toEqual({ set: { targetLanguage: 'German' } })
  expect(stepOf(list, 'target', 'Klingon')).toBeNull()
})
