// Checks on what Claude Code Desktop is given to draw. The app's page cannot be driven from here, so this
// plays its side: the engine the app ships is started as the app starts it (an SDK host over stream-json),
// with the plugin loaded and the stand-in for the model, and is asked what the app's page asks: to attach
// a desktop screen, to draw a component, to press a button, and what the composer reports as it is typed in.
// A page may attach as another app's screen (vscode, mobile) to check the same on it.
//
// What comes back is the tree the page would turn into HTML. A check reads its text, not a picture: how the
// app's page draws a tree is the app's, and has not been seen until the author looks at the app.

import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { startModel } from './model'
import type { Model, Script } from './model'

const ROOT = join(import.meta.dir, '..')
const KEY = 'sk-ant-api03-screen-checks-not-a-real-key-0000000000000000000000000000000000000000'
const CLIENT = 'desk'

/** The engine the desktop app ships, the newest one there; IMMERSE_DESKTOP_ENGINE names another. Undefined where the app is not installed. */
export function desktopEngine(): string | undefined {
  if (process.env.IMMERSE_DESKTOP_ENGINE) return process.env.IMMERSE_DESKTOP_ENGINE
  const base = join(homedir(), 'Library', 'Application Support', 'Claude', 'claude-code')
  if (!existsSync(base)) return undefined
  const byVersion = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true })
  for (const version of readdirSync(base).sort(byVersion)) {
    for (const build of readdirSync(join(base, version))) {
      const engine = join(base, version, build, 'claude.app', 'Contents', 'MacOS', 'claude')
      if (existsSync(engine)) return engine
    }
  }
  return undefined
}

/** A drawn element as the page receives it. */
export type Node = { type: string; props?: Record<string, unknown>; children?: (Node | string)[]; press?: { plugin: string; handle: number } }

/** Every line of text a tree shows: its texts, its buttons' labels, and the markdown the page draws itself. */
export function textsOf(tree: Node | string | undefined | null): string[] {
  if (tree === undefined || tree === null) return []
  if (typeof tree === 'string') return [tree]
  const own = (tree.type === 'Button' && typeof tree.props?.label === 'string' ? [tree.props.label] : []).concat(tree.type === 'Markdown' && typeof tree.props?.text === 'string' ? [tree.props.text] : [])
  if (tree.type === 'Text') return [(tree.children ?? []).map(c => (typeof c === 'string' ? c : textsOf(c).join(''))).join('')]
  return [...own, ...(tree.children ?? []).flatMap(c => textsOf(c))]
}

/** The buttons of a tree, in order. */
export function buttonsOf(tree: Node | string | undefined | null): Node[] {
  if (!tree || typeof tree === 'string') return []
  return [...(tree.type === 'Button' ? [tree] : []), ...(tree.children ?? []).flatMap(c => buttonsOf(c))]
}

export type Desktop = {
  model: Model
  /** What the engine asked of the page, by kind (`ui_prompt_fill`, …), in order. */
  asked: string[]
  /** Everything else the engine wrote to the app, in order: its messages, and what it says has changed. */
  stream: Record<string, any>[]
  /** The page's screen joins the session, as it does while the session is on screen; `client` names another page. */
  attach(client?: string): Promise<void>
  /** The page leaves, as it does when the session goes off screen. */
  detach(client?: string): Promise<void>
  /** A message typed in the app and sent; resolves once the turn has finished. */
  send(text: string): Promise<void>
  /**
   * A message sent, and the reply drawn as the page draws it while it is being written: asked for again with
   * the text so far as each piece arrives (the page's code asks for any text that is not empty). Resolves with
   * how many times it was asked for, once the turn has finished.
   */
  sendWatching(text: string, instance: string): Promise<number>
  /** The composer as the page reports it while the person types (a conversion once it is confirmed). */
  edit(text: string): Promise<void>
  /** What the composer holds, as the page reads it when asked: a conversion under way is in it, unreported. */
  fill(text: string): void
  /** The page stops answering a read of its composer, as one that goes off screen with a read still unanswered. */
  silent(is: boolean): void
  /** The tree drawn for a component, as the page asks for it. */
  render(component: string, instance: string, props: Record<string, unknown>): Promise<Node | null>
  /** The band above the prompt box. */
  band(): Promise<Node | null>
  /** The row of a message the person sent, asked for as the page asks: `text` is what the row holds. */
  sent(instance: string, text: string): Promise<Node | null>
  /** A block of a reply, asked for as the page asks. */
  reply(instance: string, text: string, isFirstOfReply?: boolean): Promise<Node | null>
  /**
   * A drawing as the page comes to show it: asked for once, and again only when the engine says that drawing
   * has changed (`ui_invalidate`), until `isThere` holds. A change the engine never tells the page of is one
   * the page never shows, so this fails where asking again and again would pass.
   */
  shown(what: Drawing, isThere: (tree: Node | null) => boolean, failing: string, ms?: number): Promise<Node | null>
  /** A button of a tree pressed, as a click on the page presses it. */
  press(button: Node): Promise<void>
  close(): Promise<void>
}

/**
 * What the page asks with. Read from the app's page code, and held to it by a check (`pageAsks` in page.ts):
 * after an app update that changes one, that check fails and these follow.
 */
export const ASKS = { bandRows: 12, sent: { origin: { kind: 'sdk' }, isExpanded: true }, reply: ['text', 'isFirstOfReply'] }

/** A drawing the page keeps on screen: the band, a sent message's row, or a block of a reply. */
export type Drawing = 'band' | { sent: string; text: string } | { reply: string; text: string; isFirstOfReply?: boolean }

/** The app screens a page attaches as. The desktop app's was measured; the others are drawn from the same API. */
export type AppSurface = 'desktop' | 'vscode' | 'mobile'

type Options = { script: Script; options?: Record<string, unknown>; surface?: AppSurface; /** The columns the page reports: its width over a cell's (page.ts measures them). */ columns?: number }

export async function openDesktop(opts: Options): Promise<Desktop> {
  const engine = desktopEngine()
  const surface = opts.surface ?? 'desktop'
  if (!engine) throw new Error('Claude Code Desktop is not installed here: no engine to check against (IMMERSE_DESKTOP_ENGINE names one).')
  const model = startModel(opts.script)
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'immerse-desktop-')))
  const config = join(base, 'config')
  const work = join(base, 'work')
  mkdirSync(config)
  mkdirSync(work)
  writeFileSync(join(config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, customApiKeyResponses: { approved: [KEY.slice(-20)], rejected: [] }, projects: { [work]: { hasTrustDialogAccepted: true } } }))
  writeFileSync(join(config, 'settings.json'), JSON.stringify({ pluginConfigs: { 'cc-immerse@inline': { options: opts.options ?? {} } } }))

  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(process.env)) if (!/^(CLAUDE|ANTHROPIC)/.test(name) && value !== undefined) env[name] = value
  Object.assign(env, { CLAUDE_CONFIG_DIR: config, ANTHROPIC_API_KEY: KEY, ANTHROPIC_BASE_URL: model.url, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' })
  const plugin = process.env.IMMERSE_PLUGIN ?? join(ROOT, 'plugin')
  // The flags the app starts its engine with that change what the page is told (read from a running one,
  // 2026-12-08): partial messages, and each message of the person's written back as the engine took it.
  const child = Bun.spawn([engine, '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--include-partial-messages', '--replay-user-messages', '--plugin-dir', plugin], { cwd: work, env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' })

  const answers = new Map<string, (response: Record<string, unknown>) => void>()
  const asked: string[] = []
  const stream: Record<string, any>[] = []
  const changed = new Map<string, number>()
  let changedAll = 0
  let composer = ''
  let isSilent = false
  let turnsDone = 0
  const write = (message: unknown) => {
    child.stdin.write(JSON.stringify(message) + '\n')
    child.stdin.flush()
  }
  void (async () => {
    let rest = ''
    // One decoder for the stream: a character split across two chunks is kept whole.
    const decoder = new TextDecoder()
    for await (const chunk of child.stdout as unknown as AsyncIterable<Uint8Array>) {
      rest += decoder.decode(chunk, { stream: true })
      let at: number
      while ((at = rest.indexOf('\n')) >= 0) {
        const line = rest.slice(0, at)
        rest = rest.slice(at + 1)
        let m: Record<string, any>
        try {
          m = JSON.parse(line)
        } catch {
          continue
        }
        if (m.type === 'control_response') answers.get(m.response?.request_id)?.(m.response)
        // The engine asks the page (to read or fill the composer, to copy, …): noted. A read is answered with
        // what the composer holds; anything else as a page that does none.
        if (m.type === 'control_request') {
          asked.push(String(m.request?.subtype))
          if (m.request?.subtype === 'ui_prompt_read' && isSilent) continue
          if (m.request?.subtype === 'ui_prompt_read') write({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { text: composer, cursor: composer.length } } })
          else write({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'not answered' } })
        }
        if (m.type !== 'control_response' && m.type !== 'control_request') stream.push(m)
        // The engine says which drawings have changed; the page asks for those again, and for no other.
        if (m.type === 'system' && m.subtype === 'ui_invalidate') {
          const named: { component: string; instance_id: string }[] | undefined = m.instances
          if (named === undefined) changedAll++
          else for (const i of named) changed.set(`${i.component} ${i.instance_id}`, (changed.get(`${i.component} ${i.instance_id}`) ?? 0) + 1)
        }
        if (m.type === 'result') turnsDone++
      }
    }
  })()

  let n = 0
  const request = (body: Record<string, unknown>, ms = 20000): Promise<Record<string, any>> => {
    const id = `q${++n}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no answer to ${String(body.subtype)} in ${ms} ms`)), ms)
      answers.set(id, response => {
        clearTimeout(timer)
        answers.delete(id)
        if (response.subtype === 'error') reject(new Error(`${String(body.subtype)}: ${String(response.error)}`))
        else resolve((response.response ?? {}) as Record<string, any>)
      })
      write({ type: 'control_request', request_id: id, request: body })
    })
  }
  const viewport = { columns: opts.columns ?? 120, rows: 40 }
  const render = async (component: string, instance: string, props: Record<string, unknown>) =>
    ((await request({ subtype: 'ui_render', surface, client_id: CLIENT, component, instance_id: instance, props, viewport })).tree ?? null) as Node | null

  // What the page sends for each drawing (`ASKS`): a sent message's row says origin `sdk` and expanded,
  // whoever typed it; a block of a reply says its text and whether it opens the reply; the band is twelve
  // rows, whatever the window's height.
  const asking = (what: Drawing): [string, string, Record<string, unknown>] =>
    what === 'band'
      ? ['AbovePrompt', 'above-prompt', { hasSurvey: false, isWorking: false, maxRows: ASKS.bandRows, bodyColumns: viewport.columns, scroll: { offset: 0, bodyRows: 1 }, view: {} }]
      : 'sent' in what
        ? ['UserMessage', what.sent, { text: what.text, ...ASKS.sent }]
        : ['AssistantMessage', what.reply, { text: what.text, isFirstOfReply: what.isFirstOfReply ?? true }]

  const desktop: Desktop = {
    model,
    asked,
    stream,
    async attach(client = CLIENT) {
      // What the app's page says it answers, as its code names them: the engine asks it only for these.
      await request({ subtype: 'ui_attach', surface, client_id: client, viewport: { ...viewport, isFullscreen: true }, answers: ['ui_copy', 'ui_prompt_read', 'ui_prompt_fill', 'ui_prompt_suggest'] }, 60000)
    },
    async detach(client = CLIENT) {
      await request({ subtype: 'ui_detach', client_id: client })
    },
    async send(text) {
      const before = turnsDone
      // How the app sends what was typed in its composer: the engine takes it for the person's (`composer`).
      write({ type: 'user', client_platform: 'desktop_app', message: { role: 'user', content: text } })
      const end = Date.now() + 60000
      while (turnsDone === before) {
        if (Date.now() > end) throw new Error(`the turn for "${text}" never finished`)
        await Bun.sleep(100)
      }
    },
    async sendWatching(text, instance) {
      let at = stream.length
      let soFar = ''
      let draws = 0
      const drawPieces = async () => {
        for (; at < stream.length; at++) {
          const m = stream[at]
          if (m?.type !== 'stream_event' || m.event?.type !== 'content_block_delta' || m.event.delta?.type !== 'text_delta') continue
          soFar += String(m.event.delta.text)
          await desktop.reply(instance, soFar)
          draws++
        }
      }
      let isDone = false
      const turn = desktop.send(text).then(() => (isDone = true))
      while (!isDone) {
        await drawPieces()
        await Bun.sleep(20)
      }
      await turn
      await drawPieces()
      return draws
    },
    fill(text) {
      composer = text
    },
    silent(is) {
      isSilent = is
    },
    async edit(text) {
      composer = text
      await request({ subtype: 'ui_prompt_edit', text, cursor: text.length, surface, client_id: CLIENT })
    },
    render,
    band: () => render(...asking('band')),
    sent: (instance, text) => render(...asking({ sent: instance, text })),
    reply: (instance, text, isFirstOfReply = true) => render(...asking({ reply: instance, text, isFirstOfReply })),
    async shown(what, isThere, failing, ms = 15000) {
      const [component, instance, props] = asking(what)
      const told = () => (changed.get(`${component} ${instance}`) ?? 0) + changedAll
      const end = Date.now() + ms
      for (;;) {
        const before = told()
        const tree = await render(component, instance, props)
        if (isThere(tree)) return tree
        while (told() === before) {
          if (Date.now() > end) throw new Error(`${failing} after ${ms} ms: the engine has not said the ${component} changed since it drew\n${JSON.stringify(tree, null, 1).slice(0, 3000)}`)
          await Bun.sleep(50)
        }
      }
    },
    async press(button) {
      if (!button.press) throw new Error(`not a button the page can press: ${JSON.stringify(button.props)}`)
      await request({ subtype: 'ui_press', plugin: button.press.plugin, handle: button.press.handle, key: button.props?.key, surface, client_id: CLIENT })
    },
    async close() {
      child.stdin.end()
      child.kill()
      model.stop()
      rmSync(base, { recursive: true, force: true })
    },
  }
  // The session has started once the engine answers; the plugin loads with it.
  await request({ subtype: 'initialize' }, 60000).catch(() => undefined)
  return desktop
}
