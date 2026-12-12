// The correction instruction measured against the real small model: not a check, it costs real calls.
// `bun screen/fix-eval.ts [times a sentence]` asks `claude -p --model haiku` with the instruction from lang.ts
// and counts the answers of the kind each sentence should get. Run it before and after a change to `fixSystem`
// or `fixParts`, and write both counts where the change is recorded. From the author's report (2026-12-11):
// an English draft's `FIX ▸ …` went with nothing shown, because the model had answered SKIP to English.

import * as lang from '../plugin/hooks/lang'
const pair = lang.pairOf('', '')
// [text, expected kind]
const CASES: [string, 'ok' | 'fixed' | 'skip'][] = [
  ['Something went wrong while you were working. Please continue from where you left off.', 'ok'],
  ['Please tell me about your progress.', 'ok'],
  ['I want to testing the correction feature with this sentence', 'fixed'],
  ['I typed English at Level 4, but the dialog was disappear before show the result.', 'fixed'],
  ['Can you explain me why this test is fail?', 'fixed'],
  ['Push the changes and release it.', 'ok'],
  ['kyou no bangohan wa nani ga ii', 'skip'],
  ['Why the build is slow? I think it because of cache.', 'fixed'],
]
const N = Number(process.argv[2] ?? 4)
const system = lang.fixSystem(pair)
async function ask(t: string): Promise<string> {
  const p = Bun.spawn(['claude', '-p', '--model', 'haiku', '--system-prompt', system, lang.asText(t)], { cwd: '/private/tmp', stdout: 'pipe', stderr: 'ignore' })
  const out = await new Response(p.stdout).text()
  await p.exited
  return out.trim()
}
let good = 0, total = 0
for (const [t, want] of CASES) {
  const outs = await Promise.all(Array.from({ length: N }, () => ask(t)))
  const kinds = outs.map(o => (lang.isFixMalformed(o, t, pair) ? 'malformed' : lang.readFix(o).kind))
  const ok = kinds.filter(k => k === want).length
  good += ok; total += N
  console.log(`${ok}/${N} want=${want} got=${kinds.join(',')} :: ${t.slice(0, 50)}`)
  const bad = outs.find((o, i) => kinds[i] !== want)
  if (bad !== undefined) console.log('     e.g.', JSON.stringify(bad.slice(0, 200)))
}
console.log(`TOTAL ${good}/${total}`)
