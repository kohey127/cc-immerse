import type { EngineInterface, Register } from 'claude-code'

import type { Draft, Tr } from '../types'
import { againFixSystem, againSystem, asText, fixSystem, isFixMalformed, isMistranslated, judgeSystem, pairOf, readFix, readJudgement, replyNote, spokenText, systemVoiceOf, tableSystem, voiceOf, toTargetSystem, translateSystem } from './lang'
import type { Pair } from './lang'
import { askOf, choicesText, hasRoomForPreview, hasRoomForTable, listText, pageOf, questionOf, samplesOf, settingsRows, stepOf } from './menu'
import type { Row, Step, Values } from './menu'
import { isWithClaudeInTarget, levelOf, readSettings } from './settings'
import type { Settings } from './settings'
import { asideOf, fixKey, hash, isMostlyOther, isQuote, isTable, languageOf, linesOf, piecesOf, split, tableLines, tablesBeside, widthOf, wrap, wrappedTableLines } from './text'
import type { Chunk, Piece } from './text'

const OPEN = { plugin: 'cc-immerse', key: 'open' } as const
const TR = { plugin: 'cc-immerse', key: 'tr' } as const
const SENT = { plugin: 'cc-immerse', key: 'sent' } as const
const SHOWN = { plugin: 'cc-immerse', key: 'shown' } as const
const SENT_AS = { plugin: 'cc-immerse', key: 'sentAs' } as const
const ASKING = { plugin: 'cc-immerse', key: 'asking' } as const
const LAST = { plugin: 'cc-immerse', key: 'last' } as const
const DRAFT = { plugin: 'cc-immerse', key: 'draft' } as const
const LATEST = { plugin: 'cc-immerse', key: 'latest' } as const
const MENU = { plugin: 'cc-immerse', key: 'menu' } as const
/** The app pages on screen, by client id: the roster may still list one as it leaves. */
const PAGES = { plugin: 'cc-immerse', key: 'pages' } as const

// The pair in force and whether the plugin acts at all. Module values, set as the module registers and as
// the session starts: a session with nobody at its prompt and no screen attached (`claude -p`, a scheduled
// run) is left alone, so that a script's own prompt is never rewritten. Claude Code Desktop starts its session
// as an SDK host, with no prompt of the engine's own: the plugin acts there once the app's screen attaches.
let pair: Pair = pairOf('', '')
let settings: Settings = readSettings({})
/** The language the person and Claude talk in at the level: what a block is taken to be in where its letters cannot say. */
let spoken: 'native' | 'target' = 'target'
/** The options as stored: what the settings dialog shows as set now. */
let stored: Readonly<Record<string, unknown>> = {}
/** The prompt box as last seen. */
let box = ''

let isActive = true

/**
 * Whether the session has a terminal of its own. Away from one (an app's page), the prompt box is read on a
 * timer, and notes the app puts before a message are set aside (`asideOf`).
 */
let isAtTerminal = true

/**
 * Whether an app's page (desktop, vscode, mobile) is on screen, holding the prompt box. Only then is the box read: with no page
 * a read answers an empty box, which would take the line above it away from a draft still there.
 */
let isPageOn = false
/** Whether `begin` has run in this load: a page attaching while the start awaits the roster would run it twice. */
let isBegun = false
/** Counts the messages sent from an app's page: a read of the box begun before one went is stale once it answers. */
let sends = 0

/** The text each reply was last drawn with, by message: a block still being written is not yet translated (an app's page). */
const written = new Map<string, string>()
/** How long a reply's text must have rested before its last block is taken to be finished. */
const WRITING_REST_MS = 1000

/** Whether the person's last message came over the bridge: its turn's reply is then also said as text where every block is shown. */
let isLastFromBridge = false

/** Switches the plugin on for an app's page: attached, listed at the start, or drawing after a reload. */
async function onPage($: EngineInterface): Promise<void> {
  isPageOn = true
  isActive = true
  await begin($)
}

/** Whether a message came from the person: typed at the terminal or in the desktop app (`composer`), or sent by Remote Control. */
function isPersons(kind: string): boolean {
  return kind === 'composer' || kind === 'bridge'
}

/** The pair the other way round: what a text in the native language is translated with, into the learned one. */
function backPair(): Pair {
  return { native: pair.target, target: pair.native }
}

/** The key a translation of `src` is kept under: by the language it is put into, so a changed setting translates afresh. */
function trId(src: string, isToNative = true): string {
  return hash(`${(isToNative ? pair.native : pair.target).code}:${src}`)
}

/** The key a correction of `text` is kept under: apart from its translation, and by pair. */
function fixId(text: string): string {
  return fixKey(`${pair.native.code}>${pair.target.code}:${text}`)
}

/** What a correction shows on its first line; null when there is nothing to show. */
function fixHead(answer: string): string | null {
  const fix = readFix(answer)
  if (fix.kind === 'skip') return null
  return fix.kind === 'ok' ? `✓ Your ${pair.target.name} is perfect!` : fix.corrected
}

// Read aloud. One line at a time, in the order sent: a line waits for the one before it to end.
let speaking: Promise<void> = Promise.resolve()
let isEdgeTtsMissing = false
/** What `say -v '?'` lists, read once. */
let systemVoices: string | null = null

/** Reads `text` with a system voice of the learned language, or the system's default where none is installed. */
async function speakWithSystem($: EngineInterface, text: string): Promise<void> {
  if (systemVoices === null) systemVoices = await $.process.run(['say', '-v', '?']).then(r => r.stdout, () => '')
  const voice = systemVoiceOf(pair.target, systemVoices)
  await $.audio.speak(text, voice ? { voice } : undefined).catch(() => $.audio.speak(text).catch(() => undefined))
}

/**
 * Reads a line aloud in the learned language's voice: edge-tts makes the sound and afplay plays it, as the
 * author's syntax project reads its sentences. Without edge-tts the system voice reads it. Nothing happens
 * with read aloud off.
 */
function speak($: EngineInterface, line: string): void {
  if (!settings.readAloud) return
  const text = spokenText(line)
  if (text === '') return
  speaking = speaking.then(async () => {
    const file = `/tmp/cc-immerse-${hash(text)}-${Date.now()}.mp3`
    try {
      if (isEdgeTtsMissing) throw new Error('edge-tts is not installed')
      const made = await $.process.run(['edge-tts', '--voice', voiceOf(pair.target), '--text', text, '--write-media', file], { timeoutMs: 30_000 })
      if (made.exitCode !== 0) throw new Error(made.stderr.slice(0, 80))
      // Played as a child of its own: switching read aloud off loads the plugin again, which ends the child
      // and so the sound where it is.
      for await (const _ of $.process.spawn({ argv: ['afplay', file] })) {
        // afplay writes nothing; the loop lasts as long as the sound.
      }
      await $.process.run(['rm', '-f', file])
    } catch (err) {
      if (!isEdgeTtsMissing && /ENOENT|not found|not installed/i.test(String(err))) {
        isEdgeTtsMissing = true
        $.ui.toast('immerse: read aloud uses edge-tts (pip install edge-tts); the system voice reads for now')
      }
      await speakWithSystem($, text)
    }
  })
}

/** Reads aloud the corrected sentence of a message typed in the learned language, once its correction is in. */
async function speakFix($: EngineInterface, text: string): Promise<void> {
  if (!settings.readAloud) return
  const fix = (await $.state.get({ ...TR, id: fixId(text) })).value
  if (fix?.status !== 'done') return
  const read = readFix(fix.text)
  if (read.kind === 'fixed') speak($, read.corrected)
}

/** One short call to the small model: its answer, or '' when it gave none. */
async function ask($: EngineInterface, system: string, prompt: string): Promise<string> {
  try {
    const r = await $.model.complete({ model: 'haiku', system, prompt: asText(prompt), maxTokens: 2000, effort: 'low', timeoutMs: 20000 })
    return r.isAnswered ? r.text.trim() : ''
  } catch {
    return ''
  }
}

/**
 * A typed message as it is to be sent, where the plugin has work to do on it before it goes.
 *
 * `target`: the message in the learned language. `asTyped`: there is no such version, and it is sent as
 * typed (its correction, when it has one, is kept for the row under it). `failed`: a native-language
 * message the model gave no version of. Whether a `target` is sent or only shown is the setting's to say.
 */
async function prepare($: EngineInterface, text: string, language: 'native' | 'unsure'): Promise<{ target: string } | 'asTyped' | 'failed'> {
  if (language === 'native') {
    if (settings.send === 'off') return 'asTyped'
    const target = await ask($, toTargetSystem(pair), text)
    return target === '' ? 'failed' : { target }
  }
  // The pair shares its letters: one call says which language it is and does that language's work.
  // With neither kind of work switched on, there is nothing to ask.
  if (settings.send === 'off' && settings.correct === 'off') return 'asTyped'
  const judged = readJudgement(await ask($, judgeSystem(pair), text))
  if (judged.kind === 'native' && settings.send !== 'off') return { target: judged.target }
  if (judged.kind === 'target' && settings.correct !== 'off' && !isFixMalformed(judged.fix, text, pair)) await $.state.set({ ...TR, id: fixId(text) }, { status: 'done', text: judged.fix })
  return 'asTyped'
}

// The live preview. Module values: a reload starts them over, and the next keystroke fills them again.
let latestDraft = ''
let draftChangedAt = 0
let isPreviewDue = false
let isPreviewRunning = false

/** Notes the draft as it stands; the worker previews it once it has rested. */
async function noteDraft($: EngineInterface, draft: string): Promise<void> {
  latestDraft = draft
  draftChangedAt = await $.clock.now()
  isPreviewDue = true
}

/** Whether the plugin does anything in this session: somebody is at its prompt. */
async function isOn(_: EngineInterface): Promise<boolean> {
  return isActive
}

/** Writes one of the plugin's options, as `/config` would. The engine then loads the plugin again with it. */
async function put($: EngineInterface, field: string, value: string | boolean): Promise<void> {
  await $.config.set({ key: `cc-immerse.${field}`, value })
}

/** Writes what a pick sets, leaving alone what already holds that value: each write loads the plugin again. */
async function apply($: EngineInterface, values: Values): Promise<void> {
  for (const [field, value] of Object.entries(values)) {
    const now = field === 'readingLevel' ? levelOf(stored) : stored[field]
    if (now !== value) await put($, field, value)
  }
}

/** What `/immerse off` switches off, and so what `/immerse on` brings back. */
const OFF: Values = { readingLevel: 'Off', typingHelp: false, readAloud: false }
// Read aloud comes back only where /immerse off turned it off: it is off with nothing set.
const ON: Values = { readingLevel: '4', typingHelp: true, readAloud: false }

/** `/immerse off`: all help off, what was set kept for `/immerse on`. */
async function switchOff($: EngineInterface): Promise<void> {
  const before: Record<string, string | boolean> = {}
  for (const field of Object.keys(OFF)) {
    const now = field === 'readingLevel' ? levelOf(stored) : stored[field]
    if ((typeof now === 'string' || typeof now === 'boolean') && now !== OFF[field]) before[field] = now
  }
  if (Object.keys(before).length > 0) await $.store.set('beforeOff', before)
  await apply($, OFF)
}

/** `/immerse on`: what `/immerse off` switched off comes back as it was; what the person has on is left alone. */
async function switchOn($: EngineInterface): Promise<void> {
  const kept = await $.store.get('beforeOff')
  const before = kept && typeof kept === 'object' ? (kept as Record<string, unknown>) : {}
  const values: Record<string, string | boolean> = {}
  for (const field of Object.keys(OFF)) {
    const now = field === 'readingLevel' ? levelOf(stored) : stored[field]
    if (now !== OFF[field]) continue
    const was = before[field]
    const back = (typeof was === 'string' || typeof was === 'boolean') && was !== OFF[field] ? was : (ON[field] as string | boolean)
    if (back !== now) values[field] = back
  }
  await apply($, values)
}

/**
 * The settings as questions, one after another until one is dismissed or answered with nothing it knows:
 * for a screen that shows the engine's question dialog and nothing this plugin draws. What is to be asked
 * next is kept in the session's state, since a setting written loads the module again and this loop with it;
 * the load that follows takes it up (`begin`). Whoever takes it clears it first, so it is asked once.
 */
async function askSettings($: EngineInterface): Promise<void> {
  let view: string | null = (await $.state.get(ASKING)).value ?? null
  // Nothing owed, nothing written: a write at every load redrew the screen just as a key was pressed.
  if (view === null) return
  await $.state.set(ASKING, null)
  while (view !== null) {
    const rows = settingsRows(stored, pair)
    const asked = questionOf(rows, view)
    const answer = await $.ui.ask(asked.question, { options: asked.options, header: asked.header }).catch(() => null)
    const step: Step = answer === null ? null : stepOf(rows, view, answer)
    if (step === null) return
    if ('view' in step) {
      view = step.view
      continue
    }
    // Back to the first question, with what was set now on its labels. A write that changes something loads
    // the module again: the timer below ends with this load, and the next load asks. One that changes nothing
    // loads nothing, and the timer asks.
    await $.state.set(ASKING, 'main')
    $.clock.after(500, () => void askSettings($))
    await apply($, step.set)
    return
  }
}

/** What is drawn under the person's last message, as text; null when nothing was kept for it (yet). */
async function lastLine($: EngineInterface): Promise<string | null> {
  const text = (await $.state.get(LAST)).value ?? null
  if (text === null) return null
  const id = hash(text.trim())
  const sentAs = (await $.state.get({ ...SENT_AS, id })).value
  if (sentAs) return `↳ ${sentAs}`
  const shown = (await $.state.get({ ...SHOWN, id })).value
  if (shown) return `↳ ${pair.target.tag} ▸ ${shown}`
  const fix = (await $.state.get({ ...TR, id: fixId(text) })).value
  if (fix?.status !== 'done') return null
  const head = fixHead(fix.text)
  if (head === null) return null
  const read = readFix(fix.text)
  return [`↳ ${head}`, ...(read.kind === 'fixed' ? read.notes.map(note => `- ${note}`) : [])].join('\n')
}

/** The latest reply's translations as text, block by block; null while any is still to come or none is offered. */
async function shownText($: EngineInterface): Promise<string | null> {
  const latest = (await $.state.get(LATEST)).value ?? []
  const blocks: string[] = []
  let tag = ''
  for (const message of latest) {
    for (const c of split(message.text, pair, spoken)) {
      for (const u of offers(c)) {
        const tr = (await $.state.get({ ...TR, id: trId(u.text, u.isToNative) })).value
        if (tr?.status !== 'done') return null
        blocks.push(tr.text)
        tag = (u.isToNative ? pair.native : pair.target).tag
      }
    }
  }
  return blocks.length === 0 ? null : `${tag} ▸\n${blocks.join('\n\n')}`
}

/**
 * For a screen that looks at this session from elsewhere and shows none of what is drawn here (a terminal
 * session opened in the desktop app or on the phone): runs one of this plugin's own commands, whose answer is
 * a line of the transcript that such a screen does show. Queued by the engine until the session is idle, so
 * the line comes after the reply. Asked for until what it would say is there, a minute at most.
 */
async function announce($: EngineInterface, what: 'last' | 'shown', tries = 60): Promise<void> {
  const text = what === 'last' ? await lastLine($) : await shownText($)
  if (text !== null) return void $.command.run({ command: 'immerse', args: what }).catch(() => undefined)
  if (tries > 0) $.clock.after(1000, () => void announce($, what, tries - 1))
}

/** Starts the translation of every block the latest reply offers. */
async function translateLatest($: EngineInterface): Promise<void> {
  const latest = (await $.state.get(LATEST)).value ?? []
  for (const message of latest) for (const c of split(message.text, pair, spoken)) for (const u of offers(c)) $.clock.after(0, () => void translate($, u.text, trId(u.text, u.isToNative), undefined, u.isToNative))
}

/** Takes the form away. */
async function closeMenu($: EngineInterface): Promise<void> {
  await $.state.set(MENU, null)
}

/** Shows the form: the settings (`main`), or a page of a row's choices. */
async function showMenu($: EngineInterface, view: string, page = 0): Promise<void> {
  await $.state.set(MENU, { view, page })
}

/** A row pressed: a switch flips where it is, any other row shows its choices. */
async function pressRow($: EngineInterface, row: Row): Promise<void> {
  if (!row.isSwitch) return showMenu($, row.key)
  const next = row.choices.find(c => !c.isNow)
  if (next) await apply($, next.set)
}

/** A choice pressed: back to the settings, then the write, which loads the plugin again (the form is kept in the state). */
async function pressChoice($: EngineInterface, values: Values): Promise<void> {
  await showMenu($, 'main')
  await apply($, values)
}

/** Notes a message of the latest reply in the session's state, where a reload does not lose it. */
async function noteLatest($: EngineInterface, id: string, text: string): Promise<void> {
  const latest = (await $.state.get(LATEST)).value ?? []
  if (!latest.some(m => m.id === id)) await $.state.set(LATEST, [...latest, { id, text }])
}

/** The worker's tick: previews a draft that has rested, in whichever of the pair's languages it is; clears the preview of any other. */
async function previewTick($: EngineInterface): Promise<void> {
  if (!isPreviewDue || isPreviewRunning) return
  if ((await $.clock.now()) - draftChangedAt < settings.previewDelayMs) return
  isPreviewDue = false
  const draft = latestDraft
  const kept = (await $.state.get(DRAFT)).value ?? null
  let language = (await isOn($)) && settings.hasPreview ? languageOf(draft, pair) : 'other'
  // A correction while typing is its own setting; a native-language draft left alone has nothing to preview.
  if (language === 'learning' && settings.correct !== 'both') language = 'other'
  if (language === 'native' && settings.send === 'off') language = 'other'
  if (language === 'other') {
    if (kept) await $.state.set(DRAFT, null)
    return
  }
  if (kept?.src === draft && kept.status === 'done') return
  isPreviewRunning = true
  try {
    // `sends`: Enter sends the line's text in place of the draft. A correction is shown, never sent.
    let sends = language === 'native' && settings.send === 'target'
    let label = sends ? pair.target.tag : language === 'learning' ? 'FIX' : ''
    // The band holds the settings form or a draft's line, not both: the form gives way to what is being written.
    if ((await $.state.get(MENU)).value) await $.state.set(MENU, null)
    await $.state.set(DRAFT, { src: draft, english: kept?.label === label ? kept.english : '', status: 'pending', label, sends })
    let shown: string | null = null
    if (language === 'learning') {
      // The same call the sent message's `↳` line reads: made once, here, and kept.
      await translate($, draft, fixId(draft), fixSystem(pair))
      const fix = (await $.state.get({ ...TR, id: fixId(draft) })).value
      shown = fix?.status === 'done' ? fixHead(fix.text) : null
    } else {
      const prepared = await prepare($, draft, language)
      if (typeof prepared === 'object') {
        sends = settings.send === 'target'
        label = pair.target.tag
        shown = prepared.target
      } else if (prepared === 'asTyped') {
        label = 'FIX'
        const fix = (await $.state.get({ ...TR, id: fixId(draft) })).value
        shown = fix?.status === 'done' ? fixHead(fix.text) : null
      }
    }
    if (latestDraft !== draft) return // typed on meanwhile: the next tick previews the newer draft
    await $.state.set(DRAFT, shown ? { src: draft, english: shown, status: 'done', label, sends } : null)
  } finally {
    isPreviewRunning = false
  }
}

/**
 * One model call whose answer is kept under `id`: a translation of `src`, or with `system`, what that asks
 * of it. `isToNative`: into the native language (a reply in the learned one); false, into the learned one
 * (a reply in the native one, which Claude writes when asked in it).
 */
async function translate($: EngineInterface, src: string, id: string = trId(src), system?: string, isToNative = true): Promise<void> {
  const into = isToNative ? pair : backPair()
  const ref = { ...TR, id }
  const kept = (await $.state.get(ref)).value
  const now = await $.clock.now()
  // A call that a reload cut short leaves `pending` behind for good: past a minute, try again.
  const isStale = kept?.status === 'pending' && now - (kept.at ?? 0) > 60_000
  if (kept && kept.status !== 'error' && !isStale) return
  await $.state.set(ref, { status: 'pending', text: '', at: now })
  let next: Tr
  try {
    const asked = system ?? (isTable(src) ? tableSystem(into) : translateSystem(into))
    const call = (instruction: string) => $.model.complete({ model: 'haiku', system: instruction, prompt: asText(src), maxTokens: 2000, effort: 'low', timeoutMs: 45000 })
    let r = await call(asked)
    // An answer in another language is asked for once more, saying which language it must be in. There is no
    // third try: a second answer still in another language is not shown as a translation, and the block says
    // so (and is asked for again when next opened). A text with nothing to translate comes back as it was,
    // and that stands; a table handed back unchanged does not.
    let isWrong = false
    if (r.isAnswered && !system && isMistranslated(r.text, into)) {
      r = await call(againSystem(asked, into))
      isWrong = r.isAnswered && isMistranslated(r.text, into) && (isTable(src) || r.text.trim() !== src.trim())
    }
    // A correction (the one call made with an instruction of its own) that came back as something else is
    // asked for once more too. Still not a correction, it is kept as nothing to show: commentary in the
    // learned language is never put where the corrected sentence goes.
    let text = r.isAnswered ? r.text.trim() : ''
    if (r.isAnswered && system && isFixMalformed(text, src, pair)) {
      r = await call(againFixSystem(system, pair))
      text = r.isAnswered ? (isFixMalformed(r.text, src, pair) ? 'SKIP' : r.text.trim()) : ''
    }
    next = isWrong ? { status: 'error', text: `not translated into ${into.native.name}` } : r.isAnswered ? { status: 'done', text } : { status: 'error', text: r.reason }
  } catch (err) {
    next = { status: 'error', text: (err instanceof Error ? err.message : String(err)).slice(0, 80) }
  }
  await $.state.set(ref, next)
}

/** One thing a press opens: a whole chunk (a paragraph, a list, a heading with its paragraph, a table). `isToNative`: its translation is into the native language. */
type Unit = { k: number; text: string; isToNative: boolean }

/** What a chunk offers to open: itself, when it is in one of the pair's languages. `inText`: the plugin draws its text. */
function offers(c: Chunk): (Unit & { inText: boolean })[] {
  if (!c.isProse && !c.isNative) return []
  const hasCode = /^\s*(```|~~~)/m.test(c.src)
  return [{ k: 0, text: c.src, isToNative: c.isProse, inText: !c.isTable && !hasCode }]
}

async function setOpen($: EngineInterface, rowId: string, u: Unit, isOpen: boolean): Promise<void> {
  await $.state.set({ ...OPEN, id: rowId }, isOpen)
  // Not awaited: a press has ten seconds, and a translation may take longer. The row redraws when it lands.
  if (isOpen) $.clock.after(0, () => void translate($, u.text, trId(u.text, u.isToNative), undefined, u.isToNative))
}

async function toggle($: EngineInterface, rowId: string, u: Unit): Promise<void> {
  const isOpen = (await $.state.get({ ...OPEN, id: rowId })).value ?? false
  await setOpen($, rowId, u, !isOpen)
}

/** Opens (and translates) or closes everything one message offers. Returns how many. */
async function setAll($: EngineInterface, requestId: string, chunks: readonly Chunk[], isOpen: boolean): Promise<number> {
  const work: Promise<void>[] = []
  chunks.forEach((c, i) => {
    for (const u of offers(c)) work.push(setOpen($, `${requestId}:${i}:${u.k}`, u, isOpen))
  })
  await Promise.all(work)
  return work.length
}

/** A reply's blocks, or a sample of them, and how they are to be drawn. */
type View = {
  /** The reply's request id. */
  id: string
  chunks: readonly Chunk[]
  columns: number
  isFirstOfReply: boolean
  settings: Settings
  pair: Pair
  /** A sample in the settings preview: its translations and what is open are given, the model is asked nothing, and its marks are drawn, not pressed. */
  sample?: { translations: readonly string[]; open: readonly boolean[] }
}

/** Draws a reply as the settings say. The settings preview draws its sample with it, so the sample is what a reply will be. */
async function drawReply($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], view: View) {
  const { Box, Button, Link, Markdown, Text } = $.ui.resolve(e)
  const { chunks, columns, settings, pair, sample } = view
  // `isAlways`: every translation shows with no press, so there is no mark and nothing to open or close.
  const isAlways = settings.show !== 'request'
  // Side by side needs room for two columns of text: a narrow window gets the translation below instead.
  const half = Math.floor((columns - 6) / 2)
  const isSide = settings.show === 'side' && half >= 40
  const isSlanted = settings.style === 'faint-italic'
  // A sample shows its mark at rest: nobody points at a preview. Nor does anyone on a phone: a finger rests
  // nowhere, and a hover is shown as a pointer moves.
  const isMarkHidden = settings.markShown === 'hover' && !sample && e.surface !== 'mobile'
  // The terminal draws a reply's markdown in the reply's own colour, so a faint table is drawn there from rows
  // of text. A page draws its own table, faint as asked, where a grid of text would not line up in its font.
  const isGrid = e.surface === 'terminal'

  // Which language is read first. A chunk in the other one changes places with its translation: the translation
  // is drawn as the reply and the reply's own text is what shows beside it, below it or behind the mark.
  const isNativeFront = settings.front === 'native'
  // Blocks change places with their translations only in a reply mostly in the other language, and a quote
  // never does: it is what someone said, in the words they said it.
  const isReplyOther = isMostlyOther(chunks, isNativeFront)
  const behindTag = isNativeFront ? pair.target.tag : pair.native.tag

  type Laid = { lead: string; pieces: Piece[]; isHeading: boolean }
  /** A text as rows that fit `room` columns, each with its list marker or indent. */
  const lay = (text: string, room: number): Laid[] => {
    const laid: Laid[] = []
    for (const line of linesOf(text)) {
      if (line.isGap) {
        laid.push({ lead: '', pieces: [], isHeading: false })
        continue
      }
      const leadWidth = widthOf(line.lead)
      wrap(piecesOf(line.text), Math.max(20, room - leadWidth)).forEach((pieces, r) =>
        laid.push({ lead: r === 0 ? line.lead : ' '.repeat(leadWidth), pieces, isHeading: line.isHeading }),
      )
    }
    return laid
  }
  /** One laid row's words. `isBehind`: drawn as the second language is, faint. */
  const words = (row: Laid, isBehind: boolean) => (
    <Text dimColor={isBehind} italic={isBehind && isSlanted}>
      {row.lead}
      {row.pieces.length === 0
        ? ' '
        : row.pieces.map(piece =>
            piece.kind === 'plain' && !row.isHeading ? (
              piece.text
            ) : piece.kind === 'link' && piece.href ? (
              // A link opens where it goes: drawn by the terminal as one (OSC 8), underlined as the reply's are.
              <Link href={piece.href}>
                <Text underline italic={isBehind && isSlanted}>
                  {piece.text}
                </Text>
              </Link>
            ) : (
              <Text
                bold={row.isHeading || piece.kind === 'bold'}
                italic={piece.kind === 'italic' || (isBehind && isSlanted)}
                underline={piece.kind === 'link'}
                color={piece.kind === 'code' && !isBehind ? 'permission' : undefined}
              >
                {piece.text}
              </Text>
            ),
          )}
    </Text>
  )
  /** A text holding a table or code, drawn faint: at the terminal a table from rows of text, since the engine's own keeps the reply's colour there. */
  const behindBlock = (text: string, isTableText: boolean) => {
    // A table that fits is drawn as it is; a wider one with its cells wrapped. Both by the plugin, so both grey.
    const table = isTableText && isGrid ? (tableLines(text, columns - 4) ?? wrappedTableLines(text, columns - 4)) : null
    if (table) {
      return (
        <Box flexDirection="column">
          {table.map(line => (
            <Text dimColor>{line}</Text>
          ))}
        </Box>
      )
    }
    return isTableText ? <Markdown text={text} dimColor /> : <Text dimColor>{text}</Text>
  }

  // The reply's text as last drawn, for a block that waits to see whether it is still being written.
  const whole = chunks.map(c => c.src).join('\n\n')
  const drawing = `${e.surface}:${view.id}`
  if (!sample && e.surface !== 'terminal') {
    written.delete(drawing)
    written.set(drawing, whole)
    // The oldest go: a reply long finished is not waited on.
    for (const key of written.keys()) {
      if (written.size <= 200) break
      written.delete(key)
    }
  }
  let total = 0
  let openTotal = 0
  const rows = await Promise.all(
    chunks.map(async (c, i) => {
      const u = offers(c)[0]
      const rowId = `${view.id}:${i}:0`
      const isOpen = u ? isAlways || (sample ? (sample.open[i] ?? false) : ((await $.state.get({ ...OPEN, id: rowId })).value ?? false)) : false
      // A chunk in the language that is not read first changes places with its translation, which is then
      // the text read and so wanted at once: an English reply at level 1, a Japanese one at level 4.
      const needsSwap = Boolean(u) && u?.isToNative === isNativeFront && isReplyOther && !isQuote(c.src)
      const isWanted = Boolean(u) && (isOpen || needsSwap)
      const tr: Tr | null = !u || !isWanted ? null : sample ? { status: 'done', text: sample.translations[i] ?? '' } : ((await $.state.get({ ...TR, id: trId(u.text, u.isToNative) })).value ?? null)
      // Shown with no press: the translation is asked for as the chunk is drawn. Once asked, the state holds
      // it (pending, then done), so drawing the chunk again asks nothing.
      // An app's page asks for a reply while it is being written, the text so far each time: there the last
      // block may still grow, and waits until the reply's text has rested. A block with one after it is done.
      if (u && (isAlways || needsSwap) && !tr && !sample) {
        // A block that changes places with its translation does so by the language most of the reply is in,
        // which is not known until the reply is whole: it waits too.
        const mayChange = i === chunks.length - 1 || !isAlways
        const rest = e.surface !== 'terminal' && mayChange ? WRITING_REST_MS : 0
        $.clock.after(rest, () => {
          if (rest > 0 && written.get(drawing) !== whole) return
          void translate($, u.text, trId(u.text, u.isToNative), undefined, u.isToNative)
        })
      }
      // A call a reload cut short leaves `pending` behind, and with no press nothing asks again: once it would
      // be stale it is asked for once more. Only one still pending: one that came back, or failed, is left.
      if (u && (isAlways || needsSwap) && tr?.status === 'pending' && !sample) {
        const asked = tr.at
        $.clock.after(61_000, async () => {
          const now = (await $.state.get({ ...TR, id: trId(u.text, u.isToNative) })).value
          if (now?.status === 'pending' && now.at === asked) await translate($, u.text, trId(u.text, u.isToNative), undefined, u.isToNative)
        })
      }
      const done = tr?.status === 'done' ? tr.text : null
      // Until its translation arrives a chunk is read as written, with nothing to open yet.
      const isSwapped = needsSwap && done !== null
      const isPressable = Boolean(u) && !isAlways && (!needsSwap || isSwapped)
      if (u && (!needsSwap || isSwapped)) total++
      if (u && isOpen && (!needsSwap || isSwapped)) openTotal++

      // A chunk the plugin draws itself can have the other language beside it; one the engine draws is too wide.
      const isBeside = isSide && Boolean(u?.inText)
      const room = isBeside ? half : columns - 4 // 2 for the gutter, 2 spare: a row that reaches the edge is cut

      // What shows beside the chunk, below it or behind its mark.
      let behind = null
      if (u && isOpen) {
        if (isSwapped) behind = u.inText ? <Box flexDirection="column">{lay(c.src, room).map(row => words(row, true))}</Box> : behindBlock(c.src, c.isTable)
        else if (needsSwap) behind = isAlways ? <Text dimColor>{tr?.status === 'error' ? `✗ ${tr.text}` : '…'}</Text> : null
        else if (done !== null && c.isTable) behind = behindBlock(done, true)
        else if (done !== null && u.inText)
          // Laid out as the reply is: the small model is asked for plain text and still keeps a heading's
          // or a list's marks at times, which are then drawn, not shown.
          behind = <Box flexDirection="column">{lay(done, room).map(row => words(row, true))}</Box>
        else
          behind = (
            <Text dimColor italic={isSlanted}>
              {done ?? (tr?.status === 'error' ? `✗ ${tr.text}` : '…')}
            </Text>
          )
      }

      // A drawing of a reply draws the bullet that opens it, as the terminal does; the desktop app opens a reply
      // with none (seen in the app, 2026-12-07), and an app's page not yet seen is taken to be as the desktop app's.
      const bullet = i === 0 && view.isFirstOfReply && e.surface === 'terminal' ? '●' : ' '
      // In a sample the mark is text: the keyboard moving through the settings does not stop on it.
      const mark =
        !isPressable || !u ? null : sample ? (
          <Text>{isOpen ? '▾' : settings.mark}</Text>
        ) : (
          <Button key={`g${i}`} plain label={isOpen ? '▾' : settings.mark} onPress={() => toggle($, rowId, u)} />
        )
      // Drawn over its gutter cell, so nothing moves; hidden until the pointer is on the chunk unless set to show always.
      const overCell = mark ? (
        isMarkHidden ? (
          <Box position="absolute" top={0} left={0} display="none" hover={{ display: 'flex' }}>
            {mark}
          </Box>
        ) : (
          <Box position="absolute" top={0} left={0}>
            {mark}
          </Box>
        )
      ) : null

      // The text read first: the chunk as written, or its translation once that is in front.
      const front = isSwapped ? (done ?? c.src) : c.src
      // Where both languages always show, a table has the other language's table beside it, as a paragraph
      // has, when both fit half the window; the plugin draws the two from rows of text. Wider, they go one
      // under the other. A page draws the two tables itself, beside each other where the rows would fit.
      const other = !u || !isOpen ? null : isSwapped ? c.src : needsSwap ? null : done
      const laidBeside = isSide && c.isTable && other !== null ? tablesBeside(front, other, half) : null
      const tables = isGrid ? laidBeside : null
      let block
      if (tables) {
        block = (
          <Box flexDirection="column">
            {tables.front.map((line, k) => (
              <Box flexDirection="row">
                <Box width={2} flexShrink={0}>
                  <Text>{k === 0 ? bullet : ' '}</Text>
                </Box>
                <Text>{line}</Text>
              </Box>
            ))}
          </Box>
        )
        behind = (
          <Box flexDirection="column">
            {tables.behind.map(line => (
              <Text dimColor>{line}</Text>
            ))}
          </Box>
        )
      } else if (!u) {
        block = (
          <Box flexDirection="row">
            <Box width={2} flexShrink={0}>
              <Text>{bullet}</Text>
            </Box>
            <Box flexDirection="column" flexGrow={1} flexShrink={1}>
              <Markdown text={c.src} />
            </Box>
          </Box>
        )
      } else if (u.inText) {
        // Prose: plain text, never highlighted, drawn row by row, each row with its own gutter cell.
        // The first cell holds the reply's bullet; the mark shows over the cell of the line the setting names.
        const laid = lay(front, room)
        const markRow = settings.markAt === 'first' ? 0 : laid.length - 1
        block = (
          <Box flexDirection="column">
            {laid.map((row, k) => (
              <Box flexDirection="row">
                <Box width={2} flexShrink={0}>
                  <Text>{k === 0 ? bullet : ' '}</Text>
                  {k === markRow && overCell}
                </Box>
                {words(row, false)}
              </Box>
            ))}
          </Box>
        )
      } else {
        // A table, or prose that ends in code: drawn by the engine, so its height is not known here. For the
        // last line the gutter stretches to the chunk, the bullet at its top and the mark at its bottom (such
        // a chunk has two lines or more). For the first line the mark shows over the bullet's cell.
        block = (
          <Box flexDirection="row">
            {settings.markAt === 'first' ? (
              <Box width={2} flexShrink={0}>
                <Text>{bullet}</Text>
                {overCell}
              </Box>
            ) : (
              <Box width={2} flexShrink={0} flexDirection="column" justifyContent="space-between">
                <Text>{bullet}</Text>
                {mark && (isMarkHidden ? <Box display="none" hover={{ display: 'flex' }}>{mark}</Box> : <Box>{mark}</Box>)}
              </Box>
            )}
            <Box flexDirection="column" flexGrow={1} flexShrink={1}>
              <Markdown text={front} />
            </Box>
          </Box>
        )
      }

      return (
        // The keyed Box is the hover area: the chunk with its gutter, what is behind it, and the cells to their right.
        <Box key={mark && !sample ? `h${i}` : undefined} flexDirection={isBeside || laidBeside ? 'row' : 'column'} marginTop={i === 0 || sample ? 0 : 1}>
          {isBeside || laidBeside ? (
            <Box key={laidBeside ? `tables-beside-${i}` : undefined} width={half + 2} flexShrink={0}>
              {block}
            </Box>
          ) : (
            block
          )}
          {behind && (
            <Box paddingLeft={2} width={isBeside || laidBeside ? half + 2 : undefined} flexShrink={1}>
              {behind}
            </Box>
          )}
        </Box>
      )
    }),
  )

  return (
    <Box flexDirection="column">
      {rows}
      {settings.hasAllButtons && !isAlways && !sample && total >= 2 && (
        <Box flexDirection="row" gap={2} paddingLeft={2} marginTop={1}>
          {openTotal < total && (
            <Button key="all-open" plain dimColor label={`▸▸ ALL ${behindTag} OPEN`} onPress={() => setAll($, view.id, chunks, true)} />
          )}
          {openTotal > 0 && (
            <Button key="all-close" plain dimColor label={`▾▾ ALL ${behindTag} CLOSE`} onPress={() => setAll($, view.id, chunks, false)} />
          )}
        </Box>
      )}
    </Box>
  )
}

/** Holds the line above the box, kept from before this load, against the box as it is now; an edit since then has said so already. */
async function reconcileDraft($: EngineInterface): Promise<void> {
  let now = ''
  try {
    now = (await $.prompt.read()).text
  } catch {
    // Nothing answers for the box: it is taken to be empty.
  }
  if (isPreviewDue) return
  latestDraft = now
  isPreviewDue = true
}

/**
 * Away from a terminal the box is read, and a change in it is a draft. Claude Code Desktop reports no edit while
 * a conversion (Japanese input) is under way, only once it is confirmed; its page's read gives the box as it
 * stands, the text being converted in it.
 */
let isReading = false
async function watchBox($: EngineInterface): Promise<void> {
  if (!isPageOn || !settings.hasPreview || isReading) return
  const sent = sends
  isReading = true
  const read = await $.prompt.read().catch(() => null)
  isReading = false
  if (!read || !isPageOn || sent !== sends || read.text === box) return
  const { text } = read
  box = text
  await noteDraft($, text)
}

/**
 * Changes the roster of pages on screen, one change at a time. Each change reads the roster and writes it: two
 * screens attaching close together each read it before the other had written, and one of them was lost (seen
 * with the app's engine, 2026-12-11: the page still on screen was taken to have left, and its box went unread).
 */
let rosterWork: Promise<unknown> = Promise.resolve()
function roster($: EngineInterface, change: (pages: readonly string[]) => readonly string[]): Promise<readonly string[]> {
  const done = rosterWork.then(async () => {
    const before = (await $.state.get(PAGES)).value ?? []
    const after = change(before)
    if (after !== before) await $.state.set(PAGES, [...after])
    return after
  })
  rosterWork = done.catch(() => undefined)
  return done
}

/** Whether `/immerse` has been made known in this load. */
let isKnown = false
/**
 * Makes `/immerse` a command: as the session starts, screen or none. It was made known only once a screen had
 * attached, and a load while the session was off screen left `/immerse` no command: typed next, it went to
 * Claude as words (seen in the author's desktop session, 2026-12-11).
 */
async function makeKnown($: EngineInterface): Promise<void> {
  if (isKnown) return
  isKnown = true
  await $.command.register({
    name: 'immerse',
    description: 'Show the settings above the prompt. /immerse list: the settings as text; /immerse 3: a row’s choices; /immerse 3 2: pick one. /immerse on, off: all help at once. /immerse open, close: the latest reply’s translations',
    argumentHint: '[list|<row> [<choice>]|on|off|open|close]',
  })
}

/** What the plugin sets going once someone is there to see it: at the start of a terminal session, or as an app's screen attaches. */
async function begin($: EngineInterface): Promise<void> {
  if (isBegun) return
  isBegun = true
  // Loaded again by a setting the form wrote: the line above the box is kept in the session's state, which outlives a reload; the box it came from may
  // have been sent since. It is held against the box as it is now: a draft still there keeps it. Read after
  // this hook answers: a screen attaching answers nothing until its attach is done.
  $.clock.after(0, () => void reconcileDraft($))
  // Questions a setting's write cut short: the load that write caused goes on with them.
  $.clock.after(0, () => void askSettings($))
  $.clock.every(250, () => void previewTick($))
  if (!isAtTerminal) $.clock.every(300, () => void watchBox($))
  await makeKnown($)
}

export const register: Register = (on, options) => {
  pair = pairOf(String(options.nativeLanguage ?? ''), String(options.targetLanguage ?? ''))
  settings = readSettings(options)
  spoken = isWithClaudeInTarget(levelOf(options)) ? 'target' : 'native'
  stored = options

  // Which messages are the latest reply, for /immerse. Module values: a reload starts them over.
  // A reload, a resize or a scroll draws old messages again, so "drawn lately" is not "latest":
  // a message belongs to the latest reply when it was first drawn after the latest turn began.
  const drawn = new Map<string, Chunk[]>() // every message drawn since the load
  let before = new Set<string>() // those already drawn when the latest turn began
  let hasTurn = false
  let recent = new Map<string, Chunk[]>()

  on('session.start', async ($, e, next) => {
    // A setting written in an app's session loads the module again after the app's screen has attached.
    isAtTerminal = e.isInteractive
    // Never the start's failure: a session where a command cannot be made known starts all the same.
    // Not waited for: the start goes on as it did, and a screen attaching meanwhile finds it as before.
    void makeKnown($).catch(() => {
      isKnown = false
    })
    if (e.isInteractive) {
      isActive = true
      await begin($)
    } else if (!isBegun) {
      // Off while the screens are asked for, unless a page has drawn already: an app's page attaching or
      // drawing meanwhile switches it on itself.
      isActive = isPageOn
      if ((await $.session.surfaces()).some(surface => surface !== 'terminal')) await onPage($)
    }
    return next(e)
  })

  on('session.attach', async ($, e, next) => {
    // An app's screen (desktop, vscode, mobile) switches the session on: someone is there to see it. A page
    // attaches each time the session comes on screen, so it gets no word of it.
    if (e.surface !== 'terminal') {
      await onPage($)
      await roster($, pages => (pages.includes(e.clientId) ? pages : [...pages, e.clientId]))
    }
    return next(e)
  })

  on('session.detach', async ($, e, next) => {
    if (e.surface !== 'terminal') {
      // Kept in the session's state: a setting written reloads the module, and a page on screen does not attach again.
      const pages = await roster($, all => all.filter(id => id !== e.clientId))
      isPageOn = pages.length > 0
    }
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    before = new Set(drawn.keys())
    recent = new Map()
    hasTurn = true
    await $.state.set(LATEST, [])
    return next(e)
  })

  // A reply to a message from the bridge, at a level that shows every block's translation with no press: the
  // translations are also said as a command's answer, since the screen the message came from draws none.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (isLastFromBridge && (settings.show === 'side' || settings.show === 'below') && (await isOn($))) {
      isLastFromBridge = false
      await translateLatest($)
      $.clock.after(0, () => void announce($, 'shown'))
    }
    return r
  })

  on('command.run', { command: 'immerse' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    // The form is drawn by this session's own screens. A terminal session looked at from the desktop app or
    // the phone is drawn by that screen alone (the app asks nothing of a session it did not start), so a
    // command from there (`bridge`) is answered with the settings as text, and the same numbers work them.
    const rows = settingsRows(stored, pair)
    const usage = 'Usage: /immerse shows the settings; /immerse list shows them as text, /immerse 3 a row\'s choices, /immerse 3 2 picks one. /immerse on, off: all help at once. /immerse open, close: the latest reply’s translations; /immerse last, shown: the line under your last message, and those translations, as text.'
    if (arg === '' && e.origin.kind !== 'bridge') {
      await showMenu($, 'main')
      return { text: 'Settings are above the prompt.', isTextDisplayOnly: true }
    }
    // What is drawn at this session's own screens, as text: for a screen that shows a command's answer alone.
    if (arg === 'last') return { text: (await lastLine($)) ?? 'Nothing is kept for your last message.', isTextDisplayOnly: true }
    if (arg === 'shown') return { text: (await shownText($)) ?? 'No translation of the latest reply is ready. /immerse open asks for them.', isTextDisplayOnly: true }
    if (arg === 'open' && e.origin.kind === 'bridge' && settings.show !== 'never') {
      await translateLatest($)
      $.clock.after(0, () => void announce($, 'shown'))
      return { text: 'Translating the latest reply: it comes as a line here once it is ready.', isTextDisplayOnly: true }
    }
    if (arg === '' || arg === 'list' || /^\d/.test(arg)) {
      const ask = askOf(rows, arg)
      // From the bridge with nothing after it: the settings as text, and as questions to click through. The
      // engine's question dialog is shown on a screen that looks at a terminal session (seen in the app).
      if (arg === '') {
        await $.state.set(ASKING, 'main')
        $.clock.after(0, () => void askSettings($))
      }
      if (ask.kind === 'list') return { text: listText(rows), isTextDisplayOnly: true }
      if (ask.kind === 'choices') return { text: choicesText(ask.row, ask.number), isTextDisplayOnly: true }
      if (ask.kind === 'unknown') return { text: usage, isTextDisplayOnly: true }
      await apply($, ask.choice.set)
      return { text: `${ask.row.name}: ${ask.choice.label}${ask.choice.about === '' || ask.row.isSwitch ? '' : ` — ${ask.choice.about}`}`, isTextDisplayOnly: true }
    }
    // The shortcuts write what the form writes: there is one place a setting is kept.
    if (arg === 'on' || arg === 'off') {
      if (arg === 'off') {
        await switchOff($)
        return { text: 'Immerse is off: the level is Off and typing help is off. /immerse on brings them back; /immerse shows the settings.', isTextDisplayOnly: true }
      }
      await switchOn($)
      return { text: 'Immerse is on. /immerse shows the settings.', isTextDisplayOnly: true }
    }
    if (arg === 'open' && settings.show === 'never') return { text: 'Reading is off (the level is Off), so there is nothing to open. /immerse on brings it back.', isTextDisplayOnly: true }
    if (arg !== 'open' && arg !== 'close') return { text: usage, isTextDisplayOnly: true }
    // `close` closes everything on screen (no model call); `open` covers the latest reply alone.
    const isOff = arg === 'close'
    // The latest reply is in the module since its turn began, or in the session's state from before a reload.
    const kept = recent.size > 0 || isOff ? [] : ((await $.state.get(LATEST)).value ?? [])
    const targets = isOff ? drawn : recent.size > 0 ? recent : new Map(kept.map(m => [m.id, split(m.text, pair, spoken)] as const))
    const counts = await Promise.all([...targets].map(([requestId, chunks]) => setAll($, requestId, chunks, !isOff)))
    const n = counts.reduce((a, b) => a + b, 0)
    if (isOff) return { text: 'Closed every translation.', isTextDisplayOnly: true }
    if (n === 0) return { text: `No reply to open yet since the plugin loaded. Use the ALL OPEN button at the end of a message.`, isTextDisplayOnly: true }
    return { text: `Opened ${n} block(s) of the latest reply.`, isTextDisplayOnly: true }
  })

  // The first question for a typed message: which language is it in?
  //   native (or mixed)  -> it is sent in the learned language; the transcript keeps what was typed, that under it
  //   learning           -> it is sent as typed and corrected beside the conversation: the model never sees that
  //   unsure             -> the pair shares its letters: the model says which of the two it is
  //   other              -> it is sent as typed and nothing is done (a third language, code, a word or two)
  on('prompt.submit', async ($, e, next) => {
    // Claude Code Desktop puts notes for Claude before what was typed: they go on as they came, and only the
    // rest is the person's message.
    const { aside, typed: text } = isAtTerminal ? { aside: '', typed: e.text } : asideOf(e.text)
    if (e.command || e.isMeta || !(await isOn($))) return next(e)
    // Only what the person wrote is the plugin's: typed at the terminal or in the desktop app, or sent by Remote Control. A
    // background task's notification, another session's message or a scheduled prompt also arrives here,
    // and was once taken for a message in the native language, sent in English and read aloud at length.
    if (e.origin && !isPersons(e.origin.kind)) return next(e)
    await $.state.set(LAST, text)
    // From a screen that shows nothing drawn here: the line is also said as a command's answer, once it is there.
    isLastFromBridge = e.origin?.kind === 'bridge'
    if (isLastFromBridge) $.clock.after(0, () => void announce($, 'last'))
    // The lines under a row are kept by its text: what an earlier send of the same words kept is no longer so.
    await $.state.set({ ...SENT_AS, id: hash(text.trim()) }, null)
    await $.state.set({ ...SHOWN, id: hash(text.trim()) }, null)
    // A message is on its way: the settings form has done its work and gives the band back.
    if ((await $.state.get(MENU)).value) await $.state.set(MENU, null)
    // Away from a terminal the box it was typed in is empty now, and nothing says so (Claude Code Desktop):
    // the line above it goes. A terminal says so as its box empties, and a message from the phone leaves the
    // draft at the terminal where it was. What follows here still reads the line's last state.
    // The box is read until the app has emptied it, and still holds what was sent: that is not a new draft.
    if (!isAtTerminal && e.origin?.kind === 'composer') {
      sends++
      box = text
      await noteDraft($, '')
    }
    const language = languageOf(text, pair)
    if (language === 'other') return next(e)
    if (language === 'learning') {
      if (settings.correct !== 'off')
        $.clock.after(0, async () => {
          await translate($, text, fixId(text), fixSystem(pair))
          await speakFix($, text)
        })
      return next(e)
    }
    // Sent as typed. At levels 1 and 2 the person and Claude talk in the native language, and a note beside
    // the message says so: in a session that has been in the learned language Claude goes on answering in
    // it, and every block of the reply would then be translated back.
    if (language === 'native' && settings.send !== 'target') {
      // With help while typing on, the learned-language version is shown under the message once sent, as it
      // was above the prompt box while typing: the preview's, or made now. Shown only, never sent.
      if (settings.send === 'preview') {
        const draft = (await $.state.get(DRAFT)).value
        const id = hash(text.trim())
        if (draft?.status === 'done' && draft.src === text && draft.label === pair.target.tag) {
          await $.state.set({ ...SHOWN, id }, draft.english)
          speak($, draft.english)
        } else
          $.clock.after(0, async () => {
            const english = await ask($, toTargetSystem(pair), text)
            if (english === '') return
            await $.state.set({ ...SHOWN, id }, english)
            speak($, english)
          })
      }
      const isNativeSpoken = settings.show !== 'never' && settings.front === 'native'
      return next(isNativeSpoken ? { ...e, context: [...(e.context ?? []), replyNote(pair.native)] } : e)
    }

    // The preview already did this draft's work: Enter sends with no wait.
    const draft = (await $.state.get(DRAFT)).value
    const prepared = draft?.status === 'done' && draft.src === text ? (draft.sends ? { target: draft.english } : 'asTyped') : await prepare($, text, language)
    if (prepared === 'asTyped' || settings.send !== 'target') return next(e)
    if (prepared === 'failed') {
      $.ui.toast(`immerse: could not make the ${pair.target.name} version; sent as typed`)
      return next(e)
    }
    await $.state.set({ ...SENT, id: hash(prepared.target) }, text)
    // An app's page had the message as typed before the engine wrote it back as it went: its row may hold either.
    await $.state.set({ ...SENT_AS, id: hash(text.trim()) }, prepared.target)
    // Messages typed while Claude was working go as one, a blank line between them, and the page keeps a row
    // for each (seen in the app): the line goes under the last of them.
    const last = text.trim().split(/\n\s*\n/).at(-1)?.trim() ?? ''
    if (!isAtTerminal && last !== '' && last !== text.trim()) await $.state.set({ ...SENT_AS, id: hash(last) }, prepared.target)
    speak($, prepared.target)
    // The person's own words go with the message, beside it and not shown: Claude reads the learned-language
    // version as the message and answers in that language, and has the original for what a translation loses.
    // The last sentence is needed: with the original in view and nothing said, it answers in the original's language.
    const original =
      `The user is practising ${pair.target.name}. Their message in this turn is the ${pair.target.name} version of what they typed in ${pair.native.name}. ` +
      `This is their original wording, given only so that its exact meaning is not lost:\n<original-message language="${pair.native.name}">\n${text}\n</original-message>\n` +
      replyNote(pair.target)
    return next({ ...e, text: aside + prepared.target, context: [...(e.context ?? []), original] })
  })

  // While the person types, above the prompt box: a native-language draft's English (what Enter will send),
  // or a learned-language draft as it would read corrected.
  on('prompt.edit', async ($, e, next) => {
    const after = await next(e)
    box = after.text
    await noteDraft($, after.text)
    return after
  })

  on('prompt.change', async ($, e, next) => {
    const r = await next(e)
    box = e.text
    await noteDraft($, e.text)
    return r
  })


  // The settings, while `/immerse` has them open, in place of the line a draft gets: one form, the same on
  // every surface. Buttons alone, the one control every surface draws and presses (a click, a tap, or a digit
  // in an empty prompt box: the types promise no other key without the band focused); the prompt box is never
  // used.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Loaded again with an app's page on screen, the roster may have said nothing of it (seen in the app);
    // the page asking for the band says so. A render cannot wait on work: it is set going after this answer.
    // It may ask before the load's start is heard: a page drawing is no terminal.
    if (e.surface !== 'terminal' && !isBegun) {
      isPageOn = true
      isActive = true
      isAtTerminal = false
      $.clock.after(0, () => void onPage($))
    }
    const menu = (await $.state.get(MENU)).value
    if (!menu || e.props.hasSurvey || !(await isOn($))) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const columns = Math.max(40, e.props.bodyColumns ?? 100)
    const rows = settingsRows(stored, pair)
    const open = rows.find(r => r.key === menu.view)
    const title = <Text bold>{open ? `Immerse settings › ${open.name}` : 'Immerse settings'}</Text>

    // A row's choices: one page of them, each its digit, 0 back to the settings, and 9 the next page where
    // they are more than nine (the languages).
    if (open) {
      const { from, to, page, pages } = pageOf(open.choices.length, menu.page ?? 0)
      return (
        <Box flexDirection="column">
          {title}
          <Button key="back" plain hotkey="0" label="← Back" onPress={() => showMenu($, 'main')} />
          {open.choices.slice(from, to).map((c, i) => (
            <Button key={c.key} plain hotkey={String(i + 1)} label={`${c.isNow ? '●' : '○'} ${c.label}${c.about === '' ? '' : ` — ${c.about}`}`} onPress={() => pressChoice($, c.set)} />
          ))}
          {pages > 1 && <Button key="more" plain hotkey="9" label={`More › (${page + 1}/${pages})`} onPress={() => showMenu($, open.key, page + 1)} />}
        </Box>
      )
    }

    // The settings, each its digit, 0 to close; under them the level in force as an exchange: what is typed,
    // what Claude gets, and its answer as the level draws it. With Claude in the learned language the answer
    // is in it; in the native one, or with nothing done, Claude answers in the language it was asked in.
    const now = rows.find(r => r.key === 'level')?.choices.find(c => c.isNow)
    const level = String(now?.set.readingLevel ?? 'Off')
    const samples = samplesOf(pair)
    const isInTarget = isWithClaudeInTarget(level)
    const drawn = readSettings({ ...stored, readingLevel: level })
    const [said, other] = isInTarget ? [samples.target, samples.native] : [samples.native, samples.target]
    const [n, t] = [pair.native.name, pair.target.name]
    // The second block is a table where the band has rows for it under the list, and a sentence where not.
    const hasTable = hasRoomForTable(e.props.maxRows ?? 0, rows.length + 1, drawn.show === 'side')
    const blocks = (sample: typeof said): readonly string[] => (hasTable ? [sample.reply[0], sample.table] : sample.reply)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={3}>
          {title}
          <Button key="close" plain hotkey="0" label="Close" onPress={() => closeMenu($)} />
        </Box>
        {rows.map((r, i) => (
          <Button key={r.key} plain hotkey={String(i + 1)} label={`${r.name}: ${r.shown}${r.isSwitch ? '' : ' ›'}`} onPress={() => pressRow($, r)} />
        ))}
        {now && hasRoomForPreview(e.props.maxRows ?? 0, rows.length + 1) && (
          <Box flexDirection="column" marginTop={1}>
            <Text dimColor>{`Preview · ${now.label}${now.about === '' ? '' : ` · ${now.about}`}`}</Text>
            <Box flexDirection="column" paddingLeft={2}>
              <Text>{`❯ ${samples.native.asked}`}</Text>
              {isInTarget && <Text dimColor>{`  ↳ ${samples.target.asked}`}</Text>}
              <Text dimColor>{`Claude gets: ${isInTarget ? `${samples.target.asked}  (with your ${n} beside it, so no meaning is lost)` : samples.native.asked}`}</Text>
              <Text dimColor>{`Claude answers in ${isInTarget ? t : n}${level === 'Off' ? ', and nothing is done to it' : ''}:`}</Text>
              {drawn.show === 'never' ? (
                <Box flexDirection="column">
                  {blocks(said)
                    .flatMap((block, i) => (hasTable && i === 1 ? (tableLines(block, columns - 4) ?? [block]) : [block]))
                    .map(line => (
                      <Text>{`  ${line}`}</Text>
                    ))}
                </Box>
              ) : (
                await drawReply($, e, {
                  id: 'preview',
                  chunks: blocks(said).map((src, i) => ({ src, isProse: isInTarget, isNative: !isInTarget, isTable: hasTable && i === 1 })),
                  columns: Math.min(columns, 100),
                  isFirstOfReply: false,
                  settings: drawn,
                  pair,
                  // With a table the sentence is the block shown open: an open table would be five rows more.
                  sample: { translations: blocks(other), open: hasTable ? [true, false] : [false, true] },
                })
              )}
            </Box>
          </Box>
        )}
      </Box>
    )
  })


  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const draft = (await $.state.get(DRAFT)).value
    if (e.props.hasSurvey || !draft || (draft.english === '' && draft.status !== 'pending')) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Text dimColor>{draft.label === '' ? '▸ ' : `${draft.label} ▸ `}</Text>
        <Box flexShrink={1}>
          <Text dimColor={draft.status !== 'done'}>{draft.english === '' ? '…' : draft.english}</Text>
        </Box>
      </Box>
    )
  })

  // Under a typed message, with no press, all dim:
  //   native   -> the row shows what was typed, then `↳` the English that was sent
  //   learning -> `↳` the corrected sentence, then the notes
  // The person's own row alone: at the terminal it says so (`composer`, or `bridge` from the phone). The
  // desktop app's page gives `sdk` for a message typed in it and the real origin for every other row (read
  // from its code), so away from a terminal `sdk` is the person's too.
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const text = isAtTerminal ? e.props.text : asideOf(e.props.text).typed
    const isOwn = isPersons(e.props.origin.kind) || (e.surface !== 'terminal' && e.props.origin.kind === 'sdk')
    if (!isOwn || !(await isOn($))) return next(e)
    const typed = (await $.state.get({ ...SENT, id: hash(text.trim()) })).value
    const { Box, Text } = $.ui.resolve(e)

    if (typed) {
      const row = await next({ ...e, props: { ...e.props, text: typed } })
      return (
        <Box flexDirection="column">
          {row}
          <Box flexDirection="row" paddingLeft={2}>
            <Text dimColor>↳ </Text>
            <Box flexShrink={1}>
              <Text dimColor>{text.trim()}</Text>
            </Box>
          </Box>
        </Box>
      )
    }

    // The row holds the message as typed (an app's page), and its learned-language version was sent: that under it.
    const sentAs = (await $.state.get({ ...SENT_AS, id: hash(text.trim()) })).value
    if (sentAs) {
      const row = await next(e)
      return (
        <Box flexDirection="column">
          {row}
          <Box flexDirection="row" paddingLeft={2}>
            <Text dimColor>↳ </Text>
            <Box flexShrink={1}>
              <Text dimColor>{sentAs}</Text>
            </Box>
          </Box>
        </Box>
      )
    }

    // Sent as typed in the native language: its learned-language version under it, marked as the line above
    // the prompt box marks it, so that it does not read as what was sent.
    const shown = (await $.state.get({ ...SHOWN, id: hash(text.trim()) })).value
    if (shown) {
      const row = await next(e)
      return (
        <Box flexDirection="column">
          {row}
          <Box flexDirection="row" paddingLeft={2}>
            <Text dimColor>↳ </Text>
            <Box flexShrink={1}>
              <Text dimColor>{`${pair.target.tag} ▸ ${shown}`}</Text>
            </Box>
          </Box>
        </Box>
      )
    }

    const row = await next(e)
    const fix = (await $.state.get({ ...TR, id: fixId(text) })).value
    if (!fix) return row

    let head = '…'
    let points: string[] = []
    if (fix.status === 'error') head = `✗ ${fix.text}`
    else if (fix.status === 'done') {
      const shown = fixHead(fix.text)
      if (shown === null) return row // not in the learned language after all: nothing to show
      const read = readFix(fix.text)
      head = shown
      points = read.kind === 'fixed' ? read.notes : []
    }

    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="row" paddingLeft={2}>
          <Text dimColor>↳ </Text>
          <Box flexDirection="column" flexShrink={1}>
            <Text dimColor>{head}</Text>
            {points.map(point => (
              <Text dimColor italic>
                {point}
              </Text>
            ))}
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (settings.show === 'never' || e.props.isSummary || !(await isOn($))) return next(e)
    const chunks = split(e.props.text, pair, spoken)
    if (!chunks.some(c => c.isProse || c.isNative)) return next(e)
    drawn.set(e.requestId, chunks)
    if (hasTurn && !before.has(e.requestId) && !recent.has(e.requestId)) {
      recent.set(e.requestId, chunks)
      const text = e.props.text
      $.clock.after(0, () => void noteLatest($, e.requestId, text))
    }
    return drawReply($, e, { id: e.requestId, chunks, columns: e.viewport?.columns ?? 100, isFirstOfReply: Boolean(e.props.isFirstOfReply), settings, pair })
  })
}
