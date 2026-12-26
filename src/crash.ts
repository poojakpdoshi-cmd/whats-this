/** Error explainer: what a crash or a console error means in plain words, and where in your code it starts. */
import ts from 'typescript'
import path from 'node:path'
import { openFile, sourceFiles, lineIn } from './project.js'
import { sliceCode, countTokens, wholeFiles } from './context.js'
import { redactSecrets } from './secrets.js'
import { safeProjectPath } from './trace.js'

export interface Frame { fn: string; file: string; line: number; column: number; /** The line is the one in your file, not in what the browser runs. */ exact?: boolean }
export interface CrashExplained { title: string; why: string; fix: string; file?: string; line?: number; code?: string; prompt: string; tokens: number; wholeTokens: number; files: string[] }

type Say = { title: string; why: string; fix: string; near?: string }
const v = (s: string | undefined) => (s ?? '').slice(0, 60)
const RULES: [RegExp, (m: RegExpExecArray) => Say][] = [
  [/Cannot read propert(?:y|ies) of (undefined|null)(?: \(reading '([^']+)'\))?/, (m) => ({ title: 'Your code used something that isn\'t there yet', why: `It asked for "${v(m[2]) || 'something'}" from a value that is empty (${m[1]}). Often the data has not arrived from the server yet, or a name is spelled differently somewhere.`, fix: 'Check that the value is there before using it, and show a loading or empty message until it is.', near: m[2] })],
  [/(?:undefined|null) is not an object \(evaluating '([^']+)'\)|can't access property "([^"]+)", (.+) is (?:undefined|null)/, (m) => ({ title: 'Your code used something that isn\'t there yet', why: `A value it needed is empty (${v(m[1] ?? `${m[3]}.${m[2]}`)}). Often the data has not arrived from the server yet.`, fix: 'Check that the value is there before using it.', near: m[2] ?? m[1]?.split('.').pop() })],
  [/([\w.$]+)\.(map|filter|forEach|reduce|find|some|every|slice|join|sort) is not a function/, (m) => ({ title: 'Your code expected a list, but got something else', why: `"${v(m[1])}" is not a list, so "${m[2]}" can't go through it. Often the server sent an error message or an object instead of a list.`, fix: 'Look at what the server really sends, and use an empty list when it is not a list.', near: m[2] })],
  [/([\w.$()]+) is not a function/, (m) => ({ title: 'Your code tried to run something that isn\'t a function', why: `"${v(m[1])}" is not something that can be run. It may be missing, renamed, or not passed to this part.`, fix: 'Check that the name is right and that it is passed in where this part is used.', near: m[1].split('.').pop() })],
  [/(?:Can't find variable: )?([\w$]+) is not defined|Can't find variable: ([\w$]+)/, (m) => ({ title: 'Your code uses a name that doesn\'t exist', why: `Nothing called "${v(m[1] ?? m[2])}" exists in this file. It was probably renamed, misspelled or never imported.`, fix: 'Import it, or use the right name.', near: m[1] ?? m[2] })],
  [/Too many re-renders|Maximum update depth exceeded/, () => ({ title: 'This part keeps redrawing itself forever', why: 'Each time it draws, it changes something that makes it draw again.', fix: 'Change that value only after a click, or inside a useEffect with the right list at the end. A common slip is onClick={save()} instead of onClick={save}.', near: 'set' })],
  [/Objects are not valid as a React child/, () => ({ title: 'Your page tried to show a whole object as text', why: 'The page can show words and numbers, but this value has several fields inside.', fix: 'Show one field of it, like user.name instead of user.' })],
  [/Each child in a list should have a unique "key"/, () => ({ title: 'A list on the page has no name tags', why: 'React wants a unique "key" on each item. Without it, items can mix up when the list changes. Nothing is broken right now.', fix: 'Give each item a key from its own id, like key={item.id}.', near: '.map' })],
  [/Encountered two children with the same key/, () => ({ title: 'Two items in a list have the same name tag', why: 'Items can show twice or go missing when the list changes.', fix: 'Use something unique for the key, like the item\'s id.', near: 'key' })],
  [/[Hh]ydration failed|did not match|hydrated but some attributes|server rendered (?:HTML|text) didn't match/, () => ({ title: 'The page your server made and the page in the browser differ', why: 'Something gives a different result each time, like the current time, a random number, or whether the browser is dark or light.', fix: 'Show that part only after the page has loaded, inside a useEffect.' })],
  [/Rendered (?:more|fewer) hooks|change in the order of Hooks|Invalid hook call|Hooks can only be called/, () => ({ title: 'A React hook is used in the wrong place', why: 'Things like useState must always run, in the same order. Here one is inside an if, after an early return, or outside a component.', fix: 'Move all the use... lines to the top of the component.', near: 'use' })],
  [/Element type is invalid/, () => ({ title: 'Your page tried to draw a part that doesn\'t exist', why: 'A component is imported with the wrong name, or its file doesn\'t export it.', fix: 'Check the import: with { } for a named export, without for a default one.' })],
  [/does not provide an export named '([^']+)'/, (m) => ({ title: 'A file is missing something your code asks for', why: `The file is there, but nothing in it is exported as "${v(m[1])}".`, fix: 'Export it from that file, or fix the name in the import.', near: m[1] })],
  [/Failed to resolve import "([^"]+)"|Can't resolve '([^']+)'|Cannot find module '([^']+)'/, (m) => { const n = m[1] ?? m[2] ?? m[3]; const pkg = !/^[.@~]?\//.test(n) && !n.startsWith('.'); return { title: pkg ? 'A package is missing' : 'A file your code asks for is missing', why: pkg ? `Your code uses "${v(n)}", but it isn't installed.` : `There is no file at "${v(n)}".`, fix: pkg ? 'If you know this package and want it, install it. Otherwise ask your AI to do without it.' : 'Fix the path, or ask your AI to make the missing file.', near: n } }],
  [/Unexpected token '?<|is not valid JSON|Unexpected end of JSON|JSON\.parse/, () => ({ title: 'The server sent a web page instead of data', why: 'Your code expected data, but got something it can\'t read. Usually the address is wrong, or the server had an error and sent its error page.', fix: 'Check the address, and check that the server said OK before reading the answer.', near: '.json' })],
  [/Failed to fetch|NetworkError when attempting|Load failed|ERR_CONNECTION/, () => ({ title: 'Your app couldn\'t reach a server', why: 'The server may be off, the address may be wrong, or that server does not allow calls from your page.', fix: 'Check that the server runs and the address is right, and show a friendly message when it fails.', near: 'fetch' })],
  [/Assignment to constant variable/, () => ({ title: 'Your code changes something that is locked', why: 'It was made with "const", which can\'t be given a new value.', fix: 'Use "let" for it, or make a new value instead.' })],
  [/(?:Cannot access '([^']+)' before initialization)/, (m) => ({ title: 'Your code uses something before it is made', why: `"${v(m[1])}" is used on a line above the one that makes it.`, fix: 'Move the line that makes it higher up.', near: m[1] })],
  [/(\S+) is not iterable/, (m) => ({ title: 'Your code expected a list, but got something else', why: `"${v(m[1])}" can't be gone through one by one.`, fix: 'Use an empty list when there is no data yet.', near: m[1] })],
  [/uncontrolled input to be controlled|controlled input to be uncontrolled/, () => ({ title: 'A box to type in starts out without a value', why: 'Its value begins as nothing and becomes text later, which confuses React. It is a warning, not a crash.', fix: 'Start its state with \'\' instead of leaving it empty.', near: 'useState' })],
  [/cannot (?:be a descendant of|contain a nested)|validateDOMNesting/, () => ({ title: 'Some parts are placed inside a part that can\'t hold them', why: 'For example a button inside a button, or a box inside a paragraph. Browsers move them around, so clicks and layout can go wrong.', fix: 'Take the inner part out, or change the outer one to a plain box.' })],
  [/Unexpected token|Unexpected end of|Expected .+ but found|Unterminated|Expression expected|Expected ['"`,;)}>]/i, () => ({ title: 'There is a typo in the code', why: 'A sign like a bracket, quote or comma is missing or extra, so nothing after it can be read.', fix: 'Look at that line and the one above it. If your AI just changed it, Undo takes it back.' })],
]

export function explainMessage(message: string): Say {
  for (const [re, say] of RULES) { const m = re.exec(message); if (m) return say(m) }
  return { title: 'Something in your app went wrong', why: `The message is: ${message.split('\n')[0].slice(0, 200)}`, fix: 'Copy the prompt below for your AI. It has the place and the lines around it.' }
}

/** The line in your file that most likely made the error. */
function locate(root: string, frames: Frame[], near?: string): { file: string; line: number } | null {
  const files = sourceFiles(root)
  for (const f of frames.slice(0, 20)) {
    const file = f.file && safeProjectPath(root, f.file) && files.includes(f.file) ? f.file : ''
    if (file && f.exact && f.line) return { file, line: f.line }
    const fn = f.fn.split('.').pop()!.replace(/^async /, '')
    if (!file && !/^[A-Za-z_$][\w$]{2,}$/.test(fn)) continue
    for (const rel of file ? [file] : files) {
      const info = openFile(root, rel)
      if (!info || (fn && !info.sf.text.includes(fn))) continue
      let hit = null as ts.Node | null
      const visit = (n: ts.Node) => {
        if (hit) return
        const name = ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) ? n.name?.getText(info.sf) : ts.isVariableDeclaration(n) && n.initializer && /=>|function/.test(n.initializer.getText(info.sf).slice(0, 400)) ? n.name.getText(info.sf) : undefined
        if (name && name === fn) { hit = n; return }
        ts.forEachChild(n, visit)
      }
      visit(info.sf)
      if (!hit) continue
      const start = lineIn(info, hit)
      const lines = hit.getText(info.sf).split('\n')
      // The first line only says what goes in. Prefer ".name" over the bare word further down.
      const look = (word: string) => { const k = lines.findIndex((l, n) => (n > 0 || lines.length === 1) && l.includes(word)); return k < 0 ? null : k }
      const i = near ? look('.' + near) ?? look('?.' + near) ?? look(near) ?? 0 : 0
      return { file: rel, line: start + Math.max(0, i) }
    }
  }
  return null
}

export function explainCrash(root: string, message: string, frames: Frame[]): CrashExplained {
  const say = explainMessage(message)
  const at = locate(root, frames, say.near)
  let code = ''
  if (at) {
    const src = openFile(root, at.file)!.sf.text.split('\n')
    code = redactSecrets(src.slice(Math.max(0, at.line - 3), at.line + 2).map((l, i) => { const n = Math.max(0, at.line - 3) + i + 1; return `${n === at.line ? '>' : ' '} ${String(n).padStart(3)} ${l}` }).join('\n')).code
  }
  const files = at ? [at.file] : []
  const slice = at ? sliceCode(root, { file: at.file, line: at.line, handlers: [{ event: '', steps: [{ kind: 'run', depth: 0, text: '', file: at.file, line: at.line }] }], files }, 5000) : { code: '', files: [] }
  const prompt = [
    `My app has an error: ${redactSecrets(message.slice(0, 500)).code}`,
    at ? `It starts in ${at.file}, line ${at.line}.` : 'I don\'t know which file it starts in.',
    `In plain words: ${say.title}. ${say.why}`,
    slice.code ? ['The code around it:', '```tsx', slice.code, '```'].join('\n') : '',
    'Find the real cause and fix it with the smallest change. Do not hide the error. Then tell me in simple words what was wrong and how to check it.',
  ].filter(Boolean).join('\n\n')
  return { title: say.title, why: say.why, fix: say.fix, ...(at ? { ...at, code } : {}), prompt, tokens: countTokens(prompt), wholeTokens: countTokens(wholeFiles(root, [...new Set([...files, ...slice.files])])), files: [...new Set([...files, ...slice.files])] }
}

/** "/home/me/app/src/App.tsx" or "./app/page.tsx" -> "src/App.tsx" */
export function projectFile(root: string, raw: string): string {
  let f = raw.replace(/^file:\/\/(?=\/)/, '').replace(/^(webpack-internal|webpack|file|turbopack):\/{2,3}/, '').replace(/^(\([\w-]+\)|_N_E|\[project\])\//, '').replace(/^\.\//, '').split('?')[0]
  try { f = decodeURIComponent(f) } catch { /* keep it */ }
  const abs = path.resolve(root)
  const slash = (s: string) => s.split(path.sep).join('/')
  if (f.startsWith('/@fs/')) f = f.slice(4)
  if (slash(f).startsWith(slash(abs) + '/')) return slash(f).slice(slash(abs).length + 1)
  return f.replace(/^\//, '')
}
