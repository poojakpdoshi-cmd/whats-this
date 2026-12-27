/** "What should I do next?": runs the checks that read your code, adds what the last checks in the browser found, and picks the three that matter most. */
import fs from 'node:fs'
import path from 'node:path'
import { launchCheck, launchPrompt, type LaunchItem } from './audit.js'
import { hiddenLine, readHidden } from './hidden.js'
import { moneyReport } from './money.js'
import { readNote, saveNote, type CheckNote, type PageCheckNote } from './notes.js'
import { sourceFiles } from './project.js'
import { safetyCheck } from './safety.js'
import { settingLines, settingsReport } from './settings.js'

export interface Todo extends LaunchItem { score: number; /** What to paste into your AI. Not there when only you can do it. */ prompt?: string }
export interface TodoReport { top: Todo[]; rest: Todo[]; /** Gone since you last looked. */ fixed: string[]; /** How many were fixed since the first look. */ total: number; /** Checks in the browser that were never run, or not since your last edit. */ notLooked: string[] }

const ASK: Record<keyof PageCheckNote, string> = { pages: 'Do all pages open?', forms: 'Do the forms cope?', whatif: 'What if the server fails?', phone: 'Does it fit a phone?', access: 'Can everyone use it?', speed: 'Why does it feel slow?', share: 'How does the shared link look?' }
/** Worst first: people can get hurt, then people get stuck, then it looks unfinished. */
const FIRST: [RegExp, number][] = [
  [/^Anyone (can|may)|database command|payment service|test mode/, 60], [/key or password|secret setting|secrets file|password is checked|Private data/, 50], [/stopped working/, 45], [/package is used but/, 40],
  [/repeats all day|every time the page is redrawn|without end|AI bill/, 35], [/only works on your computer|pause for testing/, 30], [/opens a page that/, 25], [/settings?/i, 20], [/look like it worked/, 20], [/Nobody is told|error screen|whole page/, 15], [/button does nothing/, 12], [/link goes nowhere|Filler text/, 10],
]
const base = { fix: 100, look: 40, tidy: 0 }
const scoreOf = (i: LaunchItem) => base[i.level] + (FIRST.find(([re]) => re.test(i.title))?.[1] ?? 0) + Math.min(5, i.places.length)

interface Last { open: Record<string, number>; total: number }

/** look: compare with last time, and remember this time. */
export function whatNext(root: string, look = true): TodoReport {
  const items = new Map<string, Todo>()
  const add = (i: LaunchItem, prompt: string | undefined = launchPrompt(i)) => { if (!items.has(i.title)) items.set(i.title, { ...i, score: scoreOf(i), ...(prompt ? { prompt } : {}) }) }
  for (const i of [...launchCheck(root), ...safetyCheck(root).items, ...moneyReport(root).items]) add(i)

  const settings = settingsReport(root)
  const broken = settings.settings.filter((s) => s.wrong)
  if (broken.length) add({ level: 'fix', title: broken.length === 1 ? 'A setting can\'t work the way it is written' : 'Settings can\'t work the way they are written', why: broken[0].wrong!, places: broken.map((s) => ({ ...s.places[0], note: s.name })) })
  // Without any .env file this is someone else's computer, or the settings live somewhere else.
  const empty = settings.hasFiles ? settings.settings.filter((s) => !s.wrong && s.state !== 'ok' && !s.optional) : []
  if (empty.length) add({ level: 'fix', title: empty.length === 1 ? 'A setting has no value yet' : 'Settings have no value yet', why: `Only you can fill ${empty.length === 1 ? 'it' : 'them'} in, in your .env file. ${empty.slice(0, 3).map((s) => `${s.name}: ${settingLines(s).find((l) => l.startsWith('Where to find it'))?.slice(18) ?? 'your code needs it.'}`).join(' ')}`, places: empty.map((s) => ({ ...s.places[0], note: s.name })) }, '')

  // What the checks in the browser found, as long as your code is still the same.
  const edited = Math.max(0, ...sourceFiles(root).map((f) => { try { return fs.statSync(path.join(root, f)).mtimeMs } catch { return 0 } }))
  const fresh = (at: string) => Date.parse(at) >= edited
  const placeOf = (loc?: string) => { const m = /^(.*):(\d+):\d+$/.exec(loc ?? ''); return m ? [{ file: m[1], line: Number(m[2]), loc }] : [] }
  const broke = readNote<CheckNote>(root, 'check')
  if (broke && fresh(broke.at)) for (const f of broke.findings.filter((x) => x.level === 'broke').slice(0, 3)) add({ level: 'fix', title: `The last edit broke something: ${f.what} stopped working`, why: f.lines.join(' '), places: placeOf(f.loc) })
  const checks = readNote<PageCheckNote>(root, 'pagechecks') ?? {}
  const notLooked: string[] = []
  for (const [kind, name] of Object.entries(ASK) as [keyof PageCheckNote, string][]) {
    const c = checks[kind]
    if (!c || !fresh(c.at)) { notLooked.push(name); continue }
    for (const f of c.findings.slice(0, 5)) add({ level: f.level === 'bad' && /^(pages|forms|whatif)$/.test(kind) ? 'fix' : 'look', title: f.what[0].toUpperCase() + f.what.slice(1), why: `${name} ${f.lines.join(' ')}`, places: placeOf(f.loc) })
  }

  const all = [...items.values()].sort((a, b) => b.score - a.score || (a.title < b.title ? -1 : 1))
  // Per title and file, so a moved or rewritten line isn't called fixed.
  const open: Record<string, number> = {}
  for (const i of all) for (const p of i.places.length ? i.places : [{ file: '' }]) { const k = `${i.title}|${p.file}`; open[k] = (open[k] ?? 0) + 1 }
  const last = readNote<Last>(root, 'todo')
  const gone = Object.entries(last?.open ?? {}).filter(([k, n]) => (open[k] ?? 0) < n).map(([k]) => k.split('|'))
    // Hidden is not fixed.
    .filter(([title, file]) => !Object.values(readHidden(root)).some((h) => h.startsWith(`${title} (${file},`)))
  const fixed = gone.map(([title, file]) => (file ? `${title} (${file})` : title))
  const total = (last?.total ?? 0) + fixed.length
  if (look) try { saveNote<Last>(root, 'todo', { open, total }) } catch { /* read-only folder */ }
  return { top: all.slice(0, 3), rest: all.slice(3), fixed, total, notLooked }
}

export function todoHeadline(r: TodoReport): string {
  const n = r.top.length + r.rest.length
  if (!n) return 'Nothing to do that WhatsThis can see'
  return n === 1 ? 'One thing to do next' : r.top[0].level === 'tidy' ? 'Only small things are left' : `Do ${n > 3 ? 'these three' : n === 2 ? 'these two' : 'these three'} next`
}
export const todoLine = (r: TodoReport) => [r.fixed.length ? `Fixed since last time: ${r.fixed.slice(0, 4).join('; ')}${r.fixed.length > 4 ? ` and ${r.fixed.length - 4} more` : ''}.` : '', r.rest.length ? `After these, ${r.rest.length} more.` : ''].filter(Boolean).join(' ')

/** One message for all of them, one step at a time. */
export function todoPrompt(list: Todo[]): string {
  const mine = list.filter((t) => t.prompt)
  return [`Please fix ${mine.length === 1 ? 'this' : `these ${mine.length} things`} in my app, one at a time, in this order. After each one, stop, tell me in simple words what you changed and how I can see that it works, and wait until I say "next".`,
    ...mine.map((t, i) => `${i + 1}. ${t.title}. ${t.why}\n${t.places.slice(0, 8).map((p) => `   - ${p.file} line ${p.line}${p.note ? ` ("${p.note}")` : ''}`).join('\n')}`.trimEnd()),
    'Make the smallest change each time and keep everything else working. If something needs a decision from me, ask first.'].join('\n\n')
}

export function todoText(root: string, r: TodoReport): string {
  const one = (t: Todo, i: number) => ['', `${i + 1}. ${t.title}`, `   ${t.why}`, ...t.places.slice(0, 3).map((p) => `   - ${p.file}, line ${p.line}${p.note ? ` ("${p.note}")` : ''}`), ...(t.places.length > 3 ? [`   - and ${t.places.length - 3} more`] : [])]
  return [todoHeadline(r) + '.', ...r.top.flatMap(one), '', ...[todoLine(r), r.top.some((t) => t.prompt) ? 'A message for your AI: npx whats-this next --prompt' : '', r.notLooked.length ? `Not looked at since your last edit, because it needs your running app: ${r.notLooked.slice(0, 3).join(' ')}` : '', hiddenLine(root)].filter(Boolean)].join('\n')
}
