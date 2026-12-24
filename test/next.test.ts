import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { wrapNextConfig, init } from '../src/init'
import { doctor } from '../src/doctor'
import { hostAllowed } from '../src/next-config'
import { tagNextFile, CLIENT_SCRIPT } from '../src/next-tag'
import { traceElement, tourLine } from '../src/trace'
import { riskChecks } from '../src/explain'
import { shortFile } from '../src/loc'

const project = (files: Record<string, string>) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-next-')))
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}
/** Location of the first `text` in a file, the way the tags write it. */
const at = (dir: string, file: string, text: string) => {
  const lines = fs.readFileSync(path.join(dir, file), 'utf8').split('\n')
  const line = lines.findIndex((l) => l.includes(text))
  return `${file}:${line + 1}:${lines[line].indexOf(text) + 1}`
}
const steps = (dir: string, file: string, text: string, form?: string) => traceElement(dir, at(dir, file, text), form)!.handlers.flatMap((h) => [h.event, ...h.steps.map((s) => s.text)])

// What people really install: the built CommonJS entry.
const withWhatsThis = createRequire(import.meta.url)('../dist/next.cjs')
const DEV = 'phase-development-server'

describe('withWhatsThis()', () => {
  afterEach(() => { vi.unstubAllEnvs() })
  const root = project({ 'package.json': '{}', 'node_modules/next/package.json': '{"version":"16.5.3"}' })

  it('hands your own config back untouched outside next dev', async () => {
    const own = { reactStrictMode: true, webpack: (c: any) => c }
    for (const phase of ['phase-production-build', 'phase-production-server', 'phase-export']) expect(await withWhatsThis(own)(phase, {})).toBe(own)
    const result = { a: 1 }
    expect(await withWhatsThis(async () => result)('phase-production-build', {})).toBe(result)
  })

  it('keeps your rules, rewrites and webpack changes in next dev', async () => {
    const mine = { loaders: ['mine'] }
    const config = await withWhatsThis({
      turbopack: { root: '/x', rules: { '*.tsx': mine, '*.svg': mine } },
      rewrites: async () => [{ source: '/a', destination: '/b' }],
      webpack: (c: any) => ({ ...c, mine: true }),
      experimental: { other: 1 },
    }, { root })(DEV, {})
    expect(config.turbopack.root).toBe('/x')
    expect(config.turbopack.rules['*.svg']).toBe(mine)
    expect(config.turbopack.rules['*.tsx']).toEqual([{ condition: { not: 'foreign' }, loaders: [{ loader: 'whats-this/next-loader', options: { root, components: true } }] }, mine])
    expect(config.turbopack.rules['*.js'].loaders[0].loader).toBe('whats-this/next-loader')
    expect(config.experimental.other).toBe(1)
    const rewrites = await config.rewrites()
    expect(rewrites.afterFiles).toEqual([{ source: '/a', destination: '/b' }])
    expect(rewrites.beforeFiles).toHaveLength(1)
    expect(rewrites.beforeFiles[0].destination).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/_next\/static\/__whatsthis\/:path\*$/)
    const webpack = config.webpack({ module: { rules: [] } }, { dev: true })
    expect(webpack.mine).toBe(true)
    expect(fs.existsSync(webpack.module.rules[0].use[0].loader)).toBe(true)
  })

  it('uses the settings each Next.js version understands', async () => {
    const forVersion = async (version: string) => withWhatsThis({}, { root: project({ 'package.json': '{}', 'node_modules/next/package.json': JSON.stringify({ version }) }) })(DEV, {})
    expect((await forVersion('15.5.31')).turbopack.rules['*.tsx']).not.toHaveProperty('condition')
    const early15 = await forVersion('15.1.0')
    expect(early15.turbopack).toBeUndefined()
    expect(early15.experimental.turbo.rules['*.tsx'].loaders).toHaveLength(1)
    const v14 = await forVersion('14.2.30')
    expect(v14.turbopack).toBeUndefined()
    expect(v14.experimental.turbo).toBeUndefined()
  })

  it('does not hide the message Next.js 16 gives when webpack settings would be ignored', async () => {
    vi.stubEnv('TURBOPACK', 'auto')
    const config = await withWhatsThis({ webpack: (c: any) => c }, { root })(DEV, {})
    expect(config.turbopack).toBeUndefined()
  })

  it('its small server only answers the Next.js dev server', async () => {
    const config = await withWhatsThis({}, { root })(DEV, {})
    const target = new URL((await config.rewrites()).beforeFiles[0].destination.replace(':path*', 'config'))
    const status = (headers: Record<string, string>) => new Promise<number>((resolve) => http.get(target, { headers }, (r) => { r.resume(); resolve(r.statusCode!) }))
    const ok = { 'x-whats-this': '1', 'x-forwarded-host': 'localhost:3000' }
    expect(await status(ok)).toBe(200)
    expect(await status({ ...ok, host: 'evil.example' })).toBe(403)
    expect(await status({ ...ok, 'x-forwarded-host': 'evil.example' })).toBe(403)
    expect(await status({ 'x-whats-this': '1' })).toBe(403)
    expect(await status({ 'x-forwarded-host': 'localhost:3000' })).toBe(403)
  })

  it('knows which names are your own machine', () => {
    for (const h of ['localhost:3000', 'app.localhost', '127.0.0.1:3000', '[::1]:3000', '192.168.1.5:3000']) expect(hostAllowed(h), h).toBe(true)
    for (const h of ['', undefined, 'evil.example', 'localhost.evil.example', '127.0.0.1.evil.example']) expect(hostAllowed(h), String(h)).toBe(false)
    expect(hostAllowed('me.tunnel.dev', ['*.tunnel.dev'])).toBe(true)
    expect(hostAllowed('tunnel.dev.evil.example', ['*.tunnel.dev', 'tunnel.dev'])).toBe(false)
  })
})

describe('what is added to each file', () => {
  const tag = (code: string, file: string) => tagNextFile(code, `/app/${file}`, { root: '/app' })
  it('tags .js files and puts the overlay at the end of <body>', () => {
    const out = tag('export default function L({ children }) { return <html><body className="x">{children}</body></html> }', 'app/layout.js')!.code
    expect(out).toContain('<body data-wt-loc="app/layout.js:1:56" className="x">')
    expect(out).toContain(`{children}<script type="module" async src="${CLIENT_SCRIPT}"></script></body>`)
  })
  it('loads the overlay from Pages Router pages, but not from their API files', () => {
    expect(tag('export default () => <p/>', 'pages/index.tsx')!.code).toContain("document.createElement('script')")
    expect(tag('export default () => <p/>', 'src/pages/a/b.jsx')!.code).toContain("document.createElement('script')")
    expect(tag('export default (req, res) => res.end()', 'pages/api/x.js')).toBeNull()
    expect(tag('export const a = 1', 'lib/a.js')).toBeNull()
    expect(tag('export default () => <p/>', 'node_modules/x/pages/index.js')?.code ?? '').not.toContain('data-wt-loc')
  })
  it('ignores packages on Windows too', () => {
    expect(tagNextFile('export default () => <p/>', 'D:\\shop\\node_modules\\x\\a.jsx', { root: 'D:\\shop' })?.code ?? '').not.toContain('data-wt-loc')
  })
})

describe('following code onto the server', () => {
  const dir = project({
    'app/actions.ts': [
      "'use server'",
      "import { redirect } from 'next/navigation'",
      "import { saveNote } from '@/lib/notes'",
      'export async function add(id: string, data: FormData) { await saveNote(data); redirect("/notes") }',
      'export async function wipe() { await sql`DELETE FROM notes` }',
      'export async function safeWipe() { const user = await auth(); await prisma.note.deleteMany({}) }',
    ].join('\n'),
    'lib/notes.ts': 'export async function saveNote(d: any) { await db.insert(notes).values(d); await resend.emails.send({}) }',
    'app/page.tsx': [
      "import Link from 'next/link'",
      "import { add, wipe, safeWipe } from './actions'",
      'export default function Page({ item }) {',
      '  const addThis = add.bind(null, item.id)',
      '  async function local() { "use server"; await prisma.view.create({}) }',
      '  return <main>',
      '    <form id="bound" action={addThis}><button>Go</button></form>',
      '    <form id="inline" action={add.bind(null, 1)} />',
      '    <form id="local" action={local}><button disabled={busy}>Go</button></form>',
      '    <form id="wipe" action={wipe}><button className="wipe">Go</button><button formAction={safeWipe}>Safe</button></form>',
      '    <Link href={item.url}><img className="pic" /></Link>',
      '    <Link className="dyn" href={`/notes/${item.id}`}>Open</Link>',
      '  </main>',
      '}',
    ].join('\n'),
    'components/Form.tsx': [
      "'use client'",
      "import { useActionState } from 'react'",
      "import { useRouter } from 'next/navigation'",
      "import { add } from '@/app/actions'",
      'export function Form() {',
      '  const [state, formAction, pending] = useActionState(add, null)',
      '  const router = useRouter()',
      '  return <form action={formAction}>',
      "    <button type=\"button\" className=\"back\" onClick={() => { fetch('/api/notes/12', { method: 'DELETE' }); router.back() }} />",
      "    <button type=\"button\" className=\"all\" onClick={() => fetch(`/api/files/${a}/${b}`)} />",
      "    <button type=\"button\" className=\"none\" onClick={() => fetch('/api/missing')} />",
      '  </form>',
      '}',
    ].join('\n'),
    'components/Submit.tsx': 'export const Submit = () => <button>Send</button>',
    'app/(shop)/api/notes/[id]/route.ts': "export async function GET() {}\nexport async function DELETE() { await pool.query('delete from notes where id = $1') }",
    'app/api/files/[...path]/route.ts': 'export const GET = async () => { await fetch("https://files.example/x") }',
  })

  it('follows bound actions, helpers in other files, emails and redirects', () => {
    const expected = [
      'When you submit it', `Your app sends what's in it to your server, which runs "add".`,
      'It runs "saveNote" from another file (notes.ts).',
      'Your server adds a new row to the "notes" table in your database.',
      'Your server sends an email.',
      'Your server takes you to another page: /notes',
    ]
    expect(steps(dir, 'app/page.tsx', '<form id="bound"')).toEqual(expected)
    expect(steps(dir, 'app/page.tsx', '<form id="inline"')).toEqual(expected)
    expect(steps(dir, 'components/Form.tsx', '<form')).toEqual(expected)
  })
  it('understands "use server" inside a function, and formAction on one button', () => {
    expect(steps(dir, 'app/page.tsx', '<form id="local"')).toContain('Your server adds a new row to the "view" table in your database.')
    expect(steps(dir, 'app/page.tsx', '<button formAction')).toEqual(['When you click it', `Your app sends what's in it to your server, which runs "safeWipe".`, 'Your server deletes rows from the "note" table in your database.'])
  })
  it('explains a submit button from another file through the form around it', () => {
    const form = at(dir, 'app/page.tsx', '<form id="wipe"')
    expect(steps(dir, 'components/Submit.tsx', '<button', form)[0]).toBe('When you click it, it sends the form')
    expect(tourLine(dir, at(dir, 'components/Submit.tsx', '<button'), form)).toBe('When you click it, it sends the form and your server deletes rows from the "notes" table in your database.')
    expect(steps(dir, 'components/Submit.tsx', '<button')).toEqual([])
    expect(steps(dir, 'components/Submit.tsx', '<button', '../../etc/passwd:1:1')).toEqual([])
  })
  it('finds the route file for an address, with groups, [id] and [...path]', () => {
    expect(steps(dir, 'components/Form.tsx', '<button type="button" className="back"')).toEqual([
      'When you click it', 'Your app runs a few lines written right on it.',
      'It sends data to a server: DELETE /api/notes/12',
      'Your server answers that with the code in app/(shop)/api/notes/[id]/route.ts.',
      'Your server deletes rows from the "notes" table in your database.',
      'It takes you back to the page before.',
    ])
    expect(steps(dir, 'components/Form.tsx', '<button type="button" className="all"')).toEqual(expect.arrayContaining(['Your server asks another server for data: GET https://files.example/x']))
    expect(steps(dir, 'components/Form.tsx', '<button type="button" className="none"')).toHaveLength(3)
  })
  it('reads links with addresses worked out in the code, and things inside links', () => {
    expect(steps(dir, 'app/page.tsx', '<Link className="dyn"')).toEqual(['When you click it', 'It takes you to another page: /notes/…'])
    expect(steps(dir, 'app/page.tsx', '<img')).toEqual(['When you click it', 'It takes you to another page.'])
  })
  it('warns about deletes with no login check, and only then', () => {
    const risks = (text: string) => riskChecks(dir, traceElement(dir, at(dir, 'app/page.tsx', text))!).join('\n')
    expect(risks('<button className="wipe"')).toContain('found no login check')
    expect(risks('<button formAction')).not.toContain('found no login check')
    expect(risks('<form id="bound"')).not.toContain('found no login check')
    expect(risks('<form id="wipe"')).toContain('replaced by an error screen')
    expect(risks('<form id="wipe"')).toContain('You can tap it again')
    expect(risks('<form id="local"')).not.toContain('You can tap it again')
  })
  it('keeps the folder in the name of files that are all called page.tsx', () => {
    expect(shortFile('app/cart/page.tsx')).toBe('app/cart/page.tsx')
    expect(shortFile('components/ProductCard.tsx')).toBe('ProductCard.tsx')
  })
})

describe('init and doctor in a Next.js project', () => {
  const ts = "import type { NextConfig } from 'next'\n\nconst nextConfig: NextConfig = {}\n\nexport default nextConfig\n"
  it('wraps every usual way to write next.config', () => {
    expect(wrapNextConfig(ts)).toBe("import type { NextConfig } from 'next'\nimport withWhatsThis from 'whats-this/next'\n\nconst nextConfig: NextConfig = {}\n\nexport default withWhatsThis(nextConfig)\n")
    expect(wrapNextConfig("// @ts-check\n/** @type {X} */\nconst c = {}\nmodule.exports = c\n", 'local')).toBe("// @ts-check\nconst withWhatsThis = require('whats-this/next')\n/** @type {X} */\nconst c = {}\nmodule.exports = withWhatsThis(c, { explain: { mode: 'local' } })\n")
    expect(wrapNextConfig("module.exports = { a: 1 }\nmodule.exports = withX(module.exports)\n")).toContain('module.exports = withWhatsThis(withX(module.exports))')
    expect(wrapNextConfig('export default ({ a: 1 })')).toContain('export default withWhatsThis(({ a: 1 }))')
    expect(wrapNextConfig('export default async (phase) => ({})')).toContain('withWhatsThis(async (phase) => ({}))')
    expect(wrapNextConfig('const a = {}; export { a as default }')).toBeNull()
    expect(wrapNextConfig('export default {')).toBeNull()
  })
  it('sets up a project once, even when it has a vite.config for its tests', () => {
    const dir = project({ 'package.json': JSON.stringify({ dependencies: { next: '16.5.3' } }), 'next.config.ts': ts, 'vite.config.ts': 'export default { plugins: [] }' })
    const r = init({ cwd: dir, version: '0.1.0' })
    expect(r.changed).toEqual(['next.config.ts', 'package.json'])
    // next start reads next.config too, so it has to be there on a live server.
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).dependencies['whats-this']).toBe('^0.1.0')
    expect(init({ cwd: dir }).messages[0]).toBe('WhatsThis is already in next.config.ts.')
    expect(fs.readFileSync(path.join(dir, 'vite.config.ts'), 'utf8')).toBe('export default { plugins: [] }')
  })
  it('makes a config when there is none, and says what to add when it cannot', () => {
    const none = project({ 'package.json': JSON.stringify({ dependencies: { next: '16.5.3' } }) })
    expect(init({ cwd: none }).messages[0]).toBe('Made next.config.mjs with WhatsThis in it.')
    expect(fs.readFileSync(path.join(none, 'next.config.mjs'), 'utf8')).toContain('export default withWhatsThis(nextConfig)')
    const odd = project({ 'package.json': JSON.stringify({ dependencies: { next: '16.5.3' } }), 'next.config.mjs': 'const a = {}; export { a as default }' })
    expect(init({ cwd: odd }).messages.join('\n')).toContain('export default withWhatsThis(nextConfig)')
  })
  it('doctor checks the version, the config and Next.js 14 with --turbo', async () => {
    const texts = async (files: Record<string, string>) => (await doctor(project(files), { OLLAMA_HOST: 'http://127.0.0.1:9' })).map((c) => `${c.status}: ${c.text}`)
    const good = await texts({ 'package.json': JSON.stringify({ dependencies: { next: '^16.5.3', react: '^19.0.0' } }), 'next.config.ts': wrapNextConfig(ts)! })
    expect(good).toContain('good: WhatsThis is added to next.config.ts.')
    expect(good).toContain('good: Next.js 16.5.3 is supported.')
    expect(good.some((l) => l.includes('Vite'))).toBe(false)
    const bad = await texts({ 'package.json': JSON.stringify({ scripts: { dev: 'next dev --turbo' }, dependencies: { next: '14.2.30' } }), 'next.config.js': 'module.exports = {}' })
    expect(bad).toContain("bad: WhatsThis isn't in next.config.js yet. Run: npx whats-this init")
    expect(bad.some((l) => l.startsWith("bad: Next.js 14 with --turbo doesn't work"))).toBe(true)
    expect(await texts({ 'package.json': JSON.stringify({ dependencies: { next: '13.4.0' } }) })).toContain('bad: Next.js 13.4.0 is too old. WhatsThis works with version 14 and newer.')
  })
})
