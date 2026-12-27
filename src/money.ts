/** "What could cost you money?": paid services your code uses, and calls that run far more often than you think. */
import ts from 'typescript'
import { elementsIn, lineIn, openFile, sourceFiles, attrOf } from './project.js'
import { traceElement } from './trace.js'
import { withoutHidden } from './hidden.js'
import type { LaunchItem } from './audit.js'

export interface PaidService { name: string; grows: string; places: { file: string; line: number }[] }
export interface MoneyReport { services: PaidService[]; items: LaunchItem[] }

const PAID: [RegExp, string, string][] = [
  [/^(openai|@ai-sdk\/openai)$/, 'OpenAI', 'with every question and answer, by their length'], [/^(@anthropic-ai\/sdk|@ai-sdk\/anthropic)$/, 'Anthropic', 'with every question and answer, by their length'], [/^(@google\/gen|@ai-sdk\/google)/, 'Google Gemini', 'with every question and answer, by their length'],
  [/^@ai-sdk\/(gateway|groq|mistral|xai|deepseek|perplexity|cohere)/, 'an AI service', 'with every question and answer, by their length'], [/^(replicate|@fal-ai\/|together-ai|groq-sdk|@mistralai\/)/, 'an AI service', 'with every run'], [/^(elevenlabs|@elevenlabs\/)/, 'ElevenLabs', 'with every letter that is read out'],
  [/^(@supabase\/)/, 'Supabase', 'with stored data, downloads and sign-ins, above the free part'], [/^(firebase|firebase-admin|@firebase\/)/, 'Firebase', 'with every document that is read or written, above the free part'], [/^(mongodb|mongoose)$/, 'MongoDB', 'with stored data, if it runs in their cloud'],
  [/^(stripe|@stripe\/)/, 'Stripe', 'with every sale: they keep a part of it'], [/^(razorpay|react-razorpay)$/, 'Razorpay', 'with every sale: they keep a part of it'], [/^@clerk\//, 'Clerk', 'with the number of people who sign in, above the free part'],
  [/^(resend|@sendgrid\/|postmark|mailgun)/, 'an email service', 'with every mail, above the free part'], [/^twilio$/, 'Twilio', 'with every text and call'], [/^(@react-google-maps\/|@googlemaps\/|mapbox-gl|react-map-gl)/, 'a map service', 'with every map that is opened, above the free part'],
  [/^(@vercel\/blob|@aws-sdk\/|cloudinary|uploadthing|@uploadthing\/)/, 'a file storage service', 'with stored files and downloads'], [/^@upstash\//, 'Upstash', 'with every request, above the free part'],
]
const NETWORK = /\b(fetch|axios(\.\w+)?|\$fetch|ky(\.\w+)?)\s*\(|\.(rpc|invoke|generateContent)\s*\(|\b(generateText|streamText|getDocs|getDoc|onSnapshot)\s*\(|\.from\(\s*['"`]\w+['"`]\s*\)\s*\.(select|insert|update|upsert|delete)/

export function moneyReport(root: string): MoneyReport {
  const services = new Map<string, PaidService>()
  const items = new Map<string, LaunchItem>()
  const add = (level: LaunchItem['level'], title: string, why: string, file: string, line: number, extra: { note?: string; loc?: string } = {}) => {
    const item = items.get(title) ?? { level, title, why, places: [] }
    if (item.places.length < 20 && !item.places.some((p) => p.file === file && p.line === line)) item.places.push({ file, line, ...extra })
    items.set(title, item)
  }
  for (const f of sourceFiles(root)) {
    const file = openFile(root, f)
    if (!file) continue
    const { sf } = file
    // Functions in this file that talk to a server, by name.
    const callers = new Set<string>()
    const learn = (n: ts.Node) => {
      const named = ts.isFunctionDeclaration(n) && n.name && n.body ? [n.name.text, n.body] as const
        : ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || (ts.isCallExpression(n.initializer) && /useCallback$/.test(n.initializer.expression.getText(sf)))) ? [n.name.text, n.initializer] as const : null
      // A component that has a call somewhere inside is not itself "a call".
      if (named && !/^[A-Z]|^use[A-Z]/.test(named[0]) && NETWORK.test(named[1].getText(sf))) callers.add(named[0])
      ts.forEachChild(n, learn)
    }
    learn(sf)
    const talks = (n: ts.Node) => { const t = n.getText(sf); return NETWORK.test(t) || [...callers].some((c) => new RegExp(`\\b${c}\\s*\\(|^${c}$`).test(t)) }
    const visit = (n: ts.Node) => {
      if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && !n.importClause?.isTypeOnly) {
        const from = n.moduleSpecifier.text
        const s = PAID.find(([re]) => re.test(from)) ?? (from === 'ai' && /\b(generate|stream)(Text|Object)\b/.test(n.getText(sf)) ? [/ai/, 'an AI service', 'with every question and answer, by their length'] as const : undefined)
        if (s) { const e = services.get(s[1]) ?? { name: s[1], grows: s[2], places: [] }; if (e.places.length < 10) e.places.push({ file: f, line: lineIn(file, n) }); services.set(s[1], e) }
      }
      if (ts.isCallExpression(n)) {
        const name = n.expression.getText(sf).replace(/^(window|React)\./, '')
        const [a, b] = n.arguments
        if (name === 'setInterval' && a && b && talks(a)) {
          const ms = Number(b.getText(sf).replace(/_/g, '').replace(/^(\d+)\s*\*\s*(\d+)(\s*\*\s*(\d+))?$/, (_m, x, y, _z, z) => String(x * y * (z ?? 1))))
          if (ms > 0 && ms < 60_000) add(ms <= 5000 ? 'fix' : 'look', 'A call repeats all day long', 'It runs again and again for as long as someone has the page open, also when nobody looks at it. Ask less often, or only when something changed.', f, lineIn(file, n), { note: `every ${ms / 1000} second${ms === 1000 ? '' : 's'}, about ${Math.round(86_400_000 / ms).toLocaleString('en-US')} times a day for each open page` })
        }
        if (/^useEffect$/.test(name) && a && talks(a)) {
          if (!b) add('fix', 'A call runs every time the page is redrawn', 'This useEffect has no list at the end, so it runs after each change on screen. If the answer changes the screen, it never stops. Add [] at the end to run it once.', f, lineIn(file, n))
          else if (ts.isArrayLiteralExpression(b)) {
            const text = a.getText(sf)
            const own = b.elements.map((e) => e.getText(sf)).find((d) => /^[a-z]\w*$/.test(d) && new RegExp(`\\bset${d[0].toUpperCase()}${d.slice(1)}\\s*\\((?!\\s*(null|true|false|''|""|\\d+|\\[\\])\\s*\\))`).test(text) && !new RegExp(`if\\s*\\([^)]*\\b${d}\\b`).test(text))
            if (own) add('fix', 'A call can start itself again without end', 'It runs when a value changes, and then changes that same value. Take the value out of the list at the end of the useEffect.', f, lineIn(file, n), { note: own })
          }
        }
        // list.map(async (x) => fetch(...)): one call for each thing in the list.
        if (ts.isPropertyAccessExpression(n.expression) && /^(map|forEach)$/.test(n.expression.name.text) && a && (ts.isArrowFunction(a) || ts.isFunctionExpression(a)) && !short(n.expression.expression.getText(sf), sf.text) && loops(a.body, sf, callers)) add('look', 'One call for every item in a list', 'A list of 100 makes 100 calls. Ask for all of them in one call, if the service can do that.', f, lineIn(file, n))
      }
      if ((ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isWhileStatement(n)) && loops(n.statement, sf, callers)) {
        // A retry loop and a stream that is read bit by bit are fine.
        if (!/\b(attempt|retry|retries|reader\.read|chunk)\b/i.test(n.getText(sf)) && !(ts.isForOfStatement(n) && short(n.expression.getText(sf), sf.text))) add('look', 'One call for every item in a list', 'A list of 100 makes 100 calls. Ask for all of them in one call, if the service can do that.', f, lineIn(file, n))
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    if (!/debounce|throttle|useDeferredValue|setTimeout/i.test(sf.text)) for (const { el, loc, line } of elementsIn(file)) {
      if (!attrOf(el, 'onChange') && !attrOf(el, 'onInput') && !attrOf(el, 'onKeyUp')) continue
      const typed = !/type=["'{]+(checkbox|radio|file|submit|range|date)/.test(el.getText(sf)) && /^(input|textarea|Input|Textarea|SearchInput|TextField)$/.test(el.tagName.getText(sf))
      const h = typed && traceElement(root, loc)?.handlers.find((x) => x.steps.some((s) => s.kind === 'network') && !/click|submit/i.test(x.event))
      if (h) add('look', 'A call for every letter someone types', 'Typing "running shoes" makes 13 calls. Wait until the person stops typing for a moment (this is called debounce).', f, line, { loc })
    }
  }
  const rank = { fix: 0, look: 1, tidy: 2 }
  return { services: [...services.values()], items: withoutHidden(root, [...items.values()].sort((a, b) => rank[a.level] - rank[b.level])) }
}

/** Files people pick go up one by one, and a list that is written in the code doesn't grow. */
const short = (list: string, text: string) => /files|attachments|uploads|images|photos/i.test(list) || (/^[\w]+$/.test(list) && new RegExp(`const ${list}\\b[^=\\n]*=\\s*\\[\\s*[^.\\s]`).test(text)) || /^\[/.test(list)

/** A call made right there in the loop, not in a button drawn by it. */
function loops(body: ts.Node, sf: ts.SourceFile, callers: Set<string>): boolean {
  let hit = false
  const visit = (n: ts.Node) => {
    if (hit || ts.isJsxAttribute(n)) return
    if (ts.isCallExpression(n)) { const name = n.expression.getText(sf); if (/^(fetch|axios(\.\w+)?|generateText)$/.test(name) || callers.has(name) || /\.(generateContent|embeddings\.create|completions\.create|messages\.create)$/.test(name)) { hit = true; return } }
    ts.forEachChild(n, visit)
  }
  visit(body)
  return hit
}

export function moneyHeadline(r: MoneyReport): string {
  const n = r.items.length
  if (n) return `${n} thing${n === 1 ? '' : 's'} could cost more than you think`
  return r.services.length ? 'Nothing here runs up a bill by itself' : 'No paid services found'
}
export const MONEY_NOTE = 'Prices change, so look them up at the service. Most let you set a spending limit or a warning: do that before you launch.'
export const moneyText = (r: MoneyReport) => [moneyHeadline(r) + '.', ...(r.services.length ? ['', 'Services that can send a bill:', ...r.services.map((s) => `  - ${s.name}: grows ${s.grows} (${s.places[0].file}, line ${s.places[0].line})`)] : []),
  ...r.items.flatMap((i) => ['', `${i.level === 'fix' ? '✗' : '!'} ${i.title}`, `  ${i.why}`, ...i.places.slice(0, 5).map((p) => `  - ${p.file}, line ${p.line}${p.note ? ` (${p.note})` : ''}`)]), ...(r.services.length ? ['', MONEY_NOTE] : [])].join('\n')
