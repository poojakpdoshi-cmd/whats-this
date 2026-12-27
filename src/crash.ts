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

/** Messages from the terminal and from hosts like Vercel. Looked at first: they often hold words of the ones above. */
const TERMINAL: [RegExp, (m: RegExpExecArray) => Say][] = [
  [/EADDRINUSE[\s\S]*?:(\d{2,5})|Port (\d{2,5}) is (?:already )?in use/, (m) => ({ title: 'Your app is running already', why: `Something on your computer uses number ${m[1] ?? m[2]} (a "port") already. Most often it is your own app in another terminal window.`, fix: 'Close the other terminal window, or stop it there with Ctrl + C. Then start again.' })],
  [/ERESOLVE|unable to resolve dependency tree|conflicting peer dependency/i, () => ({ title: 'Two packages don\'t fit together', why: 'One package wants an older or newer version of another one than you have. Nothing in your own code is wrong.', fix: 'Ask your AI for versions that fit together. "npm install --legacy-peer-deps" skips the check, but the packages may still not work together.' })],
  [/Missing script:? "?([\w:-]+)|Unknown command: "?([\w:-]+)/i, (m) => ({ title: 'npm doesn\'t know that command', why: `There is no "${v(m[1] ?? m[2])}" in the "scripts" list of your package.json. Maybe you are in the wrong folder.`, fix: 'Go to the main folder of your project, the one with package.json in it, and try again.' })],
  [/ENOENT[\s\S]*package\.json/, () => ({ title: 'You are in the wrong folder', why: 'npm looks for package.json and it isn\'t here.', fix: 'Go to the main folder of your project first, with "cd" and its name.' })],
  [/(?:sh: \d*:? ?|command not found: ?|bash: )?["']?([\w-]+)["']?:? (?:command )?(?:not found|is not recognized as an internal)/i, (m) => ({ title: `Your computer doesn't know "${v(m[1])}"`, why: 'The packages of this project may not be installed yet, or that program isn\'t on this computer.', fix: 'Run "npm install" in the main folder of your project, then try again.' })],
  [/EACCES|EPERM|permission denied/i, () => ({ title: 'Your computer said no', why: 'A file or folder is locked, open in another program, or belongs to someone else.', fix: 'Close your editor and other terminals, then try again. Don\'t use "sudo" with npm.' })],
  [/heap out of memory/i, () => ({ title: 'It ran out of memory', why: 'Building your app needed more memory than it was allowed. Very big files or pictures in the code can cause it.', fix: 'Try once more. If it stays, ask your AI which file is so big.' })],
  [/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|network timeout/, () => ({ title: 'No connection', why: 'Your computer or your host couldn\'t reach an address on the internet. The address may be misspelled, or the internet was gone for a moment.', fix: 'Try again. If it stays, check the address in the message.' })],
  [/ECONNREFUSED[^\n]*?(?::(\d+))?/, (m) => ({ title: 'Nobody answers at that address', why: `${m[1] ? `Port ${m[1]} is closed. ` : ''}The server or the database your app calls isn't running, or on your live app it still points at your own computer.`, fix: 'Start it, or put the right address in your settings.' })],
  [/row-level security policy(?: for table "([^"]+)")?/i, (m) => ({ title: 'Your database said no', why: `${m[1] ? `The table "${v(m[1])}"` : 'The table'} has a rule about who may add or change rows, and this person doesn't fit it. That is good for safety, but the rule for this case is missing.`, fix: 'Add a rule for the person the row belongs to. Don\'t switch the rules off.' })],
  [/relation "([^"]+)" does not exist|table [`'"]?([\w.]+)[`'"]? does(?: not|n't) exist|Could not find the table '([^']+)'/i, (m) => ({ title: 'A table is missing in your database', why: `Your code asks for "${v(m[1] ?? m[2] ?? m[3])}", and it isn't there. The file that makes it may not have run yet, or not on your live database.`, fix: 'Run your database changes ("migrations") there too.', near: m[1] ?? m[2] })],
  [/column "?([\w.]+)"? (?:of relation "?\w+"? )?does not exist|Could not find the '([^']+)' column/i, (m) => ({ title: 'A field is missing in your database', why: `Your code uses "${v(m[1] ?? m[2])}", but the table has no field with that name. The name differs, or a database change has not run yet.`, fix: 'Compare the name in the code with the one in the table.', near: (m[1] ?? m[2] ?? '').split('.').pop() })],
  [/Environment variable not found: (\w+)|(?:Missing|Invalid) (?:required )?environment variables?:?\s*(\w+)?/i, (m) => ({ title: 'A setting is missing', why: `${m[1] ?? m[2] ? `"${v(m[1] ?? m[2])}"` : 'Something your app needs'} has no value here. Your .env file stays on your computer, so your live app doesn't have it.`, fix: 'Type it in at your host, under "Environment variables", and put your app online again. On your computer, add it to .env.local and start again.', near: m[1] ?? m[2] })],
  [/supabaseUrl is required|supabaseKey is required|(?:Invalid|Incorrect|missing) (?:the )?API key|api[_ ]key client option must be set/i, () => ({ title: 'A key is missing or wrong', why: 'A service your app uses didn\'t get the right key. On a live app, that is nearly always a setting that was never typed in at the host.', fix: 'Check the setting in .env.local and at your host. Then start your app again, because it reads them only at the start.' })],
  [/blocked by CORS policy|No 'Access-Control-Allow-Origin'/i, () => ({ title: 'The other server doesn\'t let your page in', why: 'Browsers ask a server first if your address may call it, and it didn\'t say yes.', fix: 'If it is your own server, add the address of your app there. If it isn\'t, call it from your server instead of from the page.' })],
  [/JWT expired|token (?:has )?expired/i, () => ({ title: 'The sign-in ran out', why: 'People stay signed in for a limited time, and that time is over.', fix: 'Sign out and in again. If people see this often, ask your AI to renew the sign-in by itself.' })],
  [/\b429\b|Too Many Requests|rate limit|insufficient_quota|exceeded your current quota/i, () => ({ title: 'Too many calls, or the credit is used up', why: 'The service has a limit on how often you may call it or on what you have paid for.', fix: 'Wait a little, or look at your account there. Then check that your code doesn\'t call it over and over.' })],
  [/(use(?:State|Effect|Ref|Context|Router|Reducer|[A-Z]\w*))[^\n]{0,80}only works in (?:a )?Client Component|needs [`"']?(use\w+)[`"']?[^\n]*Client Component|createContext is not a function/, (m) => ({ title: 'A file must say that it runs in the browser', why: `It uses ${m[1] ?? m[2] ?? 'something'} that only works in the browser, but Next.js runs files on the server unless they say otherwise.`, fix: 'Put "use client" on the first line of that file.', near: m[1] ?? m[2] })],
  [/useSearchParams\(\) should be wrapped in a suspense boundary(?: at page "([^"]+)")?/i, (m) => ({ title: 'A page can\'t be made ahead of time', why: `${m[1] ? `The page ${v(m[1])}` : 'A page'} reads something from the address, which isn't known yet while your app is being built.`, fix: 'Put <Suspense> around the part that uses useSearchParams.', near: 'useSearchParams' })],
  [/\b(window|document|localStorage|sessionStorage|navigator) is not defined/, (m) => ({ title: 'Code for the browser ran on your server', why: `"${m[1]}" only exists in a browser. Your server gets the page ready first, and there it isn't.`, fix: `Use it inside a useEffect or after a click.`, near: m[1] })],
  [/Property '([^']+)' does not exist on type/, (m) => ({ title: 'A name doesn\'t fit', why: `Your code uses "${v(m[1])}", but the description of that data has no such field. It is misspelled, or the description is out of date. This stops your app from being built, even if it runs on your computer.`, fix: 'Use the right name, or add the field to the description.', near: m[1] })],
  [/Type '([^']+)' is not assignable to type '([^']+)'|Argument of type '([^']+)' is not assignable to parameter of type '([^']+)'/, (m) => ({ title: 'Two kinds of data don\'t fit', why: `Something is ${v(m[1] ?? m[3])}, but the code there wants ${v(m[2] ?? m[4])}. This stops your app from being built, even if it runs on your computer.`, fix: 'Ask your AI for a real fix. "any" or "@ts-ignore" only hides it.' })],
  [/'([^']+)' is (?:declared but|defined but|assigned a value but)[^\n]*never/, (m) => ({ title: 'Something is never used', why: `"${v(m[1])}" is made but nothing uses it. Some projects stop the build for that.`, fix: 'Take it out.', near: m[1] })],
  [/failed to push some refs|Updates were rejected/i, () => ({ title: 'GitHub has something you don\'t', why: 'Someone, or a tool like Lovable, changed the code on GitHub since you last got it.', fix: 'Get those changes first with "git pull", then push again. Don\'t use "--force": that throws them away.' })],
]

export function explainMessage(message: string): Say {
  for (const [re, say] of [...TERMINAL, ...RULES]) { const m = re.exec(message); if (m) return say(m) }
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

/** The places a log names: "./app/page.tsx:12:5", "src/x.tsx(12,5): error", "at pay (/home/me/app/src/x.tsx:12:5)". */
function framesIn(root: string, log: string): Frame[] {
  const out: Frame[] = []
  for (const m of log.matchAll(/(?:at (?:async )?([\w.$<>]+) \()?((?:file:\/\/)?[\w@./\\:~\[\]()-]*?[\w\])-]+\.[cm]?[jt]sx?)[:(](\d+)[:,](\d+)/g)) {
    // On another computer the folders in front differ: try the end of the path.
    const parts = m[2].replace(/\\/g, '/').split('/')
    const file = parts.map((_, i) => parts.slice(i).join('/')).map((f) => projectFile(root, f)).find((f) => f && !f.includes('node_modules') && safeProjectPath(root, f) && openFile(root, f))
    if (file) out.push({ fn: m[1] ?? '', file, line: Number(m[3]), column: Number(m[4]), exact: true })
  }
  return out.slice(0, 20)
}

/** A whole log, pasted. The first line that means something is usually the cause, the rest follows from it. */
export function explainPasted(root: string, log: string): CrashExplained & { said: string } {
  const text = log.replace(/\u001b\[[\d;]*[A-Za-z]/g, '').replace(/\r/g, '').slice(0, 20_000)
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const known = (l: string) => [...TERMINAL, ...RULES].some(([re]) => re.test(l))
  // "Failed to compile" and exit codes only say that it failed.
  const empty = /^(npm (err!|error) (code|errno|path|a complete log)|failed to compile|error: command .* exited|command failed|at )/i
  const i = Math.max(0, [lines.findIndex((l) => !empty.test(l) && known(l)), lines.findIndex((l) => !empty.test(l) && /\b(error|failed|cannot|can't|unable|invalid|missing)\b/i.test(l))].find((x) => x >= 0) ?? 0)
  const whole = known(lines[i] ?? '') ? lines[i] : known(text) ? text : lines[i] ?? text
  const out = explainCrash(root, whole, framesIn(root, text))
  return { ...out, said: redactSecrets((lines[i] ?? '').slice(0, 200)).code }
}
export const pastedText = (c: CrashExplained & { said: string }) => [c.title + '.', `  ${c.why}`, `  What helps: ${c.fix}`, ...(c.file ? [`  Where: ${c.file}, line ${c.line}`, ...(c.code ? ['', c.code] : [])] : []), '', 'A message for your AI: add --prompt'].join('\n')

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
