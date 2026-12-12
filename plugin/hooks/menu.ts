// The settings as `/immerse` shows them above the prompt: one row a setting, its value beside it, the choices
// of a row in its place, paged nine digits at a time. Under the list a preview shows the level in force. Pure:
// built from the stored options (tests/menu.test.ts).
import { LANGUAGES } from './lang'
import type { Language, Pair } from './lang'
import { isWithClaudeInTarget, levelOf } from './settings'

/** What a pick writes: options by their field in `plugin.json`. */
export type Values = Readonly<Record<string, string | boolean>>

export type Choice = {
  key: string
  label: string
  /** What the choice means, beside its label. */
  about: string
  set: Values
  isNow: boolean
}

export type Row = {
  key: string
  name: string
  /** The choice in force, as the row shows it. */
  shown: string
  choices: readonly Choice[]
  /** Two choices: a press flips the row in place, with no list to open. */
  isSwitch: boolean
}

/** The sample the previews are made of, in one language. */
export type Sample = {
  /** A reply of two short blocks. */
  reply: readonly [string, string]
  /** A question as the person types it. */
  asked: string
  /** A small table, a header and one row: the second block of the reply where the band has rows for it. */
  table: string
}

type Options = Readonly<Record<string, unknown>>

/** The sample in each language the plugin offers: the same three sentences. Short, so that two fit side by side. */
/** A table of a header and one row, as Markdown. */
const table = (a: string, b: string, c: string, d: string): string => `| ${a} | ${b} |\n| --- | --- |\n| ${c} | ${d} |`

const SAMPLES: Readonly<Record<string, Sample>> = {
  en: { reply: ['The build passed.', 'Two tests failed.'], asked: 'What is the build status?', table: table('Build', 'Tests', 'Passed', '2 failed') },
  ja: { reply: ['ビルド成功です。', 'テスト2件が失敗。'], asked: 'ビルドの状態は？', table: table('ビルド', 'テスト', '成功', '2件失敗') },
  ko: { reply: ['빌드가 통과했습니다.', '테스트 2개가 실패했습니다.'], asked: '빌드 상태가 어떤가요?', table: table('빌드', '테스트', '통과', '2개 실패') },
  'zh-Hans': { reply: ['构建通过了。', '两个测试失败了。'], asked: '构建状态如何？', table: table('构建', '测试', '通过', '2 个失败') },
  'zh-Hant': { reply: ['建置通過了。', '兩個測試失敗了。'], asked: '建置狀態如何？', table: table('建置', '測試', '通過', '2 個失敗') },
  es: { reply: ['La compilación pasó.', 'Fallaron dos pruebas.'], asked: '¿Cuál es el estado de la compilación?', table: table('Compilación', 'Pruebas', 'Correcta', '2 fallidas') },
  fr: { reply: ['La compilation a réussi.', 'Deux tests ont échoué.'], asked: "Quel est l'état de la compilation ?", table: table('Compilation', 'Tests', 'Réussie', '2 échecs') },
  de: { reply: ['Der Build war erfolgreich.', 'Zwei Tests sind fehlgeschlagen.'], asked: 'Wie ist der Build-Status?', table: table('Build', 'Tests', 'Erfolgreich', '2 fehlgeschlagen') },
  pt: { reply: ['A compilação passou.', 'Dois testes falharam.'], asked: 'Qual é o estado da compilação?', table: table('Compilação', 'Testes', 'Passou', '2 falharam') },
  it: { reply: ['La build è riuscita.', 'Due test sono falliti.'], asked: 'Qual è lo stato della build?', table: table('Build', 'Test', 'Riuscita', '2 falliti') },
  nl: { reply: ['De build is geslaagd.', 'Twee tests zijn mislukt.'], asked: 'Wat is de status van de build?', table: table('Build', 'Tests', 'Geslaagd', '2 mislukt') },
  pl: { reply: ['Build się powiódł.', 'Dwa testy nie przeszły.'], asked: 'Jaki jest status builda?', table: table('Build', 'Testy', 'Udany', '2 nieudane') },
  tr: { reply: ['Derleme başarılı oldu.', 'İki test başarısız oldu.'], asked: 'Derlemenin durumu nedir?', table: table('Derleme', 'Testler', 'Başarılı', '2 başarısız') },
  vi: { reply: ['Bản build đã thành công.', 'Hai bài kiểm thử thất bại.'], asked: 'Trạng thái build thế nào?', table: table('Build', 'Kiểm thử', 'Thành công', '2 thất bại') },
  id: { reply: ['Build berhasil.', 'Dua tes gagal.'], asked: 'Bagaimana status build-nya?', table: table('Build', 'Tes', 'Berhasil', '2 gagal') },
  ru: { reply: ['Сборка прошла успешно.', 'Два теста не прошли.'], asked: 'Каков статус сборки?', table: table('Сборка', 'Тесты', 'Успешно', '2 не прошли') },
  uk: { reply: ['Збірка пройшла успішно.', 'Два тести не пройшли.'], asked: 'Який статус збірки?', table: table('Збірка', 'Тести', 'Успішно', '2 не пройшли') },
  ar: { reply: ['نجح البناء.', 'فشل اختباران.'], asked: 'ما حالة البناء؟', table: table('البناء', 'الاختبارات', 'نجح', 'فشل 2') },
  hi: { reply: ['बिल्ड सफल रहा।', 'दो टेस्ट विफल हुए।'], asked: 'बिल्ड की स्थिति क्या है?', table: table('बिल्ड', 'टेस्ट', 'सफल', '2 विफल') },
  th: { reply: ['บิลด์ผ่านแล้ว', 'การทดสอบสองรายการล้มเหลว'], asked: 'สถานะของบิลด์เป็นอย่างไร', table: table('บิลด์', 'การทดสอบ', 'ผ่าน', 'ล้มเหลว 2 รายการ') },
  el: { reply: ['Το build ολοκληρώθηκε με επιτυχία.', 'Δύο τεστ απέτυχαν.'], asked: 'Ποια είναι η κατάσταση του build;', table: table('Build', 'Τεστ', 'Επιτυχία', '2 απέτυχαν') },
  he: { reply: ['הבנייה עברה בהצלחה.', 'שני מבחנים נכשלו.'], asked: 'מה מצב הבנייה?', table: table('בנייה', 'מבחנים', 'עברה', '2 נכשלו') },
}

/** The sample in a language. Every language the plugin offers has one; the English one stands for any that does not. */
export function sampleIn(language: Language): Sample {
  return SAMPLES[language.code] ?? (SAMPLES.en as Sample)
}

/**
 * Whether the preview of an exchange has rows for its table. The band holds `maxRows` and scrolls past that,
 * its top leaving the screen, so the list comes first: its rows, then a gap, the preview's title, five lines of
 * the exchange (what Claude gets may take two) and a sentence. Where one language is behind its mark the
 * sentence is the block shown open (a row more) and the table stays closed (a gap, five rows, its mark): 16.
 * Where both languages always show, the two tables are beside each other (a gap, five rows): 15. Short of
 * that the preview keeps to two sentences. The rows were counted on a real screen.
 */
export function hasRoomForTable(maxRows: number, listRows: number, isBothShown: boolean): boolean {
  return listRows + (isBothShown ? 15 : 16) <= maxRows
}

/**
 * Which of a row's `count` choices show on `page`: all where they are nine or fewer, each a digit; else eight
 * a page, the digit 9 going to the next, and past the last the first again. At a terminal only a bare digit in
 * an empty prompt box presses a band button: the types promise nothing for a letter.
 */
export function pageOf(count: number, page: number): { from: number; to: number; page: number; pages: number } {
  if (count <= 9) return { from: 0, to: count, page: 0, pages: 1 }
  const pages = Math.ceil(count / 8)
  const at = ((page % pages) + pages) % pages
  return { from: at * 8, to: Math.min(count, at * 8 + 8), page: at, pages }
}

/**
 * Whether the preview fits under the list: a gap, its title, four lines of the exchange (one may wrap) and up to
 * three of the reply. Where it does not, it is left out rather than cut off. `maxRows` 0: the height is not said.
 */
export function hasRoomForPreview(maxRows: number, listRows: number): boolean {
  return maxRows <= 0 || listRows + 10 <= maxRows
}

export function samplesOf(pair: Pair): { native: Sample; target: Sample } {
  return { native: sampleIn(pair.native), target: sampleIn(pair.target) }
}

type Draft = { label: string; about?: string; set: Values }

/** A row from its choices, `now` the index of the one in force. */
function rowOf(key: string, name: string, drafts: readonly Draft[], now: number, shown?: (c: Draft) => string): Row {
  const at = Math.max(0, now)
  const choices = drafts.map((d, i) => ({ key: `${key}-${i}`, label: d.label, about: d.about ?? '', set: d.set, isNow: i === at }))
  const current = drafts[at] as Draft
  return { key, name, shown: shown ? shown(current) : current.label, choices, isSwitch: drafts.length === 2 }
}

/** Every setting as a row. */
export function settingsRows(options: Options, pair: Pair): Row[] {
  const [n, t] = [pair.native.name, pair.target.name]
  const level = levelOf(options)

  const languageRow = (key: string, field: string, name: string, now: Language, other: Language): Row => {
    const offered = LANGUAGES.filter(l => l.code !== other.code)
    return rowOf(
      key,
      name,
      offered.map(l => ({ label: l.name === l.own ? l.name : `${l.name} · ${l.own}`, set: { [field]: l.name } })),
      offered.findIndex(l => l.code === now.code),
      c => String(c.set[field]),
    )
  }

  // A level says in which language the person and Claude talk, then where the other language is.
  const levels: readonly [string, string, string][] = [
    ['Off', 'Off', 'Nothing is done to replies'],
    ['1', 'Level 1', `With Claude in ${n} · ${t} on click`],
    ['2', 'Level 2', `With Claude in ${n} · ${t} beside it`],
    ['3', 'Level 3', `With Claude in ${t} · ${n} beside it`],
    ['4', 'Level 4', `With Claude in ${t} · ${n} on click`],
  ]

  return [
    languageRow('native', 'nativeLanguage', 'Your language', pair.native, pair.target),
    languageRow('target', 'targetLanguage', 'You are learning', pair.target, pair.native),
    rowOf(
      'level',
      'Level',
      levels.map(([value, label, about]) => ({ label, about, set: { readingLevel: value } })),
      levels.findIndex(([value]) => value === level),
      c => (c.label === 'Off' ? 'Off' : `${c.label} · With Claude in ${isWithClaudeInTarget(String(c.set.readingLevel)) ? t : n}`),
    ),
    rowOf(
      'typingHelp',
      'Help while typing',
      [
        {
          label: 'On',
          about: 'A line above the prompt box as you type, and a correction under what you sent',
          set: { typingHelp: true },
        },
        { label: 'Off', about: 'Nothing above the prompt box, and no correction', set: { typingHelp: false } },
      ],
      options.typingHelp === false ? 1 : 0,
    ),
    rowOf(
      'readAloud',
      'Read aloud',
      [
        {
          label: 'On',
          about: `The ${t} line under what you sent is read aloud`,
          set: { readAloud: true },
        },
        { label: 'Off', about: 'Nothing is read aloud', set: { readAloud: false } },
      ],
      options.readAloud === true ? 0 : 1,
    ),
  ]
}

/** What numbers after `/immerse` ask for: the list, a row's choices, or a choice to write. */
export type Ask = { kind: 'list' } | { kind: 'choices'; row: Row; number: number } | { kind: 'set'; row: Row; choice: Choice } | { kind: 'unknown' }

/**
 * The form by words, for a screen it cannot be drawn on: `3` is the third row as a press on it is (its choices,
 * or the other side of a switch), `3 2` its second choice. The numbers are the form's own.
 */
export function askOf(rows: readonly Row[], args: string): Ask {
  const words = args.trim().toLowerCase().split(/\s+/).filter(word => word !== '')
  if (words.length === 0 || (words.length === 1 && words[0] === 'list')) return { kind: 'list' }
  if (words.length > 2 || !words.every(word => /^\d+$/.test(word))) return { kind: 'unknown' }
  const number = Number(words[0])
  const row = rows[number - 1]
  if (!row) return { kind: 'unknown' }
  if (words.length === 1) {
    const other = row.isSwitch ? row.choices.find(c => !c.isNow) : undefined
    return other ? { kind: 'set', row, choice: other } : { kind: 'choices', row, number }
  }
  const choice = row.choices[Number(words[1]) - 1]
  return choice ? { kind: 'set', row, choice } : { kind: 'unknown' }
}

/** The settings as text: a line a row, with its number. */
export function listText(rows: readonly Row[]): string {
  const lines = rows.map((row, i) => `${i + 1}  ${row.name}: ${row.shown}`)
  const example = rows.findLastIndex(row => !row.isSwitch) + 1
  return [...lines, `/immerse ${example} shows that row's choices; a row that is On or Off flips with its number alone.`].join('\n')
}

/** A row's choices as text: each with its number, the one in force marked as the form marks it. */
export function choicesText(row: Row, number: number): string {
  const lines = row.choices.map((c, i) => `${i + 1}  ${c.isNow ? '●' : '○'} ${c.label}${c.about === '' ? '' : ` — ${c.about}`}`)
  const pick = row.choices[1]?.isNow ? 1 : 2
  return [row.name, ...lines, `/immerse ${number} ${pick} picks the one with that number.`].join('\n')
}

/** One question of the engine's dialog: two to four labels, and a chip beside it. */
export type Question = { question: string; header: string; options: string[] }
/** What an answer leads to: another question, a setting to write, or nothing (an answer that names none). */
export type Step = { view: string } | { set: Values } | null

const rowBy = (rows: readonly Row[], key: string): Row | undefined => rows.find(row => row.key === key)
const labelOf = (c: Choice): string => (c.about === '' ? c.label : `${c.label} — ${c.about}`)
const MORE = 'More ›'
const BACK = '‹ Back to the settings'

/** A row's choices as the dialog offers them: those not in force, Off after the rest. */
const offered = (row: Row): Choice[] => {
  const others = row.choices.filter(c => !c.isNow)
  return [...others.filter(c => c.label !== 'Off'), ...others.filter(c => c.label === 'Off')]
}

/** One page of a row's choices: three of them, and a fourth label to go on or back. Every choice is reached by a click. */
function pageLabels(row: Row, page: number): { choices: Choice[]; turn: string } {
  const all = offered(row)
  const pages = Math.max(1, Math.ceil(all.length / 3))
  const at = Math.min(Math.max(0, page), pages - 1)
  return { choices: all.slice(at * 3, at * 3 + 3), turn: at < pages - 1 ? MORE : BACK }
}

/**
 * The settings as questions, for a screen that shows the engine's own question dialog and nothing the plugin
 * draws. `view` is `main`, `languages`, or a row's key with its page after a colon (`level`, `target:2`). A
 * dialog holds four labels: the two languages share one, and a row's choices come three a page. The dialog's
 * own line for typing something else is the engine's and cannot be taken away; nothing here needs it.
 */
export function questionOf(rows: readonly Row[], view: string): Question {
  const [native, target, level, typing, aloud] = ['native', 'target', 'level', 'typingHelp', 'readAloud'].map(key => rowBy(rows, key))
  const [key = '', page = '0'] = view.split(':')
  if (key === 'languages') return { header: 'Languages', question: 'Which language do you want to change?', options: [`${native?.name}: ${native?.shown}`, `${target?.name}: ${target?.shown}`, BACK] }
  const picked = key === 'main' ? undefined : rowBy(rows, key)
  if (picked) {
    const { choices, turn } = pageLabels(picked, Number(page))
    return { header: picked.name.slice(0, 12), question: `${picked.name}: now ${picked.shown}. Change it to which?`, options: [...choices.map(labelOf), turn] }
  }
  return {
    header: 'Immerse',
    question: 'Immerse settings: which one do you want to change?',
    options: [`${level?.name}: ${level?.shown}`, `${typing?.name}: ${typing?.shown}`, `${aloud?.name}: ${aloud?.shown}`, `Languages: ${native?.shown} → ${target?.shown}`],
  }
}

/** What the answer to `questionOf(rows, view)` leads to. An answer typed in place of a label is read by a choice's name. */
export function stepOf(rows: readonly Row[], view: string, answer: string): Step {
  const typed = answer.trim().toLowerCase()
  const at = questionOf(rows, view).options.indexOf(answer)
  const [key = '', page = '0'] = view.split(':')
  if (key === 'main') {
    if (at === 0) return { view: 'level' }
    if (at === 3) return { view: 'languages' }
    const flipped = at === 1 ? rowBy(rows, 'typingHelp') : at === 2 ? rowBy(rows, 'readAloud') : undefined
    const other = flipped?.choices.find(c => !c.isNow)
    return other ? { set: other.set } : null
  }
  if (answer === BACK) return { view: 'main' }
  if (key === 'languages') return at === 0 ? { view: 'native' } : at === 1 ? { view: 'target' } : null
  const row = rowBy(rows, key)
  if (!row) return null
  if (answer === MORE) return { view: `${key}:${Number(page) + 1}` }
  const named = (c: Choice) => [labelOf(c), c.label, ...c.label.split(' · ')].some(name => name.trim().toLowerCase() === typed)
  const choice = row.choices.find(c => labelOf(c) === answer || c.label === answer) ?? row.choices.find(named)
  return choice ? { set: choice.set } : null
}
