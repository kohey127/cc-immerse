// The desktop app's own drawing of a plugin's tree, as a picture. The app ships its whole page in
// `ion-dist.asar`; one module of it turns a tree into HTML (a shadow root with its own styles). That module is
// loaded here in a headless Chrome, from a server on this machine that answers nothing else, and is handed the
// trees `desktop.ts` gets from the engine. So what is seen is the app's drawing code, not a copy of it.
//
// A `Markdown` or `Code` element is drawn by the page's own markdown renderer, a module of its own that the
// page mounts with React; it is mounted here the same way, with a feature-flag context that answers none.
//
// What it is not: the live page. The signed-in app loads its page from Anthropic's servers, and the bundle's
// snapshot may be a revision behind. The composer, the transcript around a reply and the focus ring are the
// page's own and are not drawn here. The module's names are minified, so they are found by what their bodies
// say; an app update that moves them fails a check with "the app's drawing code moved" until this file follows.

import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Node } from './desktop'

const APP = process.env.IMMERSE_DESKTOP_APP ?? '/Applications/Claude.app'

/** The app's page bundle; undefined where the app is not installed. */
export function appBundle(): string | undefined {
  const asar = join(APP, 'Contents', 'Resources', 'ion-dist.asar')
  return existsSync(asar) ? asar : undefined
}

/** A Chrome to draw in: IMMERSE_CHROME, else the newest headless shell Puppeteer keeps, else Google Chrome. */
export function chromeFor(): string | undefined {
  if (process.env.IMMERSE_CHROME) return process.env.IMMERSE_CHROME
  const shells = join(homedir(), '.cache', 'puppeteer', 'chrome-headless-shell')
  if (existsSync(shells)) {
    for (const build of readdirSync(shells).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
      for (const name of readdirSync(join(shells, build))) {
        const shell = join(shells, build, name, 'chrome-headless-shell')
        if (existsSync(shell)) return shell
      }
    }
  }
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return existsSync(chrome) ? chrome : undefined
}

function appVersion(): string {
  const plist = readFileSync(join(APP, 'Contents', 'Info.plist'), 'utf8')
  return /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)</.exec(plist)?.[1] ?? 'unknown'
}

/** The bundle unpacked once per app version. */
async function unpacked(): Promise<string> {
  const asar = appBundle()
  if (!asar) throw new Error('Claude Desktop is not installed here (IMMERSE_DESKTOP_APP names another app).')
  const dir = join(tmpdir(), 'cc-immerse-app', appVersion())
  if (!existsSync(join(dir, 'index.html'))) {
    mkdirSync(dir, { recursive: true })
    const { extractAll } = await import('@electron/asar')
    extractAll(asar, dir)
  }
  return dir
}

type Module = { chunk: string; source: string; exports: string; css: string[]; leaves: { leaves: string; vendor: string; root: string; flags: string; flagsName: string } }

/** The module that draws a tree, and the names the page calls it by. */
function drawingModule(dir: string): Module {
  const moved = (what: string) => new Error(`the app's drawing code moved (${what} not found): screen/page.ts needs to follow it`)
  const assets = join(dir, 'assets', 'v1')
  let chunk: string | undefined
  let source = ''
  for (const name of readdirSync(assets)) {
    if (!name.endsWith('.js')) continue
    const text = readFileSync(join(assets, name), 'utf8')
    if (text.includes('component:"AbovePrompt",instanceId:"above-prompt"') && text.includes(':host{--engine-band-line:')) {
      chunk = name
      source = text
      break
    }
  }
  if (!chunk) throw moved('the module that draws the band')
  // The minifier writes the function as `function X(e,t,n){` or `X=function(e,t,n){` from one build to the next.
  const drawing = /(?:function (\w+)|(\w+)=function)\(e,t,n\)\{let r=(\w+)\(e,""\),i=\w+\(\),a=n\.clients\?\.component/.exec(source)
  const draw = drawing?.[1] ?? drawing?.[2]
  // The drawing function's first act is to make the shadow root: that call names the function that does it.
  const site = drawing?.[3]
  const band = /component:"AbovePrompt",instanceId:"above-prompt",propsOf:\w+,onDrawnChange:\w+,onVerdictChange:\w+,className:(\w+),surfaceCss:(\w+)/.exec(source)
  // The band's own way of laying a tree out, which the page takes where a host gives it none.
  const shape = /=e\.shapeTree\?\?(\w+);return[^;]*component:"AbovePrompt"/.exec(source)?.[1]
  if (!draw) throw moved('what turns a tree into HTML')
  if (!site) throw moved('what makes a tree its shadow root')
  if (!band || !shape) throw moved('how the band is drawn')
  const deps = /m\.f=\[([^\]]*)\]/.exec(source)?.[1] ?? ''
  const css = deps.split(',').filter(Boolean).map(s => JSON.parse(s) as string).filter(s => s.endsWith('.css'))
  if (css.length === 0) throw moved('the stylesheets the module loads')
  // What draws a Markdown or Code element: the page's own renderer, in a module of its own, mounted with React.
  const leaves = /id:"engine_surface_leaves"[^}]*?import\("\.\/(c[\w-]+\.js)"\)/.exec(source)?.[1]
  const vendor = /from"\.\/(vendor-frame-[\w-]+\.js)"/.exec(source)?.[1]
  const vendorSource = vendor ? readFileSync(join(assets, vendor), 'utf8') : ''
  const createRoot = /(\w+)=\w+\.createRoot;/.exec(vendorSource)?.[1]
  const root = createRoot ? new RegExp(`[{,]${createRoot} as (\\w+)[,}]`).exec(vendorSource)?.[1] : undefined
  // The renderer reads feature flags from a context the app provides; here it is given one that answers none.
  const peek = /let n=\w+\((\w+)\);return n\?\.notePeek/
  const flags = [...source.matchAll(/from"\.\/(shared-[\w-]+\.js)"/g)].map(m => m[1]).find(f => peek.test(readFileSync(join(assets, f), 'utf8')))
  const flagsSource = flags ? readFileSync(join(assets, flags), 'utf8') : ''
  const context = peek.exec(flagsSource)?.[1]
  const flagsName = context ? new RegExp(`[{,]${context} as ([\\w$]+)[,}]`).exec(flagsSource)?.[1] : undefined
  if (!leaves || !vendor || !root || !flags || !flagsName) throw moved('the renderer of Markdown')
  return { chunk, source, css, leaves: { leaves, vendor, root, flags, flagsName }, exports: `;export{${draw} as __draw,${site} as __site,${band[1]} as __bandClass,${band[2]} as __bandCss,${shape} as __bandShape};` }
}

/** What the page sends when it asks the engine for a drawing, as its code writes it. */
export type Asks = {
  /** The band's `maxRows`, whatever the window's height. */
  bandRows: number
  /** The props of a sent message's row beside its text: where it says the message came from, and whether expanded. */
  sent: { origin: { kind: string }; isExpanded: boolean }
  /** The props of a block of a reply, by name. */
  reply: string[]
}

/**
 * What the app's page asks with, read from its code: the stand-in in desktop.ts is held to this, so that no
 * check asks with a value written by hand. Every fault found in the app so far was one: the band's rows, the
 * origin of a sent message's row.
 */
export async function pageAsks(): Promise<Asks> {
  const moved = (what: string) => new Error(`the app's page asks differently now (${what} not found): screen/page.ts and screen/desktop.ts need to follow it`)
  const dir = await unpacked()
  const assets = join(dir, 'assets', 'v1')
  const { chunk, source } = drawingModule(dir)
  const bandRows = /hasSurvey:!1,isWorking:\w+\.isWorking,maxRows:(\d+),bodyColumns:/.exec(source)?.[1]
  if (!bandRows) throw moved("the band's props")
  let sent: Asks['sent'] | undefined
  let reply: string[] | undefined
  for (const name of readdirSync(assets)) {
    if (!name.endsWith('.js')) continue
    const text = readFileSync(join(assets, name), 'utf8')
    // The row of the person's own message: its origin is a value the drawing module exports.
    const row = /component:"UserMessage",requestId:\w+\.id,props:\{text:[^,{}]+,origin:\w+\.pluginSender\?\{kind:"plugin",\.\.\.\w+\.pluginSender\}:\{\.\.\.(\w+)\},isExpanded:(!0|!1)\}/.exec(text)
    if (row) {
      const exported = new RegExp(`import\\{[^}]*?(?:^|[{,])(\\w+) as ${row[1]}[,}][^}]*\\}from"\\./${chunk.replace(/[.]/g, '\\.')}"`).exec(text)?.[1]
      const local = exported ? new RegExp(`[{,](\\w+) as ${exported}[,}]`).exec(source.slice(source.lastIndexOf('export{')))?.[1] : undefined
      const kind = local ? new RegExp(`[,; ]${local}=\\{kind:"(\\w+)"\\}`).exec(source)?.[1] : undefined
      if (!kind) throw moved("where a sent message's row says it came from")
      const found = { origin: { kind }, isExpanded: row[2] === '!0' }
      // Two places that ask differently would be two answers: neither is taken silently.
      if (sent && JSON.stringify(sent) !== JSON.stringify(found)) throw moved('one way of asking for a sent message (two were found)')
      sent = found
    }
    const block = /component:"AssistantMessage",requestId:\w+\.id,props:\{text:\w+\.text,\.\.\.\w+\}\}\}function \w+\(\w+\)\{return [^}]*\?\w+\(\w+\.item,\{(\w+):[^,}]+(?:,\.\.\.""|)\}\)/.exec(text)
    if (block) reply = ['text', block[1]]
  }
  if (!sent) throw moved("the row of a sent message")
  if (!reply) throw moved('the block of a reply')
  return { bandRows: Number(bandRows), sent, reply }
}

/** How a tree came out on the page. */
export type Drawn = {
  /** The picture, in screen/out/. */
  picture: string
  /** The text, a piece per text node as the tree holds it. */
  lines: string[]
  /** Text the plugin laid out as one row that the page broke into more: the plugin wraps prose itself, to the columns. */
  rewrapped: string[]
  /** The buttons' labels. */
  buttons: string[]
  /** Every button keeps its label on one line, as the app's page draws them: the sign this is the app's code. */
  isNowrap: boolean
  /** Part of the tree is out of sight: the band is taller than the page lets it be, or a line wider than the page. */
  isCut: boolean
  /** The `Markdown` and `Code` elements, drawn by the page's own markdown renderer. */
  leaves: number
}

export type Page = {
  /** The columns the page would report for its width: what a tree is asked for with. */
  columns: number
  /** Draws a tree as the page draws that component, and takes its picture as `name`. */
  draw(name: string, component: 'AbovePrompt' | 'AssistantMessage' | 'UserMessage', tree: Node | null): Promise<Drawn>
  close(): Promise<void>
}

type Opened = { width?: number; mode?: 'light' | 'dark' }

/** The app's page in a headless Chrome, `width` pixels wide (the conversation's column), light or dark. */
export async function openPage(opts: Opened = {}): Promise<Page> {
  const width = opts.width ?? 760
  const mode = opts.mode ?? 'dark'
  const executablePath = chromeFor()
  if (!executablePath) throw new Error('No Chrome to draw in (IMMERSE_CHROME names one).')
  const dir = await unpacked()
  const module = drawingModule(dir)
  const html = readFileSync(join(dir, 'index.html'), 'utf8')
  const tag = (/<html[^>]*>/.exec(html)?.[0] ?? '<html>').replace(/data-mode="[^"]*"/, `data-mode="${mode}"`)
  const links = [...html.matchAll(/<link rel="stylesheet"[^>]*>/g)].map(m => m[0])
  const page = `<!doctype html>${tag}<head><meta charset="utf-8">${links.join('')}${module.css.map(s => `<link rel="stylesheet" href="/${s}">`).join('')}</head><body class="bg-bg-100"><div id="root" style="box-sizing:content-box;width:${width}px;padding:16px"></div></body></html>`
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname)
      if (path === '/') return new Response(page, { headers: { 'content-type': 'text/html' } })
      if (path === `/assets/v1/${module.chunk}`) return new Response(module.source + module.exports, { headers: { 'content-type': 'text/javascript' } })
      const file = join(dir, path)
      return file.startsWith(dir) && existsSync(file) ? new Response(Bun.file(file)) : new Response('', { status: 404 })
    },
  })
  const origin = `http://127.0.0.1:${server.port}`
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ executablePath, headless: true }).catch(error => {
    server.stop(true)
    throw error
  })
  const close = async () => {
    await browser.close()
    server.stop(true)
  }
  try {
    return await ready()
  } catch (error) {
    await close()
    throw error
  }

  async function ready(): Promise<Page> {
    const context = await browser.newContext({ viewport: { width: width + 32, height: 900 }, deviceScaleFactor: 2, colorScheme: mode })
    const tab = await context.newPage()
    const errors: string[] = []
    // Nothing leaves this machine: the page's fonts and code are all in the bundle.
    await tab.route('**/*', route => (route.request().url().startsWith(origin) ? route.continue() : route.abort()))
    tab.on('pageerror', error => errors.push(String(error)))
    tab.on('console', m => void (m.type() === 'error' && errors.push(m.text())))
    await tab.goto(origin)
    await tab.evaluate(async chunk => {
      ;(window as any).__drawing = await import(`/assets/v1/${chunk}`)
    }, module.chunk)
    await tab.evaluate(async ({ leaves, vendor, root, flags, flagsName }) => {
      const w = window as any
      w.__leaves = (await import(`/assets/v1/${leaves}`)).EngineLeaves
      const v = await import(`/assets/v1/${vendor}`)
      w.__createRoot = v[root]
      w.__react = Object.values(v).find((x: any) => x && typeof x.createElement === 'function')
      w.__flags = (await import(`/assets/v1/${flags}`))[flagsName]
    }, module.leaves)
    // The page's columns: its width over one cell of the tree's font (`1ch`), as the page measures them.
    const cell = await tab.evaluate(() => {
      const m = (window as any).__drawing
      const host = document.createElement('div')
      document.getElementById('root')!.append(host)
      m.__site(host, '')
      m.__draw(host, { type: 'Text', children: ['0'.repeat(100)] }, { handlers: { press: () => Promise.resolve(true), input: () => {}, select: () => {} }, clients: { component: 'AssistantMessage', sessionId: 's' } })
      // As the page measures a cell: a span 64ch wide in the tree's own font.
      const tree = host.shadowRoot!.querySelector('[data-engine-tree]')!
      const span = document.createElement('span')
      span.style.cssText = 'position:absolute;visibility:hidden;width:64ch;height:1lh'
      tree.append(span)
      const w = span.getBoundingClientRect().width / 64
      host.remove()
      return w
    })
    const columns = Math.max(1, Math.floor(width / cell))
    const out = join(import.meta.dir, 'out')
    mkdirSync(out, { recursive: true })

    return {
      columns,
      async draw(name, component, tree) {
        errors.length = 0
        const shown = await tab.evaluate(
          async ({ component, tree }) => {
            const w = window as any
            const m = w.__drawing
            const root = document.getElementById('root')!
            root.replaceChildren()
            const host = document.createElement('div')
            host.id = 'drawn'
            host.setAttribute('data-plugin-drawn', '')
            const isBand = component === 'AbovePrompt'
            if (isBand) host.className = m.__bandClass
            root.append(host)
            m.__site(host, isBand ? [m.__bandCss].flat().join('') : '')
            const shaped = isBand ? (m.__bandShape(tree, undefined) ?? tree) : tree
            if (shaped) m.__draw(host, shaped, { handlers: { press: () => Promise.resolve(true), input: () => {}, select: () => {} }, clients: { component, sessionId: 's' }, liftsHoverCards: isBand })
            const shadow = host.shadowRoot!
            // A Markdown or Code element leaves a slot, in the order the tree holds them; the page's renderer
            // draws it into an element of the host's own, placed in that slot.
            const nodes: unknown[] = []
            const walk = (n: any) => {
              if (!n || typeof n === 'string') return
              if (n.type === 'Markdown' || n.type === 'Code') nodes.push(n)
              else for (const c of n.children ?? []) walk(c)
            }
            walk(shaped)
            const slots = [...shadow.querySelectorAll('[data-engine-leaf] > slot')].map(e => e.getAttribute('name') ?? '')
            const leaves = nodes.map((node, i) => {
              const holder = document.createElement('div')
              host.append(holder)
              return { node, holder, slot: slots[i] }
            })
            if (leaves.length > 0) {
              const at = document.createElement('div')
              root.append(at)
              const off = { notePeek: () => {}, growthbook: { evalFeature: () => ({ value: null, on: false, off: true, source: 'unknownFeature' }) } }
              const h = w.__react.createElement
              w.__createRoot(at).render(h(w.__flags.Provider ?? w.__flags, { value: off }, h(w.__leaves, { leaves, onPress: () => {} })))
              for (let i = 0; i < 20 && leaves.some(l => l.holder.childElementCount === 0); i++) await new Promise(r => setTimeout(r, 50))
              await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
            }
            const buttons = [...shadow.querySelectorAll('button')]
            // A row of text is a line box; text in a box clipped by the band's height is out of sight.
            const lines: string[] = []
            const rewrapped: string[] = []
            let isCut = false
            const bounds = host.getBoundingClientRect()
            const walker = document.createTreeWalker(shadow, NodeFilter.SHOW_TEXT)
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              if (!n.textContent?.trim() || n.parentElement?.closest('style')) continue
              const range = document.createRange()
              range.selectNodeContents(n)
              const tops = new Set<number>()
              for (const r of range.getClientRects()) {
                if (r.width === 0) continue
                tops.add(Math.round(r.top))
                if (r.bottom > bounds.bottom + 1 || r.right > bounds.right + 1) isCut = true
              }
              // A Markdown or Code element's stand-in wraps as the page's renderer would: not the plugin's rows.
              if (tops.size > 1 && !n.parentElement?.closest('[data-engine-leaf-fallback]')) rewrapped.push(n.textContent.trim())
              lines.push(n.textContent.trim())
            }
            for (const leaf of leaves) {
              const r = leaf.holder.getBoundingClientRect()
              if (r.bottom > bounds.bottom + 1 || r.right > bounds.right + 1) isCut = true
              if (leaf.holder.scrollWidth > leaf.holder.clientWidth + 1) isCut = true
              if (leaf.holder.childElementCount === 0) lines.push('(a Markdown element the page did not draw)')
            }
            for (const el of [host, ...shadow.querySelectorAll<HTMLElement>('*')]) if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible') isCut = true
            return { lines, rewrapped, buttons: buttons.map(b => b.textContent ?? ''), isNowrap: buttons.every(b => getComputedStyle(b).whiteSpace === 'nowrap'), isCut, leaves: leaves.length }
          },
          { component, tree },
        )
        if (errors.length > 0) throw new Error(`the page failed: ${errors.join('; ')}`)
        const picture = join(out, `page-${name}-${mode}.png`)
        await tab.locator('#drawn').screenshot({ path: picture })
        return { picture, ...shown }
      },
      close,
    }
  }
}
