/** "What is this file?": what it is for, who uses it, and whether you can delete it. For the names your AI keeps mentioning. */
import fs from 'node:fs'
import path from 'node:path'
import { appMap } from './map.js'
import { attrText, elementsIn, filesBehind, importsOf, isNext, openFile, pagesOf, sourceFiles, wordsIn } from './project.js'
import { fileSteps } from './trace.js'
import ts from 'typescript'

export interface AboutFile { file: string; title: string; lines: string[]; /** Can you delete it? */ remove: string }

const NO = 'No. Your app needs it.'
/** Files every project has, whoever wrote it. */
const KNOWN: [RegExp, string, string[], string][] = [
  [/^package\.json$/, 'The list of what your app is made of', ['It names the packages your app uses, and the commands like "npm run dev". Your AI changes it when it adds a package. After that, run "npm install".'], NO],
  [/^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/, 'The exact version of every package', ['Made by itself. It is long, and nobody reads it. Put it online with your code, so your app gets the same packages everywhere.'], 'Better not. It comes back after "npm install", but maybe with other versions.'],
  [/^node_modules\/?$/, 'The packages themselves', ['Code from other people, put here by "npm install". Never change anything in here, and never put it on GitHub.'], 'Yes. "npm install" brings it back. That helps when things act strange.'],
  [/^(dist|build|out|\.next|\.output)\/?$/, 'The finished app', ['Made from your code by "npm run build". Changes in here are lost at the next build.'], 'Yes. It is made again.'],
  [/^public\/?$/, 'Files that go online as they are', ['Pictures, icons and the like. A file "public/logo.png" is at the address /logo.png.'], 'No, but you can take out pictures that nothing uses.'],
  [/^\.env\.(example|sample|template)$/, 'The names of the settings your app needs', ['Names only, so others know what to fill in. No real keys in here: it goes online with your code.'], 'Yes, but it helps whoever sets your app up.'],
  [/^\.env/, 'Your secret settings', ['Keys and passwords your app needs. Never share it, never paste it into a chat, and never put it on GitHub. Your live app does not get this file: type the values in at your host.'], NO],
  [/^\.gitignore$/, 'What must not go online', ['Git leaves out every file named in here when you put your code on GitHub. Your .env files belong in it.'], 'No. Without it, your secrets could end up on GitHub.'],
  [/^\.git\/?$/, 'The history of your code', ['Git keeps every saved version in here. Never change it by hand.'], 'No. You would lose every earlier version.'],
  [/^tsconfig.*\.json$|^jsconfig\.json$/, 'Rules for TypeScript', ['How strictly your code is checked, and what "@/" stands for. You rarely touch it.'], NO],
  [/^vite\.config\./, 'How your app is started and built', ['Settings for Vite, the tool behind "npm run dev". WhatsThis is switched on in here.'], NO],
  [/^next\.config\./, 'How your app is started and built', ['Settings for Next.js. WhatsThis is switched on in here.'], NO],
  [/^tailwind\.config\./, 'Your colors, sizes and fonts', ['Settings for Tailwind, which does the look of your app.'], NO],
  [/^postcss\.config\./, 'A helper for your styles', ['It hands your styles to Tailwind. You never need to open it.'], NO],
  [/^components\.json$/, 'Settings for shadcn/ui', ['It says where ready-made parts like buttons go when you add one.'], 'Your app runs without it, but you can\'t add new shadcn/ui parts then.'],
  [/^(eslint|prettier|biome).*|^\.(eslint|prettier)/, 'A checker for your code', ['It points out slips and keeps the code tidy. Your app does not use it when it runs.'], 'Your app runs without it.'],
  [/^index\.html$/, 'The page everything starts in', ['Almost empty: your code fills it. The name in the browser tab and the text for search engines are in here.'], NO],
  [/^README/i, 'What people read first', ['The front page of your project on GitHub.'], 'Your app runs without it.'],
  [/^(AGENTS|CLAUDE)\.md$|^\.cursor(rules)?/, 'Notes for your AI', ['Your AI reads this before it starts. Good notes in here mean fewer broken things.'], 'Your app runs without it. Your AI will know less.'],
  [/^\.whats-this\.json$/, 'What you marked as "not a problem"', ['WhatsThis leaves these findings out.'], 'Yes. The findings come back.'],
  [/^(vercel\.json|netlify\.toml|Dockerfile|fly\.toml|render\.yaml)$/, 'Instructions for where your app lives', ['Your host reads it when you put your app online.'], NO],
  [/^\.github\//, 'What GitHub does by itself', ['For example, trying your app after each change.'], 'Your app runs without it.'],
  [/\.(css|scss)$/, 'The look of your app', ['Colors, fonts and spacing. No behavior in here.'], 'No, unless nothing uses it. Then your app would look the same.'],
  [/\.sql$/, 'A change to your database', ['Files like this run once, in order. Changing an old one does nothing: ask your AI for a new one.'], 'No. A new database is built from all of them.'],
  [/\.(png|jpe?g|svg|gif|webp|ico)$/, 'A picture', [], 'Only if nothing shows it. "What can be thrown away?" tells you.'],
]
const list = (a: string[], n = 4) => (a.length > n ? `${a.slice(0, n).join(', ')} and ${a.length - n} more` : a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] ?? '')

/** Finds the file behind "useAuth", "Header.tsx" or "src/pages/Cart.tsx". Several when the name fits more than one. */
export function filesNamed(root: string, asked: string): string[] {
  const want = asked.trim().replace(/\\/g, '/').replace(/^[`'"]+|[`'",.;]+$/g, '').replace(/^\.\//, '').replace(/(:\d+)+$/, '')
  if (!want || want.includes('..') || path.isAbsolute(want)) return []
  if (fs.existsSync(path.join(root, want)) && fs.statSync(path.join(root, want)).isFile()) return [want]
  const all = sourceFiles(root)
  const base = (f: string) => f.split('/').pop()!
  const bare = (f: string) => base(f).replace(/\.\w+$/, '').toLowerCase()
  const w = want.toLowerCase()
  const hit = [all.filter((f) => f.toLowerCase().endsWith('/' + w)), all.filter((f) => bare(f) === bare(w)), all.filter((f) => bare(f).replace(/[-_.]/g, '') === bare(w).replace(/[-_.]/g, '')), all.filter((f) => new RegExp(`(function|const|class)\\s+${want.replace(/[^\w$]/g, '')}\\b`).test(openFile(root, f)?.sf.text ?? '') && /^\w+$/.test(want)), w.length > 2 ? all.filter((f) => base(f).toLowerCase().includes(w)) : []].find((x) => x.length)
  return (hit ?? []).slice(0, 8)
}

export function aboutFile(root: string, asked: string): AboutFile | null {
  const plain = asked.trim().replace(/^[`'"]+|[`'",.;]+$/g, '').replace(/^\.\//, '')
  const [file] = filesNamed(root, plain)
  const known = KNOWN.find(([re]) => re.test(file ?? plain) || re.test((file ?? plain).split('/').pop()!))
  if (known && !(file && /\.[jt]sx?$/.test(file) && !/\.config\./.test(file))) return { file: file ?? plain, title: known[1], lines: known[2], remove: known[3] }
  const info = file ? openFile(root, file) : null
  if (!file || !info || !/\.[cm]?[jt]sx?$/.test(file)) return file ? { file, title: 'A file WhatsThis has no words for', lines: ['Ask your AI what it is for.'], remove: 'Ask first.' } : null

  const { sf } = info
  const all = sourceFiles(root)
  const pages = pagesOf(root, all).pages
  const map = appMap(root)
  const route = pages.filter((p) => p.file === file).map((p) => p.route)
  const users = all.filter((f) => f !== file && importsOf(root, f, true).includes(file))
  // A route drawn right in the file with all the routes would bring in every page.
  const starts = new Set(pages.map((p) => p.file))
  const on = map.pages.filter((p) => p.file !== file && !importsOf(root, p.file).some((x) => starts.has(x)) && p.files.includes(file)).map((p) => p.route)
  // "route.ts" alone says nothing: there are many.
  const short = (f: string) => f.split('/').slice(/(^|\/)(route|page|layout|index|actions?|schema|types|utils)\.[jt]sx?$/.test(f) ? -2 : -1).join('/')
  const frame = all.filter((f) => /^(src\/)?app\/(\([^/]+\)\/)*layout\.[jt]sx?$|(^|\/)_app\.[jt]sx?$/.test(f)).some((f) => f !== file && filesBehind(root, f).includes(file))
  const found = elementsIn(info)
  const lines: string[] = []

  const special = isNext(root) ? ([[/(^|\/)layout\.[jt]sx?$/, 'The frame around your pages'], [/(^|\/)loading\.[jt]sx?$/, 'What people see while a page loads'], [/(^|\/)(global-)?error\.[jt]sx?$/, 'What people see when a page fails'], [/(^|\/)not-found\.[jt]sx?$/, 'The "page not found" page'], [/(^|\/)(middleware|proxy)\.[jt]s$/, 'A gate in front of your pages: it runs before each one'], [/(^|\/)(route\.[jt]s|pages\/api\/.+)$/, 'An address your server answers']] as [RegExp, string][]).find(([re]) => re.test(file))?.[1] : undefined
  const exported = sf.statements.filter((s) => ts.canHaveModifiers(s) && ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
  const onlyTypes = exported.length > 0 && exported.every((s) => ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s))
  const kind = route.length ? `The page at ${list(route)}` : special
    ?? (/^(src\/)?(main|index)\.[jt]sx?$/.test(file) ? 'The first file: it starts your app' : /^(src\/)?App\.[jt]sx?$/.test(file) ? 'The part everything else sits in'
    : /^\s*['"]use server['"]/.test(sf.text) ? 'Code on your server that your pages call' : /(^|\/)ui\//.test(file) ? 'A building block for the look, like a button or a box'
    : /^use[A-Z-]/.test(short(file)) ? 'A helper that several parts share (a "hook")' : /createContext\(/.test(sf.text) ? 'It remembers something for many parts at once (a "context")'
    : /from ['"](zustand|jotai|@reduxjs\/toolkit)['"]/.test(sf.text) ? 'It remembers something for many parts at once (a "store")' : found.length ? 'A part of the page' : onlyTypes ? 'Descriptions of your data, for TypeScript' : 'Helper code: nothing in it shows on the page by itself')

  const said = (e: (typeof found)[number]) => (ts.isJsxOpeningElement(e.el) ? wordsIn(e.el.parent) : '') || attrText(e.el, 'placeholder') || attrText(e.el, 'aria-label') || ''
  const head = found.find((e) => /^h1$|^h2$|Title$/.test(e.tag) && said(e))
  if (head) lines.push(`Its heading says "${said(head).slice(0, 60)}".`)
  const press = [...new Set(found.filter((e) => /^(button|a|link|navlink)$/i.test(e.tag)).map(said).filter(Boolean).map((w) => `"${w.slice(0, 30)}"`))]
  if (press.length) lines.push(`You can press ${list(press, 5)}.`)
  const forms = found.filter((e) => /^(input|textarea|select)$/i.test(e.tag)).length
  if (forms) lines.push(`It has ${forms} box${forms === 1 ? '' : 'es'} to fill in.`)
  const steps = [...new Set(fileSteps(root, file, /(^|\/)(route|actions?)\.[jt]s$/.test(file)).filter((s) => !s.depth && /^(network|database|storage)$/.test(s.kind)).map((s) => s.text))]
  lines.push(...steps.slice(0, 4))
  if (frame) lines.push('It is in the frame around your pages, so a change here is seen on many of them.')
  else if (on.length && !route.length && pages.length > 1) lines.push(on.length === map.pages.length && on.length > 2 ? 'It shows up on every page, so a change here is seen everywhere.' : `It is behind ${on.length === 1 ? 'the page' : `${on.length} pages:`} ${list(on)}.${on.length > 1 ? ' A change here is seen on all of them.' : ''}`)
  if (users.length) lines.push(`Used by ${list(users.map(short))}.`)
  const n = sf.text.split('\n').length
  if (n > 400) lines.push(`It is ${n} lines long. Your AI makes more mistakes in long files, so ask it to split this one into smaller parts.`)
  const free = map.unused.includes(file)
  return { file, title: kind, lines, remove: free ? 'Probably. WhatsThis found nothing that uses it. Ask your AI to check first.' : route.length ? `Only if you don't want the page ${list(route)} any more.` : NO }
}
export const aboutText = (a: AboutFile) => [`${a.file}: ${a.title}`, ...a.lines.map((l) => `  ${l}`), `  Can you delete it? ${a.remove}`].join('\n')
