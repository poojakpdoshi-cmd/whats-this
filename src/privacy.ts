/** "What does my app know about people?": what it asks for, where that is kept and who else gets it. Read from the code. */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { attrText, elementsIn, lineIn, openFile, sourceFiles, wordsIn } from './project.js'
import { fileSteps } from './trace.js'

export interface DataPlace { file: string; line: number; note?: string }
export interface DataItem { what: string; places: DataPlace[] }
export interface DataReport { asks: DataItem[]; keeps: DataItem[]; shares: DataItem[]; look: string[] }

const ASKS: [string, RegExp][] = [
  ['Email address', /e-?mail/i], ['Phone number', /\b(phone|mobile|tel|whatsapp)/i], ['Password', /password|passcode|\bpin\b/i], ['Card or payment details', /card.?(number|no\b)|\bcvv\b|\bcvc\b|\bupi\b|\biban\b/i],
  ['Home address', /\b(address|street|city|pincode|pin.?code|zip|postal)/i], ['Date of birth or age', /birth|\bdob\b|\bage\b/i], ['ID number', /aadhaa?r|\bpan.?(card|number)|passport|\bssn\b/i], ['Name', /\b(first|last|full|your|user)?.?name\b/i],
]
/** Well-known services, and what they usually get to see. */
export const SERVICES: [RegExp, string][] = [
  [/^(@stripe\/|stripe$)/, 'Stripe (payments): card details and what people buy'], [/^razorpay|^react-razorpay/, 'Razorpay (payments): payment details and what people buy'], [/^@paypal\//, 'PayPal (payments): payment details and what people buy'],
  [/^@supabase\//, 'Supabase (database and sign-in): what your app saves there'], [/^(firebase|firebase-admin|@firebase\/)/, 'Firebase (database and sign-in): what your app saves there'], [/^(mongodb|mongoose)$/, 'MongoDB (database): what your app saves there'],
  [/^@clerk\//, 'Clerk (sign-in): names, emails and sign-ins'], [/^(@auth0\/|auth0)/, 'Auth0 (sign-in): names, emails and sign-ins'], [/^next-auth|^@auth\//, 'Auth.js (sign-in): names and emails from the sign-in people choose'],
  [/^(openai|@ai-sdk\/openai)$/, 'OpenAI (AI): the text your app sends it'], [/^(@anthropic-ai\/|@ai-sdk\/anthropic)/, 'Anthropic (AI): the text your app sends it'], [/^(@google\/gen|@ai-sdk\/google)/, 'Google Gemini (AI): the text your app sends it'],
  [/^(posthog|mixpanel|@amplitude\/|amplitude)/, 'An analytics service: what people click and which pages they open'], [/^(@vercel\/analytics|react-ga|@next\/third-parties)/, 'An analytics service: which pages people open'], [/^@sentry\//, 'Sentry (error reports): errors, and sometimes who had them'],
  [/^(resend|nodemailer|@sendgrid\/|postmark|mailgun)/, 'An email service: addresses and the mails you send'], [/^twilio$/, 'Twilio (texts and calls): phone numbers and messages'], [/^(mapbox-gl|@react-google-maps\/|@googlemaps\/)/, 'A map service: where people look on the map'],
]

export function dataReport(root: string): DataReport {
  const files = sourceFiles(root)
  const lists = { asks: new Map<string, DataPlace[]>(), keeps: new Map<string, DataPlace[]>(), shares: new Map<string, DataPlace[]>() }
  const add = (list: keyof typeof lists, what: string, place: DataPlace) => {
    const all = lists[list].get(what) ?? []
    if (!all.some((p) => p.file === place.file && p.line === place.line) && all.length < 10) all.push(place)
    lists[list].set(what, all)
  }
  const look = new Set<string>()
  let privacyPage = false
  for (const f of files) {
    const file = openFile(root, f)
    if (!file) continue
    if (/privacy/i.test(f) || /(href|to|path)=["'{]+[^"'}]*privacy/i.test(file.sf.text)) privacyPage = true
    for (const { el, tag, line } of elementsIn(file)) {
      if (!/^(input|textarea)$|Input$|Field$|TextArea$/i.test(tag)) continue
      const type = attrText(el, 'type') ?? ''
      if (/^(checkbox|radio|submit|button|range|color|hidden|search)$/.test(type)) continue
      if (type === 'file') { add('asks', 'Files or photos', { file: f, line }); continue }
      const words = [type, ...['name', 'id', 'placeholder', 'aria-label', 'autoComplete', 'label'].map((a) => attrText(el, a) ?? '')].join(' ')
      const hit = ASKS.find(([, re]) => re.test(words))
      if (hit) add('asks', hit[0], { file: f, line, note: attrText(el, 'placeholder') ?? attrText(el, 'name') ?? undefined })
    }
    const visit = (n: ts.Node) => {
      if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && !n.importClause?.isTypeOnly) {
        const s = SERVICES.find(([re]) => re.test((n.moduleSpecifier as ts.StringLiteral).text))
        if (s) add('shares', s[1], { file: f, line: lineIn(file, n) })
      }
      if (ts.isCallExpression(n)) {
        const callee = n.expression.getText(file.sf)
        if (/geolocation\.(getCurrentPosition|watchPosition)$/.test(callee)) add('asks', 'Where they are (location)', { file: f, line: lineIn(file, n) })
        if (/mediaDevices\.getUserMedia$/.test(callee)) add('asks', 'Camera or microphone', { file: f, line: lineIn(file, n) })
        const key = /^(?:window\.)?(local|session)Storage\.setItem$/.test(callee) && n.arguments[0]
        if (key) {
          const name = ts.isStringLiteralLike(key) ? key.text : 'a value named in the code'
          add('keeps', `"${name}" in the person's own browser`, { file: f, line: lineIn(file, n) })
          if (/pass(word)?|card|cvv|secret/i.test(name)) look.add(`"${name}" is kept in the browser, where other code on the page can read it. Passwords and card details should never be kept there.`)
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(file.sf)
    for (const s of fileSteps(root, f)) {
      if (s.depth) continue
      const table = s.kind === 'database' && /(adds|saves|changes).*"([^"]+)" table/.exec(s.text)
      if (table) add('keeps', `the "${table[2]}" table in your database`, { file: f, line: s.line ?? 1 })
      const host = s.kind === 'network' && /https?:\/\/([^/\s]+)/.exec(s.text)
      if (host && !/^(localhost|127\.)/.test(host[1])) add('shares', `${host[1]} (called from your code)`, { file: f, line: s.line ?? 1 })
    }
  }
  let html = ''
  try { html = fs.readFileSync(path.join(root, 'index.html'), 'utf8') } catch { /* not a Vite app */ }
  for (const m of html.matchAll(/<script[^>]+src=["']https?:\/\/([^/"']+)/g)) add('shares', /googletagmanager|google-analytics/.test(m[1]) ? 'Google Analytics: which pages people open' : `${m[1]} (a script in index.html, which can see the whole page)`, { file: 'index.html', line: html.slice(0, m.index).split('\n').length })
  const out = (m: Map<string, DataPlace[]>) => [...m].map(([what, places]) => ({ what, places }))
  const report = { asks: out(lists.asks), keeps: out(lists.keeps), shares: out(lists.shares), look: [...look] }
  if ((report.asks.length || report.shares.length) && !privacyPage) report.look.push('WhatsThis found no privacy page. If people outside your team use this app, many countries expect one, and app stores and ad networks ask for it.')
  return report
}

export function dataText(r: DataReport, name = 'my app'): string {
  const block = (title: string, list: DataItem[], none: string) => ['', `## ${title}`, '', ...(list.length ? list.map((i) => `- ${i.what} (${i.places.slice(0, 3).map((p) => `\`${p.file}\` line ${p.line}`).join(', ')}${i.places.length > 3 ? ' and more' : ''})`) : [none])]
  return [`# What ${name} knows about people`, '', 'Made by WhatsThis from the code.',
    ...block('What it asks for', r.asks, 'No boxes for personal details found.'), ...block('What it keeps', r.keeps, 'Nothing found.'), ...block('Who else gets something', r.shares, 'No outside services found.'),
    ...(r.look.length ? ['', '## Worth a look', '', ...r.look.map((l) => `- ${l}`)] : []),
    '', 'It reads the code in this folder only, so what your server or a service does by itself is not in here. It is a starting point, not legal advice.'].join('\n') + '\n'
}
