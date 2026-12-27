/** The health report: one page with everything the checks found, to keep or to send to someone. No code and no values from .env in it. */
import path from 'node:path'
import { launchCheck, launchHeadline } from './audit.js'
import { leftoverBlocks, leftovers } from './leftovers.js'
import { moneyReport } from './money.js'
import { readNote, type PageCheckNote } from './notes.js'
import { safetyCheck, SAFETY_LIMIT } from './safety.js'
import { settingLines, settingsReport } from './settings.js'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const PAGE_CHECKS: Record<keyof PageCheckNote, string> = { pages: 'Do all pages open?', forms: 'Do the forms cope?', phone: 'Does it fit a phone?', access: 'Can everyone use it?', whatif: 'What if the server fails?', speed: 'Why does it feel slow?', share: 'How does the shared link look?' }

export function healthReport(root: string, when = new Date()): string {
  const launch = launchCheck(root)
  const safety = safetyCheck(root)
  const settings = settingsReport(root)
  const money = moneyReport(root)
  const left = leftovers(root)
  const checks = readNote<PageCheckNote>(root, 'pagechecks') ?? {}
  const name = path.basename(root)
  const item = (level: string, title: string, lines: string[]) => `<li class="${level}"><b>${esc(title)}</b>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</li>`
  const places = (list: { file: string; line: number; note?: string }[]) => list.slice(0, 6).map((p) => `${p.file}, line ${p.line}${p.note ? ` (${p.note})` : ''}`).concat(list.length > 6 ? [`and ${list.length - 6} more`] : []).join('; ')
  const section = (title: string, sub: string, list: string[]) => `<section><h2>${esc(title)}</h2>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}${list.length ? `<ul>${list.join('')}</ul>` : '<p class="ok">Nothing found.</p>'}</section>`
  const inSafety = new Set(safety.items.map((i) => i.title))
  const ready = launch.filter((i) => !inSafety.has(i.title))
  const need = settings.settings.filter((s) => s.wrong || (s.state !== 'ok' && !s.optional))
  const run = (Object.keys(PAGE_CHECKS) as (keyof PageCheckNote)[]).filter((k) => checks[k])
  const not = (Object.keys(PAGE_CHECKS) as (keyof PageCheckNote)[]).filter((k) => !checks[k])
  const fixes = [...ready, ...safety.items, ...money.items].filter((i) => i.level === 'fix').length + need.length
  const date = when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Health report: ${esc(name)}</title>
<style>
:root { color-scheme: light dark; --bg: #fff; --text: #1f2328; --soft: #59636e; --line: #d0d7de; --fix: #cf222e; --look: #9a6700; --ok: #1a7f37 }
@media (prefers-color-scheme: dark) { :root { --bg: #0d1117; --text: #e6edf3; --soft: #9da7b3; --line: #30363d; --fix: #ff7b72; --look: #e3b341; --ok: #56d364 } }
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 720px; padding: 32px 20px; background: var(--bg); color: var(--text) }
h1 { font-size: 28px; line-height: 1.2; margin: 0 0 4px } h2 { font-size: 19px; margin: 32px 0 4px } .sub, .foot { color: var(--soft); margin: 0 0 8px }
.big { font-size: 20px; font-weight: 600; margin: 20px 0 } .big.fix { color: var(--fix) } .big.good, .ok { color: var(--ok) }
ul { list-style: none; padding: 0; margin: 8px 0 } li { border-left: 3px solid var(--line); padding: 2px 0 2px 12px; margin: 10px 0; overflow-wrap: anywhere } li p { margin: 2px 0; font-size: 15px } li p:last-child:not(:only-child) { color: var(--soft); font-size: 14px }
li.fix, li.bad { border-color: var(--fix) } li.look { border-color: var(--look) }
@media print { body { padding: 0 } li { break-inside: avoid } }
</style></head><body>
<h1>Health report: ${esc(name)}</h1><p class="sub">${esc(date)}, made by WhatsThis</p>
<p class="big ${fixes ? 'fix' : 'good'}">${fixes ? `${fixes} thing${fixes === 1 ? '' : 's'} to fix before other people use it` : 'Nothing that must be fixed first'}</p>
${section('Is it ready to launch?', launchHeadline(launch) + '.', ready.map((i) => item(i.level, i.title, [i.why, places(i.places)])))}
${section('Who can get in?', '', [...safety.items.map((i) => item(i.level, i.title, [i.why, places(i.places)])), ...safety.unseen.map((u) => item('look', 'Not checked', [u]))])}
${section('Settings', settings.settings.length ? `Your code reads ${settings.settings.length} setting${settings.settings.length === 1 ? '' : 's'}. This report never holds their values.` : 'Your code reads no settings.', need.map((s) => item('fix', s.name, settingLines(s))))}
${section('What could cost money?', money.services.length ? `Services that can send a bill: ${money.services.map((s) => s.name).join(', ')}.` : 'No paid services found.', money.items.map((i) => item(i.level, i.title, [i.why, places(i.places)])))}
${section('Left over', '', leftoverBlocks(left).map((b) => item('', b.title, b.lines.slice(0, 8).concat(b.lines.length > 8 ? [`and ${b.lines.length - 8} more`] : []))))}
${run.map((k) => section(PAGE_CHECKS[k], `Checked on ${checks[k]!.path}, ${new Date(checks[k]!.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.`, checks[k]!.findings.map((f) => item('look', f.what[0].toUpperCase() + f.what.slice(1), f.lines)))).join('\n')}
${not.length ? `<section><h2>Not checked yet</h2><p class="sub">Run these in your app, under the WhatsThis button: ${esc(not.map((k) => PAGE_CHECKS[k]).join(' '))}</p></section>` : ''}
<p class="foot">${esc(SAFETY_LIMIT)} It is a helper, not a guarantee.</p>
</body></html>
`
}
