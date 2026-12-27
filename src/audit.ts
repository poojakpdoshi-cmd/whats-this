/** "Is it ready to launch?": one list of what to fix before other people use your app, read from the code. */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { attrOf, attrText, elementsIn, isNext, lineIn, openFile, pagesOf, sourceFiles, wordsIn } from './project.js'
import { looksSecret } from './secrets.js'
import { safetyCheck } from './safety.js'
import { packageNews } from './packages.js'
import { riskChecks } from './explain.js'
import { traceElement } from './trace.js'

export interface LaunchItem {
  /** fix: before anyone uses it. look: check it. tidy: nice to do. */
  level: 'fix' | 'look' | 'tidy'
  title: string
  why: string
  places: { file: string; line: number; loc?: string; note?: string }[]
}

const read = (root: string, f: string) => { try { return fs.readFileSync(path.join(root, f), 'utf8') } catch { return '' } }
const MAX_PLACES = 20

export function launchCheck(root: string): LaunchItem[] {
  const items = new Map<string, LaunchItem>()
  const add = (level: LaunchItem['level'], title: string, why: string, file: string, line: number, extra: { loc?: string; note?: string } = {}) => {
    const item = items.get(title) ?? { level, title, why, places: [] }
    if (item.places.length < MAX_PLACES && !item.places.some((p) => p.file === file && p.line === line)) item.places.push({ file, line, ...extra })
    items.set(title, item)
  }
  const files = sourceFiles(root)
  const { kind, pages } = pagesOf(root, files)
  const routes = pages.map((p) => routePattern(p.route))
  const publicFile = (p: string) => fs.existsSync(path.join(root, 'public', p)) || fs.existsSync(path.join(root, p))
  const everyId = new Set<string>()
  for (const f of files) for (const m of (openFile(root, f)?.sf.text ?? '').matchAll(/\bid=\{?["'`]([^"'`]+)["'`]/g)) everyId.add(m[1])
  // Code the browser gets. In Next.js, files without "use client" may stay on the server.
  const next = isNext(root)

  for (const f of files) {
    const file = openFile(root, f)
    if (!file) continue
    const text = file.sf.text
    const lines = text.split('\n')
    const isUi = /(^|\/)ui\//.test(f)
    const onServer = next && (/(^|\/)(route|middleware|proxy)\.[jt]s$|(^|\/)pages\/api\//.test(f) || /^\s*['"]use server['"]/.test(text)) || /^(server|api|functions|supabase|scripts|prisma)\//.test(f)

    if (looksSecret(text)) lines.forEach((l, i) => {
      // form labels like password: 'Password' are not secrets
      if (looksSecret(l) && !/:\s*['"`][A-Za-z ,.!?]{0,40}['"`]/.test(l)) add('fix', 'A key or password is written in your code', onServer ? 'Anyone who sees this code, for example on GitHub, can use it. Move it to a .env.local file and make a new key.' : 'Everyone who opens your app can read it. Move it to your server and make a new key.', f, i + 1)
    })
    lines.forEach((l, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(l)) return
      const pub = /\b(?:VITE|NEXT_PUBLIC|REACT_APP)_\w*(SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|OPENAI|ANTHROPIC|STRIPE_SK)\w*/.exec(l)
      if (pub) add('fix', 'A secret setting is sent to every browser', 'Settings that start with VITE_ or NEXT_PUBLIC_ are put into the page, where anyone can read them. Use a name without that start, on your server only.', f, i + 1, { note: pub[0] })
      if (/['"`]https?:\/\/(localhost|127\.0\.0\.1)[:/'"`]/.test(l) && !/process\.env|import\.meta\.env|NODE_ENV/.test(l)) add('fix', 'An address only works on your computer', '"localhost" means "this computer", so for everyone else this call fails. Use your real address, or a path like /api/orders.', f, i + 1)
    })
    const logs: number[] = []
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && /^console\.(log|debug|table)$/.test(n.expression.getText(file.sf))) {
        const said = n.arguments.map((a) => a.getText(file.sf)).join(' ')
        if (!onServer && /\b(password|token|secret|apiKey|session)\b/i.test(said.replace(/(['"`]).*?\1/g, ''))) add('fix', 'Private data is printed in the browser', 'Anyone at that computer can read it in the browser tools. Take the line out.', f, lineIn(file, n))
        else logs.push(lineIn(file, n))
      }
      if (ts.isDebuggerStatement(n)) add('fix', 'A pause for testing is still in the code', '"debugger" freezes the page when the browser tools are open. Take it out.', f, lineIn(file, n))
      if (ts.isJsxText(n) || (ts.isStringLiteral(n) && (ts.isJsxAttribute(n.parent) || ts.isJsxExpression(n.parent)))) {
        const t = n.text
        const attr = ts.isJsxAttribute(n.parent) ? n.parent.name.getText(file.sf) : ''
        const start = lineIn(file, n) + (ts.isJsxText(n) ? (/^\s*/.exec(n.getText(file.sf))![0].match(/\n/g)?.length ?? 0) : 0)
        if (/lorem ipsum|dolor sit amet/i.test(t) || (/\b(TODO|FIXME|TBD)\b/.test(t) || /\b(your (company|name|tagline|text|brand)( name| here)|company name here|insert .{1,20} here|placeholder text)\b/i.test(t)) && !/placeholder|className|key/.test(attr)) add('look', 'Filler text is still on the page', 'It looks unfinished to visitors. Put your real words there.', f, start, { note: t.trim().slice(0, 40) })
      }
      ts.forEachChild(n, visit)
    }
    visit(file.sf)
    for (const line of logs) add('tidy', 'Test messages are still printed', 'console.log lines are for testing. Visitors who open the browser tools can read them.', f, line)

    if (isUi) continue
    for (const { el, tag, loc, line } of elementsIn(file)) {
      const name = tag.toLowerCase()
      const spread = el.attributes.properties.some(ts.isJsxSpreadAttribute)
      const label = (ts.isJsxOpeningElement(el) ? wordsIn(el.parent) : '') || attrText(el, 'aria-label') || ''
      const note = label.slice(0, 40)
      if (/^(a|link|navlink)$/.test(name) && tag !== 'link') {
        const to = attrText(el, 'href') ?? attrText(el, 'to')
        const does = !!attrOf(el, 'onClick') || spread
        if (to !== null && (/^#?$/.test(to) || /^javascript:/.test(to)) && !does) add('look', 'A link goes nowhere', 'People will tap it and nothing happens. Give it a real page, or take it out.', f, line, { loc, note })
        else if (to && /^#./.test(to) && kind !== 'router' && !everyId.has(to.slice(1)) && to !== '#top' && !does) add('look', 'A link points to a spot that isn\'t there', 'Nothing on the page has that name, so the link does not scroll anywhere.', f, line, { loc, note: to })
        else if (to && /^\/(?!\/)/.test(to) && kind !== 'single') {
          const p = to.split(/[?#]/)[0].replace(/(.)\/$/, '$1')
          if (!routes.some((r) => r.test(p)) && !publicFile(p) && !/^\/(api|_next)\//.test(p) && !rewritten(root, p)) add('fix', 'A link opens a page that doesn\'t exist', 'People land on "page not found". Make the page, or change the link.', f, line, { loc, note: to })
        }
      }
      if (/^button$/.test(name) && !spread && !attrOf(el, 'asChild') && !attrOf(el, 'disabled') && attrText(el, 'type') !== 'reset') {
        const t = traceElement(root, loc)
        const events = el.attributes.properties.some((a) => ts.isJsxAttribute(a) && /^(on[A-Z]|formAction|popover[Tt]arget|commandfor|form$|command|ref$)/.test(a.name.getText(file.sf)))
        if (t && !t.handlers.length && !events && !insideWired(el, file.sf)) add('look', 'A button does nothing', 'No code runs when people press it. Ask your AI to connect it, or take it out.', f, line, { loc, note })
      }
      if (/^(img|image)$/.test(name) && !spread && !attrOf(el, 'alt')) add('tidy', 'A picture has no description', 'People who can\'t see it, and search engines, get nothing. Add alt="what the picture shows".', f, line, { loc })
      if ((/^(button|form|a|link)$/.test(name) && tag !== 'link') || attrOf(el, 'onClick') || attrOf(el, 'onSubmit')) {
        const t = traceElement(root, loc)
        // A button that sends a form is told once, at the form.
        const steps = t?.handlers.flatMap((h) => h.steps) ?? []
        if (t && steps.length && !t.handlers.every((h) => /sends the form$/.test(h.event))) for (const r of riskChecks(root, t)) {
          if (/said yes/.test(r) && !steps.some((s) => s.kind === 'network')) continue
          if (/secret key|password seems/.test(r)) continue // said above, with its line
          const [title, level] = RISK_TITLES.find(([re]) => re.test(r))?.slice(1) as [string, LaunchItem['level']] ?? [null, null]
          if (title) add(level, title, r, f, line, { loc, note })
        }
      }
    }
  }

  // The open doors, told in full under "Who can get in?".
  for (const i of safetyCheck(root).items) if (i.level === 'fix') for (const p of i.places) add('fix', i.title, i.why, p.file, p.line, { loc: p.loc, note: p.note })

  if (kind === 'router' && !pages.some((p) => /\*$/.test(p.route)) && !files.some((f) => /errorElement|ErrorBoundary/.test(openFile(root, f)?.sf.text ?? '') && /create\w*Router/.test(openFile(root, f)!.sf.text))) add('look', 'There is no "page not found"', 'Someone with an old or mistyped link sees an empty page. Add a page for every address that does not exist (path="*").', files.find((f) => /<Route\b|create\w*Router|useRoutes/.test(openFile(root, f)?.sf.text ?? '')) ?? pages[0].file, 1)
  const entry = files.find((f) => /^src\/(main|index)\.[jt]sx?$/.test(f))
  if (!next && entry && fs.existsSync(path.join(root, 'index.html')) && !files.some((f) => /componentDidCatch|getDerivedStateFromError|ErrorBoundary|errorElement/.test(openFile(root, f)?.sf.text ?? ''))) add('look', 'One mistake makes the whole page white', 'If any part fails, React takes everything off the screen. An "error boundary" around your app shows a friendly message instead.', entry, 1)

  const news = packageNews(root)
  for (const m of news.missing) {
    if (m.there) add('look', 'A package works only by luck', "It is not in your package.json. It is here now because another package brought it along, and it can be gone after the next install.", m.file, m.line, { note: m.name })
    else add('fix', "A package is used but not in your project", "It is not in your package.json, so your app can't start or build. AI tools sometimes make up package names: check on npmjs.com that it is real and well known before you install it.", m.file, m.line, { note: m.name })
  }
  const pkgText = news.unused.length ? read(root, 'package.json').split('\n') : []
  for (const name of news.unused) add('tidy', 'A package may not be used', 'WhatsThis found nothing that uses it. Fewer packages means fewer updates and risks. Check before you remove one.', 'package.json', Math.max(1, pkgText.findIndex((l) => l.includes(`"${name}"`)) + 1), { note: name })

  // --- the page's own title, icon and settings files ---
  const html = read(root, 'index.html')
  const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim()
  if (html) {
    const at = (re: RegExp) => Math.max(1, html.slice(0, html.search(re)).split('\n').length)
    if (title === undefined || !title) add('look', 'Your app has no title', 'The browser tab, bookmarks and search results show this name.', 'index.html', 1)
    else if (/^(vite( app| \+.*)?|react app|my app|document|untitled|lovable.*app|app)$/i.test(title)) add('look', 'The title is still the starter one', 'The browser tab, bookmarks and search results show this name.', 'index.html', at(/<title>/i), { note: title })
    if (/href="\/?vite\.svg"/.test(html)) add('tidy', 'The icon is still the starter one', 'The browser tab shows it. Put your own picture there.', 'index.html', at(/vite\.svg/))
    if (!/name="viewport"/.test(html)) add('fix', 'Phones will show the page tiny', 'index.html has no "viewport" line, so phones pretend to be a computer screen.', 'index.html', 1)
    if (!/name="description"/.test(html)) add('tidy', 'Search engines have no description', 'Add a <meta name="description"> line with one sentence about your app.', 'index.html', 1)
  }
  if (next) {
    const layout = files.find((f) => /^(src\/)?app\/layout\.[jt]sx?$/.test(f))
    const text = layout ? openFile(root, layout)!.sf.text : ''
    if (layout && !/\b(metadata|generateMetadata)\b|<title>/.test(text)) add('look', 'Your app has no title', 'The browser tab, bookmarks and search results show this name. Add "metadata" to your layout.', layout, 1)
    else if (/title:\s*['"]Create Next App['"]/.test(text)) add('look', 'The title is still the starter one', 'The browser tab, bookmarks and search results show this name.', layout!, text.slice(0, text.indexOf('Create Next App')).split('\n').length, { note: 'Create Next App' })
  }
  const ignored = read(root, '.gitignore').split(/\r?\n/).map((l) => l.trim().replace(/^\//, ''))
  for (const f of ['.env', '.env.local', '.env.production']) {
    if (!fs.existsSync(path.join(root, f)) || !/(KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL)\w*\s*=\s*\S/i.test(read(root, f))) continue
    if (!ignored.some((l) => l === f || l === '.env*' || l === '.env.*' && f !== '.env' || l === '*.local' && f.endsWith('.local'))) add('fix', 'Your secrets file could be shared by accident', `Git doesn't ignore ${f}, so it goes along when you put your code online. Add it to .gitignore.`, f, 1)
  }
  const rank = { fix: 0, look: 1, tidy: 2 }
  return [...items.values()].sort((a, b) => rank[a.level] - rank[b.level])
}

const RISK_TITLES: [RegExp, string, LaunchItem['level']][] = [
  [/tap it again/, 'A button can be pressed twice while it works', 'look'],
  [/nothing tells the person/, 'Nobody is told when the server fails', 'look'],
  [/error screen/, 'A server error replaces the whole page', 'look'],
  [/said yes/, 'A failed save can look like it worked', 'look'],
  [/no login check/, 'Anyone may be able to change or delete data', 'fix'],
]

/** "/product/[id]" and "/product/:id" both match "/product/5". */
export function routePattern(route: string): RegExp {
  const parts = route.split('/').filter(Boolean).map((s) =>
    /^\[\[\.\.\..+\]\]$/.test(s) ? '(?:/.*)?' : /^\[\.\.\..+\]$/.test(s) ? '/.+' : s === '*' ? '(?:/.*)?' : /^\[.+\]$/.test(s) || /^:.+[^?]$|^:.$/.test(s) ? '/[^/]+' : /^:.+\?$/.test(s) ? '(?:/[^/]+)?' : '/' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  // A lone "*" is the "not found" page. Landing there is exactly the problem.
  if (route === '/*' || route === '*') return /^$/
  return new RegExp(`^${parts.join('') || '/'}/?$`, 'i')
}

/** next.config or the server may send this address somewhere on purpose. */
const rewritten = (root: string, p: string) => ['next.config.js', 'next.config.mjs', 'next.config.ts', 'vite.config.ts', 'vite.config.js', 'vercel.json', 'public/_redirects'].some((f) => { const t = read(root, f); const first = `/${p.split('/')[1]}`; return first !== '/' && (t.includes(`'${first}`) || t.includes(`"${first}`) || t.includes(`\n${first}`)) })

/** Triggers, links, labels and forms around a button make it work without code of its own. */
function insideWired(el: ts.Node, sf: ts.SourceFile): boolean {
  for (let up: ts.Node | undefined = el.parent, own = true; up; up = up.parent) {
    if (!ts.isJsxElement(up)) continue
    if (own && up.openingElement === el) { own = false; continue }
    const open = up.openingElement
    const tag = open.tagName.getText(sf)
    if (/Trigger$|Close$|Link$|^a$|^label$|^summary$|^[Ff]orm$|Item$|Menu/.test(tag) || attrOf(open, 'onClick') || attrOf(open, 'asChild')) return true
  }
  return false
}

export function launchHeadline(items: LaunchItem[]): string {
  const n = (l: LaunchItem['level']) => items.filter((i) => i.level === l).length
  if (n('fix')) return `Not yet: ${n('fix')} thing${n('fix') === 1 ? '' : 's'} to fix first`
  if (n('look')) return `Almost: ${n('look')} thing${n('look') === 1 ? '' : 's'} to look at`
  return items.length ? 'Looks ready, with a few things to tidy' : 'Looks ready'
}

const MARK = { fix: '✗', look: '!', tidy: '·' }
export const launchText = (items: LaunchItem[]) => [
  launchHeadline(items) + '.', ...items.flatMap((i) => ['', `${MARK[i.level]} ${i.title}`, `  ${i.why}`, ...i.places.slice(0, 5).map((p) => `  - ${p.file}, line ${p.line}${p.note ? ` ("${p.note}")` : ''}`), ...(i.places.length > 5 ? [`  - and ${i.places.length - 5} more`] : [])]),
  '', 'This reads your code. It can\'t see mistakes in how your server is set up, so it is a helper and not a guarantee.',
].join('\n')

export const launchPrompt = (i: LaunchItem) => [
  `In my app: ${i.title}. ${i.why}`,
  `Where:\n${i.places.map((p) => `- ${p.file} line ${p.line}${p.note ? ` ("${p.note}")` : ''}`).join('\n')}`,
  'Fix only this, with the smallest change, and keep everything else working. If something needs a decision from me, ask first. Then tell me in simple words what you changed.',
].join('\n\n')
