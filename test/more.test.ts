import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchCheck } from '../src/audit'
import { changingGets, safetyCheck, safetyHeadline, safetyText, serverRoutes, tablesIn } from '../src/safety'
import { envExample, settingsHeadline, settingsReport, settingsText } from '../src/settings'
import { moneyReport, moneyText } from '../src/money'
import { leftovers, leftoverText } from '../src/leftovers'
import { agentNotes, readmeText, saveNew } from '../src/handover'
import { checklistText, thingsToTry } from '../src/checklist'
import { healthReport } from '../src/report'
import { usesLines, usesOf } from '../src/uses'
import { fixContext } from '../src/context'
import { traceElement } from '../src/trace'
import { judgeVisit, type Visit } from '../src/pagecheck'
import { judgeForm, type FormResult } from '../src/forms'
import { comparePages, type PageSnapshot, type PartResult } from '../src/compare'

let root: string
const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text) }
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-more-'))) })
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))
const safe = (title: RegExp) => safetyCheck(root).items.find((i) => title.test(i.title))
const notes = (title: RegExp) => safe(title)?.places.map((p) => p.note)

describe('who can get in: Supabase', () => {
  const sql = [
    '-- create table comment_only (id int);',
    'create table public.orders (id uuid, total int);',
    'create table if not exists "profiles" (id uuid, email text, name text);',
    'alter table profiles enable row level security;',
    'create policy "Read all" on profiles for select using (true);',
    'create policy "Own" on public.profiles for update using (auth.uid() = id);',
    'create table notes (id int, body text);',
    'alter table notes enable row level security;',
    'create policy "All" on notes using (true) with check (true);',
    'create table posts (id int, body text);',
    'alter table posts enable row level security;',
    'create policy "p1" on posts for select using (true);',
    'create policy "p2" on posts for delete to authenticated using ( true );',
    'create policy "p3" on posts for insert with check (true);',
    'create table locked (id int);',
    'alter table locked enable row level security;',
    'create table gone (id int); drop table gone;',
    'create table auth.hidden (id int);',
    "create function f() returns void as $$ begin create table inner_one (id int); end; $$ language plpgsql;",
  ].join('\n')
  it('plays the files in order and knows how each table ends up', () => {
    const t = tablesIn([{ file: 'a.sql', text: sql }, { file: 'b.sql', text: 'alter table orders enable row level security;\ndrop policy "All" on notes;' }])
    expect([...t.keys()]).toEqual(['orders', 'profiles', 'notes', 'posts', 'locked'])
    expect(t.get('orders')!.locked).toBe(true)
    expect(t.get('notes')!.policies).toEqual([])
    expect(t.get('profiles')!.policies[1]).toMatchObject({ cmd: 'update', using: 'auth.uid() = id' })
  })
  it('names the open doors with their line, and leaves good rules alone', () => {
    put('package.json', '{"dependencies":{"@supabase/supabase-js":"2"}}')
    put('supabase/migrations/1_start.sql', sql)
    put('src/App.tsx', "export const load = () => supabase.from('locked').select()\nexport const more = () => supabase.from('elsewhere').select()")
    expect(safe(/read and change a database table/)?.places).toMatchObject([{ file: 'supabase/migrations/1_start.sql', line: 2, note: 'orders' }])
    expect(notes(/Personal details/)).toEqual(['profiles: Read all'])
    expect(notes(/Anyone can change or delete rows/)).toEqual(['notes: All'])
    expect(notes(/Every signed-in person/)).toEqual(['posts: p2'])
    expect(notes(/Anyone can add rows/)).toEqual(['posts: p3'])
    expect(notes(/locked for everyone/)).toEqual(['locked'])
    const r = safetyCheck(root)
    expect(safetyHeadline(r)).toBe('3 open doors to close first')
    expect(r.doors.find((d) => d.what.includes('posts'))?.who).toBe('Anyone can read, add. Every signed-in person can delete')
    expect(r.doors.find((d) => d.what.includes('locked'))?.who).toBe('Nobody, only your server')
    expect(r.unseen[0]).toContain('"elsewhere"')
    // The worst ones are in the launch check too.
    expect(launchCheck(root).filter((i) => i.level === 'fix').map((i) => i.title)).toContain('Anyone can read and change a database table')
  })
  it('says so when the rules are not in the folder', () => {
    put('package.json', '{"dependencies":{"@supabase/supabase-js":"2"}}')
    put('src/App.tsx', "supabase.from('x').select()")
    expect(safetyCheck(root).unseen[0]).toContain('Your database rules are not in this folder')
    expect(safetyText(safetyCheck(root))).toContain('Advisors')
  })
})

describe('who can get in: Firebase, server addresses and code', () => {
  it('reads Firebase rules', () => {
    put('firestore.rules', "service cloud.firestore {\n match /databases/{db}/documents {\n  // allow write: if true;\n  match /open/{id} { allow read, write: if true; }\n  match /old/{id} { allow read, write: if request.time < timestamp.date(2026, 1, 1); }\n  match /mine/{id} { allow write: if request.auth.uid == id; }\n  match /{document=**} { allow write: if request.auth != null; }\n } }")
    expect(safe(/Anyone can change or delete your data/)?.places.map((p) => p.line)).toEqual([4])
    expect(safe(/test mode/)?.places.map((p) => p.line)).toEqual([5])
    expect(safe(/Every signed-in person/)?.places.map((p) => p.line)).toEqual([7])
  })
  const nextApp = () => {
    put('package.json', '{"dependencies":{"next":"16","openai":"5"}}')
    put('app/api/items/[id]/route.ts', "export async function DELETE(req, { params }) { await prisma.item.delete({ where: { id: params.id } }) }\nexport async function PUT(req) { const session = await auth(); if (!session) return no(); const body = await req.json(); await prisma.item.update({ where: { id: 1 }, data: body }) }\nexport async function GET() { return Response.json(await prisma.item.findMany()) }")
    put('app/api/chat/route.ts', "import OpenAI from 'openai'\nexport async function POST(req) { return new OpenAI().chat.completions.create({}) }")
    put('app/api/contact/route.ts', 'export const POST = async (req) => { await prisma.message.create({ data: {} }) }')
    put('app/api/stripe-webhook/route.ts', "import Stripe from 'stripe'\nexport async function POST(req) { const e = await req.json(); await prisma.order.update({ data: { paid: true } }) }")
    put('app/api/(x)/clean/route.ts', "export async function GET(req) { await prisma.item.deleteMany(); return Response.json({}) }\n")
    put('app/actions.ts', "'use server'\nexport async function wipe(id) { await prisma.item.delete({ where: { id } }) }")
    put('app/page.tsx', 'export default function P() { return <main><h1>hi</h1></main> }')
  }
  it('tells which server addresses ask who you are', () => {
    nextApp()
    expect(notes(/A server address changes data/)?.sort()).toEqual(['DELETE /api/items/[id]', 'GET /api/clean'])
    expect(notes(/Anyone may be able to change or delete data/)).toEqual(['the server action "wipe"'])
    expect(notes(/AI bill/)).toEqual(['POST /api/chat'])
    expect(notes(/Anyone can add things/)).toEqual(['POST /api/contact'])
    expect(notes(/pretend to be your payment/)).toEqual(['POST /api/stripe-webhook'])
    expect(notes(/People could set things/)).toEqual(['PUT /api/items/[id]'])
    const who = Object.fromEntries(safetyCheck(root).doors.map((d) => [d.what, d.who]))
    expect(who['PUT /api/items/[id]']).toBe('It checks who is asking')
    expect(who['GET /api/items/[id]']).toBe('Anyone')
  })
  it('believes a login check in proxy.ts, but only for the addresses it covers', () => {
    nextApp()
    put('proxy.ts', "export function proxy(req) { const session = getSession(req); if (!session) return login() }\nexport const config = { matcher: ['/api/items/:path*'] }")
    expect(notes(/A server address changes data/)).toEqual(['GET /api/clean'])
  })
  it('knows Express, and which GETs change something', () => {
    put('package.json', '{"dependencies":{"express":"5"}}')
    put('server/index.js', "import express from 'express'\nconst app = express()\napp.get('/api/list', (req, res) => { const seen = new Map(); seen.delete('a'); res.json([]) })\napp.get('/api/item/:id/done', (req, res) => { db.query('UPDATE items SET done = 1 WHERE id = ?', [req.params.id]); res.json({}) })\napp.post('/api/find', (req, res) => { db.query(`SELECT * FROM items WHERE name = '${req.body.name}'`) })\n")
    expect(serverRoutes(root).map((r) => `${r.method} ${r.route}`)).toEqual(['GET /api/list', 'GET /api/item/:id/done', 'POST /api/find'])
    expect(changingGets(root)).toEqual(['^/api/item/[^/]+/done/?$'])
    expect(safe(/database command/)?.places.map((p) => p.line)).toEqual([5])
  })
  it('finds a password in the browser and typed text used as code, and is quiet about normal code', () => {
    put('src/Admin.tsx', "export function Admin() {\n  if (password === 'letmein') open()\n  return <div dangerouslySetInnerHTML={{ __html: comment }} />\n}")
    put('src/Fine.tsx', "export function Fine() {\n  if (password === '') return null\n  if (type === 'password' || password === confirm) go()\n  const q = client.query(`{ items }`)\n  list.map((x) => x.get('/a' + b))\n  return <script dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />\n}")
    const all = safetyCheck(root).items
    expect(all.map((i) => [i.title, i.places.map((p) => `${p.file}:${p.line}`)])).toEqual([
      ['A password is checked in the browser', ['src/Admin.tsx:2']], ['Text is put on the page as code', ['src/Admin.tsx:3']],
    ])
  })
})

describe('settings', () => {
  it('says what is missing and what can not work, and never shows a value', () => {
    put('package.json', '{"dependencies":{"vite":"6"}}'); put('index.html', '<title>x</title>')
    put('.env', 'VITE_SUPABASE_URL=https://secret-project.supabase.co\nVITE_STRIPE_PUBLISHABLE_KEY=your-key-here\nOLD_ONE=hunter22\n')
    put('src/a.ts', "const u = import.meta.env.VITE_SUPABASE_URL\nconst k = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY\nconst t = import.meta.env.VITE_TITLE ?? 'My app'\nconst o = import.meta.env.OPENAI_API_KEY\nconst p = process.env.API_URL\n// import.meta.env.VITE_COMMENT\nif (import.meta.env.DEV) x()")
    const r = settingsReport(root)
    expect(Object.fromEntries(r.settings.map((s) => [s.name, s.wrong ? 'wrong' : s.state]))).toEqual({ API_URL: 'wrong', OPENAI_API_KEY: 'wrong', VITE_STRIPE_PUBLISHABLE_KEY: 'example', VITE_TITLE: 'missing', VITE_SUPABASE_URL: 'ok' })
    expect(r.settings.find((s) => s.name === 'VITE_TITLE')?.optional).toBe(true)
    expect(r.unused).toEqual(['OLD_ONE'])
    expect(settingsHeadline(r)).toBe('3 settings need you')
    for (const t of [settingsText(r), envExample(r), healthReport(root)]) { expect(t).not.toContain('secret-project'); expect(t).not.toContain('hunter22') }
    expect(envExample(r)).toContain('\nVITE_SUPABASE_URL=\n')
  })
  it('knows the rules of Next.js', () => {
    put('package.json', '{"dependencies":{"next":"16"}}')
    put('app/x.tsx', "'use client'\nconst a = process.env.STRIPE_SECRET_KEY\nconst b = process.env.NEXT_PUBLIC_URL")
    put('app/api/a/route.ts', 'const { DATABASE_URL, LEVEL = 1 } = process.env')
    const by = Object.fromEntries(settingsReport(root).settings.map((s) => [s.name, s]))
    expect(by.STRIPE_SECRET_KEY.wrong).toContain('NEXT_PUBLIC_')
    expect(by.NEXT_PUBLIC_URL).toMatchObject({ open: true, state: 'missing' })
    expect(by.DATABASE_URL).toMatchObject({ optional: false }); expect(by.LEVEL.optional).toBe(true)
    expect(by.DATABASE_URL.wrong).toBeUndefined()
  })
})

describe('what could cost money', () => {
  it('finds loops without end, timers and a call for every letter', () => {
    put('src/App.tsx', [
      "import OpenAI from 'openai'",
      'export function App() {',
      '  const load = async () => { const r = await fetch("/api/a"); setItems(await r.json()) }',
      '  useEffect(() => { load() })',
      '  useEffect(() => { load() }, [])',
      '  useEffect(() => { fetch("/api/b").then((r) => r.json()).then(setCount); setCount(count + 1) }, [count])',
      '  useEffect(() => { const t = setInterval(load, 2 * 1000); return () => clearInterval(t) }, [])',
      '  useEffect(() => { setInterval(() => setNow(Date.now()), 1000) }, [])',
      '  const all = () => Promise.all(ids.map(async (id) => fetch("/api/item/" + id)))',
      '  return <ul>{items.map((i) => <li key={i}><button onClick={() => fetch("/api/x")}>x</button></li>)}<input onChange={(e) => fetch("/api/search?q=" + e.target.value)} /></ul>',
      '}',
    ].join('\n'))
    const r = moneyReport(root)
    expect(r.services.map((s) => s.name)).toEqual(['OpenAI'])
    expect(Object.fromEntries(r.items.map((i) => [i.title, i.places.map((p) => p.line)]))).toEqual({
      'A call runs every time the page is redrawn': [4], 'A call can start itself again without end': [6], 'A call repeats all day long': [7], 'One call for every item in a list': [9], 'A call for every letter someone types': [10],
    })
    expect(moneyText(r)).toContain('every 2 seconds, about 43,200 times a day for each open page')
  })
})

describe('leftovers', () => {
  it('finds files, functions, packages, twins and pictures nothing uses', () => {
    const body = (n: string) => Array.from({ length: 14 }, (_, i) => `  const value${i} = make(${i})`).join('\n') + `\n  return <header>${n}</header>\n}`
    put('package.json', '{"dependencies":{"react":"19","lodash":"4"}}')
    put('src/App.tsx', "import { Header } from './Header'\nimport { used } from './util'\nexport async function App() { used(); const { late } = await import('./util'); import('./util').then((m) => m.later()); return <Header /> }")
    put('src/Header.tsx', `export function Header() {\n${body('a')}`)
    put('src/HeaderNew.tsx', `export function HeaderNew() {\n${body('b')}`)
    put('src/util.ts', 'export function used() {}\nexport function never() {\n  return 1\n}\nfunction alsoNever() {}\nexport const VALUE = 1\nfunction spread() { return [] }\nexport const late = () => 1\nexport const later = () => [...spread()]')
    put('public/big.png', 'x'.repeat(120_000)); put('public/shown.png', 'x'.repeat(120_000)); put('index.html', '<img src="/shown.png">')
    const r = leftovers(root)
    expect(r.files.map((f) => f.file)).toEqual(['src/HeaderNew.tsx'])
    expect(r.code.map((c) => c.what)).toEqual(['never', 'alsoNever'])
    expect(r.packages).toEqual(['lodash'])
    expect(r.twins[0]).toMatchObject({ a: 'src/Header.tsx', b: 'src/HeaderNew.tsx' })
    expect(r.pictures).toEqual([{ file: 'public/big.png', kb: 120 }])
    expect(leftoverText(r)).toContain('Check before you delete')
  })
})

describe('README, notes for your AI, things to try, report', () => {
  beforeEach(() => {
    put('package.json', '{"name":"chai-shop","scripts":{"dev":"vite","build":"vite build"},"dependencies":{"react":"^19.0.0","@supabase/supabase-js":"2"},"devDependencies":{"vite":"^6.0.0"}}')
    put('pnpm-lock.yaml', ''); put('index.html', '<title>Vite + React</title>')
    put('src/App.tsx', "import { Cart } from './pages/Cart'\nimport { Home } from './pages/Home'\nexport const App = () => <Routes><Route path='/' element={<Home />} /><Route path='/cart' element={<Cart />} /></Routes>")
    put('src/pages/Home.tsx', "import { Card } from '../components/Card'\nexport function Home() { return <Card /> }")
    put('src/pages/Cart.tsx', "import { Card } from '../components/Card'\nexport function Cart() { const key = import.meta.env.VITE_KEY; return <div><Card /><Card /></div> }")
    put('src/components/Card.tsx', 'export function Card() {\n  return <button onClick={signOut}>Log out & <b>go</b></button>\n}')
  })
  it('writes facts, and leaves blanks for what it does not know', () => {
    const r = readmeText(root)
    expect(r).toContain('# Chai shop\n\n[Say in one sentence'); expect(r).toContain('pnpm install\npnpm dev'); expect(r).toContain('- `/cart`: [what people do here]'); expect(r).toContain('| `VITE_KEY` | yes |'); expect(r).toContain('Supabase (database and sign-in)')
    const n = agentNotes(root)
    expect(n).toContain('Made with React 19, Vite 6'); expect(n).toContain('- `src/components/Card.tsx`'); expect(n).toContain('run `pnpm build`')
    expect(saveNew(root, 'README.md', r)).toBeNull()
    expect(saveNew(root, 'README.md', 'other')).toContain('is there already')
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf8')).toBe(r)
  })
  it('picks things to try that fit the app', () => {
    const list = thingsToTry(root)
    expect(list.map((t) => t.id)).toContain('login-back'); expect(list.map((t) => t.id)).not.toContain('pay-ok')
    expect(checklistText(list, 'x', ['login-back'])).toContain('- [x] Sign out, then press the Back button.')
  })
  it('says where else a part shows, and puts it in the message for your AI', () => {
    const u = usesOf(root, 'src/components/Card.tsx:2:10')!
    expect(u).toMatchObject({ component: 'Card', pages: ['/', '/cart'] }); expect(u.places).toHaveLength(3)
    expect(usesLines(u)[0]).toBe('It shows on 2 pages: /, /cart. A change shows on all of them.')
    expect(usesLines(usesOf(root, 'src/pages/Cart.tsx:2:70')!)[0]).toBe('Only the page /cart uses it.')
    const c = fixContext(root, traceElement(root, 'src/components/Card.tsx:2:10'), { kind: 'a button', label: 'Log out', components: [] }, { problem: 'Make it red', wish: true, uses: usesLines(u) })
    expect(c.text).toMatch(/^What I want: Make it red/); expect(c.text).toContain('It shows on 2 pages'); expect(c.text).toContain('Do only this, with the smallest change'); expect(c.text).not.toContain('Problem')
  })
  it('makes one safe page', () => {
    put('src/bad.ts', "const key = 'sk-ant-abcdefghijklmnop1234'")
    const html = healthReport(root, new Date('2026-12-27T10:00:00Z'))
    expect(html).toContain('27 December 2026'); expect(html).toContain('A key or password is written in your code'); expect(html).toContain('Not checked yet')
    expect(html).not.toContain('sk-ant'); expect(html).not.toContain('<b>go</b>')
  })
})

describe('judging pages and forms', () => {
  const v = (x: Partial<Visit>): Visit => ({ path: '/cart', status: 200, lines: ['Cart', 'Total'], errors: [], failed: [], end: '/cart', links: [], pictures: [], ...x })
  it('pages', () => {
    expect(judgeVisit(v({}))).toEqual({ level: 'good', lines: ['It opens.'] })
    expect(judgeVisit(v({ end: '/login' })).lines).toEqual(['It sends people on to /login.'])
    expect(judgeVisit(v({ lines: [] })).level).toBe('bad')
    expect(judgeVisit(v({ lines: ['404 Not Found'] })).lines[0]).toBe('It says "404 Not Found".')
    expect(judgeVisit(v({ lines: ['Total: NaN'] })).level).toBe('bad')
    expect(judgeVisit(v({ lines: ['Loading...'] })).level).toBe('look')
    expect(judgeVisit(v({ failed: [{ method: 'GET', url: '/api/me', status: 401 }] })).level).toBe('look')
    expect(judgeVisit(v({ failed: [{ method: 'GET', url: '/api/x', status: 500 }] })).level).toBe('bad')
  })
  const f = (x: Partial<FormResult> = {}): FormResult => ({ sent: 0, blocked: false, errors: [], news: [], wide: false, cleared: false, ...x })
  it('forms', () => {
    expect(judgeForm({ normal: f({ sent: 1 }), empty: f({ blocked: true }), spaces: f({ news: ['Say your name'] }), twice: f({ sent: 1 }), fail: f(), long: f({ sent: 1 }) })).toEqual({ level: 'good', lines: ["It can't be sent empty.", 'Quotes, Hindi, smileys and long text are fine.', 'Pressed twice quickly, it is still sent once.', 'When the server fails, what people typed is still there.'] })
    const bad = judgeForm({ normal: f({ sent: 1 }), empty: f({ sent: 1 }), spaces: f({ sent: 1, field: 'Name' }), email: f({ sent: 1, field: 'Email' }), number: f({ sent: 1, field: 'How many' }), twice: f({ sent: 2 }), fail: f({ cleared: true }) })
    expect(bad.level).toBe('bad')
    expect(bad.lines).toEqual(['It can be sent with nothing filled in.', 'Pressed twice quickly, it is sent 2 times.', '"Email" takes "asha@", which is not an email address.', '"How many" takes -5.', 'When the server fails, what people typed is gone.'])
    expect(judgeForm({ normal: f({ sent: 1 }), empty: f({ blocked: true }), spaces: f({ sent: 1, field: 'Name' }) }).lines[0]).toBe('Only spaces count as filled in ("Name").')
  })
  it('Break check keeps parts inside a pop-up apart from the others', () => {
    const part = (x: Partial<PartResult>): PartResult => ({ file: 'a.tsx', loc: 'a.tsx:1:1', kind: 'a button', label: 'Yes', components: ['A'], nth: 0, disabled: false, calls: [], shows: ['Done'], hides: [], goes: [], other: [], errors: [], ...x })
    const page = (parts: PartResult[]): PageSnapshot => ({ path: '/', at: '', parts, text: ['Hello'], errors: [], skipped: 0 })
    const inside = { via: 'a button that says "Open"', viaLoc: 'a.tsx:9:1' }
    expect(comparePages(page([part({}), part({ ...inside, loc: 'a.tsx:2:1' })]), page([part({}), part({ ...inside, loc: 'a.tsx:2:1', shows: [] })]))).toMatchObject([{ level: 'broke', what: 'a button that says "Yes" (after you press a button that says "Open")' }])
    expect(comparePages(page([part({ ...inside })]), page([]))).toMatchObject([{ level: 'broke', lines: ['It no longer shows up.'] }])
  })
})
