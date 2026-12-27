import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchCheck, routePattern } from '../src/audit'
import { aboutFile, aboutText, filesNamed } from '../src/about'
import { appMap } from '../src/map'
import { explainPasted } from '../src/crash'
import { findTools, TOOLS } from '../src/finder'
import { hide, hiddenText, HIDDEN_FILE } from '../src/hidden'
import { leftovers } from '../src/leftovers'
import { moneyReport } from '../src/money'
import { near, packageCheck, packageName } from '../src/pkgcheck'
import { packageNews } from '../src/packages'
import { pagesOf, sourceFiles } from '../src/project'
import { safetyCheck, serverRoutes } from '../src/safety'
import { hasKey } from '../src/secrets'
import { settingsReport } from '../src/settings'
import { thingsToTry } from '../src/checklist'
import { todoHeadline, todoPrompt, todoText, whatNext } from '../src/todo'
import { saveNote } from '../src/notes'

let root: string
const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text) }
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-start-'))) })
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))
const said = (title: RegExp) => launchCheck(root).find((i) => title.test(i.title))?.places.map((p) => `${p.file}:${p.line}`)
const next = () => put('package.json', '{"dependencies":{"next":"15"}}')

// Every one of these was a wrong warning on a real public app.
describe('no false alarms', () => {
  it('names are not keys, keys are', () => {
    for (const code of ["const ACCESS_TOKEN = 'thisisjustarandomstring'", "export const AUTH_COOKIE = `bulletproof_react_app_token`", 'Authorization: `Bearer ${process.env.GITHUB_TOKEN}`', "AUTH0: 'auth0'", "token_name = 'auth_token_v2'"]) expect(hasKey(code), code).toBe(false)
    for (const code of ["password = 'hunter2'", "const apiKey = 'a8f5f167f44f4964e6c998dee827110c'", "const k = 'sk-proj-abcdefghijklmnop1234'"]) expect(hasKey(code), code).toBe(true)
  })
  it('localhost to fall back on is fine, as the only address it is not', () => {
    put('src/a.ts', "export const url = process.env.APP_URL ||\n  (process.env.V\n  ? `https://${process.env.V}`\n  : 'http://localhost:3000')")
    put('src/b.ts', "export const s = z.object({ APP_URL: z.string().optional().default('http://localhost:3000') })")
    expect(said(/only works on your computer/)).toBeUndefined()
    put('src/c.ts', "export const load = () => fetch('http://localhost:3000/api/orders')")
    put('src/d.ts', 'export const load = () => fetch(`http://localhost:${port}/api`)')
    expect(said(/only works on your computer/)).toEqual(['src/c.ts:1', 'src/d.ts:1'])
    put('server/app.js', "app.use(cors({ origin: 'http://localhost:5173' }))")
    expect(said(/only lets in your own computer/)).toEqual(['server/app.js:1'])
  })
  it('buttons that get their action from elsewhere', () => {
    put('src/A.tsx', "export const A = () => <><Drawer trigger={<Button>Open</Button>} /><Button component={RouterLink} to='/x'>New</Button><Button render={<Link href='/y' />}>Pro</Button><Button>Dead</Button></>")
    expect(launchCheck(root).find((i) => i.title === 'A button does nothing')!.places.map((p) => p.note)).toEqual(['Dead'])
  })
  it('messages printed only while you build', () => {
    put('src/A.ts', "if (import.meta.env.DEV) console.log('x')\nconsole.log('y')")
    put('scripts/seed.ts', "console.log('done')")
    expect(said(/Test messages/)).toEqual(['src/A.ts:2'])
  })
  it('a login check under another name, one step away, or only while building', () => {
    next()
    put('lib/me.ts', 'export async function getMe() { return (await auth()).user }')
    put('app/actions.ts', "'use server'\nimport { getMe } from '@/lib/me'\nfunction onlyHere() { if (process.env.NODE_ENV !== 'development') throw new Error('no') }\nexport async function one(id) { const me = await getMe(); await db.post.delete({ where: { id, by: me.id } }) }\nexport async function two() { onlyHere(); await db.post.deleteMany() }\nexport async function three() { ;(await cookies()).delete('x') }\nexport async function four(id) { await db.post.delete({ where: { id } }) }")
    const r = safetyCheck(root)
    expect(r.items.flatMap((i) => i.places.map((p) => p.note))).toEqual(['the server action "four"'])
    expect(r.doors[0]).toMatchObject({ what: 'the server action "four"', who: 'Anyone, and it changes data' })
    expect(r.doors.find((d) => /two/.test(d.what))!.who).toMatch(/Only you/)
  })
  it('Express: the address in full, and a guard with its own name', () => {
    put('backend/app.ts', "import express from 'express'\nimport orders from './orders'\nconst app = express()\napp.use('/orders', orders)")
    put('backend/orders.ts', "import express from 'express'\nconst router = express.Router()\nrouter.delete('/:id', ensureAuthenticated, (req, res) => db.orders.delete(req.params.id))\nrouter.delete('/all/:id', (req, res) => db.orders.delete(req.params.id))\nexport default router")
    expect(serverRoutes(root).map((r) => r.route)).toEqual(['/orders/:id', '/orders/all/:id'])
    expect(safetyCheck(root).items.flatMap((i) => i.places.map((p) => p.note))).toEqual(['DELETE /orders/all/:id'])
  })
  it('text on the page that is fixed in the code', () => {
    put('src/A.tsx', "const DARK = '#000'\nconst SCRIPT = `\\\n(function() { set('${DARK}') })()`\nexport const A = ({ html }) => <><script dangerouslySetInnerHTML={{ __html: SCRIPT }} /><div dangerouslySetInnerHTML={{ __html: html }} /></>")
    expect(safetyCheck(root).items.flatMap((i) => i.places)).toHaveLength(1)
  })
  it('settings your code can do without', () => {
    put('.env.example', 'REGION=\nMAIL_FROM=')
    put('src/a.ts', "export const demo = import.meta.env.VITE_DEMO === 'true'\nif (!import.meta.env.VITE_REDIS) stop()\nconst r = make(import.meta.env.VITE_REDIS)\nexport const need = make(import.meta.env.VITE_NEED)\nif (!import.meta.env.VITE_MUST) throw new Error('x')\nconst m = make(import.meta.env.VITE_MUST)")
    const by = Object.fromEntries(settingsReport(root).settings.map((s) => [s.name, s.optional]))
    expect(by).toEqual({ VITE_DEMO: true, VITE_REDIS: true, VITE_NEED: false, VITE_MUST: false, REGION: true, MAIL_FROM: true })
  })
  it('one call for each picked file is how it works', () => {
    put('src/a.ts', "const models = [{ id: 'a' }]\nexport const x = () => files.map((f) => fetch('/up', f))\nexport const y = () => models.map((m) => fetch('/m/' + m.id))\nexport const z = (ids) => ids.map((i) => fetch('/i/' + i))\nimport { streamText } from 'ai'")
    const r = moneyReport(root)
    expect(r.items.flatMap((i) => i.places.map((p) => p.line))).toEqual([4])
    expect(r.services[0].name).toBe('an AI service')
  })
  it('packages the lock file knows, and ones that others need', () => {
    put('package.json', '{"dependencies":{"@mui/material":"1","@emotion/react":"1","left":"1"}}')
    put('yarn.lock', 'lodash@^4:\n  version "4"\n')
    put('src/a.ts', "import _ from 'lodash'\nimport x from 'nope-nope'\nimport { B } from '@mui/material'")
    const n = packageNews(root)
    expect(n.missing.map((m) => [m.name, m.there])).toEqual([['lodash', true], ['nope-nope', false]])
    expect(n.unused).toEqual(['left'])
  })
  it('test helpers are not part of the app', () => {
    for (const f of ['src/testing/mocks/db.ts', 'src/SignIn.cy.tsx', 'src/routeTree.gen.ts', 'src/setup-tests.ts', 'src/App.tsx']) put(f, 'export {}')
    expect(sourceFiles(root)).toEqual(['src/App.tsx'])
  })
  it('a stripe in a picture name is not a shop', () => {
    put('src/A.tsx', "import { IconStripe } from './icon-stripe'\nexport const A = () => <IconStripe />")
    expect(thingsToTry(root).some((t) => t.group === 'Paying')).toBe(false)
  })
})

describe('finds the pages', () => {
  const pages = () => Object.fromEntries(pagesOf(root).pages.map((p) => [p.route, p.file]))
  it('of TanStack Router', () => {
    put('src/routes/__root.tsx', "export const Route = createRootRoute({ component: Root, notFoundComponent: Lost })")
    put('src/routes/_authenticated/route.tsx', "export const Route = createFileRoute('/_authenticated')({ component: Frame })")
    put('src/routes/_authenticated/index.tsx', "import { Home } from '@/features/home'\nexport const Route = createFileRoute('/_authenticated/')({ component: Home })")
    put('src/routes/_authenticated/users.$id.tsx', "export const Route = createFileRoute('/_authenticated/users/$id')({ component: User })\nfunction User() { return <Link to='/nowhere'>x</Link> }")
    put('src/routes/(auth)/sign-in.lazy.tsx', "export const Route = createLazyFileRoute('/(auth)/sign-in')({ component: SignIn })")
    put('src/features/home.tsx', 'export const Home = () => <Link to="/sign-in">in</Link>')
    expect(pages()).toEqual({ '/': 'src/features/home.tsx', '/users/:id': 'src/routes/_authenticated/users.$id.tsx', '/sign-in': 'src/routes/(auth)/sign-in.lazy.tsx' })
    expect(said(/doesn't exist/)).toEqual(['src/routes/_authenticated/users.$id.tsx:2'])
    expect(said(/page not found/)).toBeUndefined()
  })
  it('of React Router: paths in another file, lazy pages, the older style and its own list', () => {
    put('src/paths.ts', "export const paths = { home: { path: '/' }, app: { path: '/app' }, users: { path: 'users' } } as const")
    put('src/router.tsx', "import { paths } from './paths'\nexport const r = createBrowserRouter([{ path: paths.home.path, lazy: () => import('./Home').then(c) }, { path: paths.app.path, element: <Guard><Frame /></Guard>, children: [{ path: paths.users.path, lazy: () => import('./Users') }] }])")
    put('src/Home.tsx', 'export default 1'); put('src/Users.tsx', 'export default 1')
    expect(pages()).toEqual({ '/': 'src/Home.tsx', '/app': 'src/router.tsx', '/app/users': 'src/Users.tsx' })
    fs.rmSync(path.join(root, 'src/router.tsx'))
    put('src/Old.tsx', "import { Home } from './Home'\nexport const Old = () => <Switch><Route exact path='/signup'><Home /></Route><PrivateRoute path='/(public|mine)?'><Home /></PrivateRoute></Switch>")
    expect(pages()).toEqual({ '/signup': 'src/Home.tsx', '/(public|mine)?': 'src/Home.tsx' })
    expect(['/', '/mine', '/other'].map((p) => routePattern('/(public|mine)?').test(p))).toEqual([true, true, false])
    fs.rmSync(path.join(root, 'src'), { recursive: true })
    put('app/routes.ts', "import { index, route, prefix } from '@react-router/dev/routes'\nexport default [index('routes/home.tsx'), route('about', 'routes/about.tsx'), ...prefix('shop', [route(':id', 'routes/item.tsx')])]")
    for (const f of ['home', 'about', 'item']) put(`app/routes/${f}.tsx`, 'export default 1')
    expect(pages()).toEqual({ '/': 'app/routes/home.tsx', '/about': 'app/routes/about.tsx', '/shop/:id': 'app/routes/item.tsx' })
  })
  it('and says nothing about links when it can not read them all', () => {
    put('src/r.tsx', "export const r = createBrowserRouter([{ path: make('x'), element: <A /> }, { path: '/a', element: <A /> }])\nexport const A = () => <Link to='/b'>b</Link>")
    expect(said(/doesn't exist/)).toBeUndefined()
  })
  it('and what they reach: lazy files, and files a command starts', () => {
    put('package.json', '{"scripts":{"seed":"tsx tools/fill.ts"}}')
    put('src/App.tsx', "const C = lazy(() => import('./Chart'))\nexport default () => <C />")
    for (const f of ['src/Chart.tsx', 'tools/fill.ts', 'src/Old.tsx']) put(f, 'export default 1')
    expect(appMap(root).unused).toEqual(['src/Old.tsx'])
    expect(leftovers(root).files.map((f) => f.file)).toEqual(['src/Old.tsx'])
  })
})

describe('what should I do next', () => {
  const shop = () => {
    put('src/App.tsx', "export default () => <><button>Dead</button><a href='#'>Terms</a></>")
    put('src/pay.ts', "console.log('x')\nexport const key = 'sk-proj-abcdefghijklmnop1234'")
  }
  it('puts the worst first, and tells what was fixed', () => {
    shop()
    const a = whatNext(root)
    expect(a.top.map((t) => t.title)).toEqual(['A key or password is written in your code', 'A button does nothing', 'A link goes nowhere'])
    expect(a.rest.map((t) => t.title)).toEqual(['Test messages are still printed'])
    expect([a.fixed, a.total, todoHeadline(a)]).toEqual([[], 0, 'Do these three next'])
    expect(todoPrompt(a.top)).toMatch(/3 things.*one at a time[\s\S]*1\. A key[\s\S]*3\. A link/)
    // A line above it moves everything down. Nothing was fixed by that.
    put('src/App.tsx', '\n\n' + fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8'))
    expect(whatNext(root).fixed).toEqual([])
    put('src/pay.ts', "console.log('x')")
    const b = whatNext(root)
    expect([b.fixed, b.total, b.top[0].title]).toEqual([['A key or password is written in your code (src/pay.ts)'], 1, 'A button does nothing'])
    expect(todoText(root, b)).toContain('Fixed since last time: A key or password is written in your code (src/pay.ts).')
    expect(whatNext(root).total).toBe(1)
  })
  it('uses the checks from the browser until the code changes', () => {
    put('src/App.tsx', 'export default () => <p>Hi</p>')
    saveNote(root, 'pagechecks', { forms: { path: '/', at: new Date(Date.now() + 1000).toISOString(), findings: [{ level: 'bad', what: 'a form that says "Order"', lines: ['It says thank you after a failed order.'], loc: 'src/App.tsx:1:1' }] } })
    const a = whatNext(root)
    expect(a.top[0]).toMatchObject({ level: 'fix', title: 'A form that says "Order"', places: [{ file: 'src/App.tsx', line: 1 }] })
    expect(a.notLooked).not.toContain('Do the forms cope?')
    fs.utimesSync(path.join(root, 'src/App.tsx'), new Date(), new Date(Date.now() + 60_000))
    expect(whatNext(root).top).toEqual([])
    expect(whatNext(root).notLooked).toContain('Do the forms cope?')
  })
  it('asks for empty settings only where there is a .env file', () => {
    put('src/a.ts', 'export const k = make(import.meta.env.VITE_MAP_KEY)')
    expect(whatNext(root).top).toEqual([])
    put('.env.local', 'VITE_OTHER=1')
    const [t] = whatNext(root).top
    expect(t.title).toBe('A setting has no value yet')
    expect(t.prompt).toBeUndefined()
  })
  it('"Not a problem" hides one finding everywhere, and it can come back', () => {
    shop()
    whatNext(root)
    const item = launchCheck(root).find((i) => i.title === 'A button does nothing')!
    expect(hide(root, item.places[0].key!, `${item.title} (src/App.tsx, line 1)`)).toBe(true)
    expect(said(/button does nothing/)).toBeUndefined()
    const after = whatNext(root)
    expect([after.fixed, after.total]).toEqual([[], 0]) // hidden is not fixed
    expect(after.top.some((t) => /button/.test(t.title))).toBe(false)
    expect(hiddenText(root)).toContain('A button does nothing (src/App.tsx, line 1)')
    // Moved down a line, it is still the same one.
    put('src/App.tsx', '\n' + fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8'))
    expect(said(/button does nothing/)).toBeUndefined()
    expect(hide(root, item.places[0].key!, '', true)).toBe(true)
    expect(said(/button does nothing/)).toEqual(['src/App.tsx:2'])
    expect(hide(root, '../../etc', 'x')).toBe(false)
    put(HIDDEN_FILE, '{ broken')
    expect(hide(root, 'aaaaaaaaaa', 'x')).toBe(false)
    expect(fs.readFileSync(path.join(root, HIDDEN_FILE), 'utf8')).toBe('{ broken')
  })
})

describe('finds the right tool', () => {
  it('for ordinary words', () => {
    const first = (q: string) => findTools(q)[0]?.id
    expect(['my app is slow', 'share on whatsapp', 'is my database safe', 'undo', 'deploy failed on vercel', 'can I delete this file', 'unused code', 'what is an API', 'npm install', 'white screen'].map(first)).toEqual(['speed', 'share', 'safety', 'timeline', 'pasted', 'file', 'left', 'words', 'package', 'crash'])
    expect(findTools('pay button')).toEqual([])
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length)
  })
})

describe('what is this file', () => {
  it('says what it is for, who uses it, and if it can go', () => {
    put('src/App.tsx', "import { Cart } from './Cart'\nexport default () => <Cart />")
    put('src/Cart.tsx', "import { useCart } from './useCart'\nexport function Cart() { const c = useCart(); return <><h1>Your cart</h1><input /><button onClick={() => fetch('/api/pay', { method: 'POST' })}>Pay now</button></> }")
    put('src/useCart.ts', 'export const useCart = () => 1')
    put('src/Old.tsx', 'export const Old = () => <p>x</p>')
    const cart = aboutFile(root, 'Cart.tsx')!
    expect(cart).toMatchObject({ file: 'src/Cart.tsx', title: 'A part of the page', remove: 'No. Your app needs it.' })
    expect(cart.lines).toEqual(['Its heading says "Your cart".', 'You can press "Pay now".', 'It has 1 box to fill in.', expect.stringContaining('POST /api/pay'), 'Used by App.tsx.'])
    expect(aboutFile(root, 'useCart')!.title).toMatch(/hook/)
    expect(aboutFile(root, 'Old')!.remove).toMatch(/^Probably/)
    expect(aboutText(aboutFile(root, '`package.json`')!)).toMatch(/list of what your app is made of[\s\S]*delete it\? No/)
    expect(aboutFile(root, '.env.local')!.lines[0]).toMatch(/never put it on GitHub/)
    expect(aboutFile(root, 'nothing-like-this')).toBeNull()
    expect(filesNamed(root, '../../etc/passwd')).toEqual([])
  })
})

describe('explain an error', () => {
  const say = (log: string) => explainPasted(root, log)
  it('from a host: skips the noise, finds the file on another computer', () => {
    put('src/Pay.tsx', 'export const a = 1\nexport const b = order.totl')
    const c = say("\u001b[31mFailed to compile.\u001b[0m\n\n/vercel/path0/src/Pay.tsx:2:24\nType error: Property 'totl' does not exist on type 'Order'.\nError: Command \"npm run build\" exited with 1")
    expect(c).toMatchObject({ title: "A name doesn't fit", file: 'src/Pay.tsx', line: 2 })
    expect(c.prompt).toContain('totl')
    expect(say("src/Pay.tsx(2,24): error TS2339: Property 'totl' does not exist on type 'Order'.").line).toBe(2)
  })
  it.each([
    ['Error: listen EADDRINUSE: address already in use :::5173', /running already/], ['npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree', /don't fit together/], ['npm error Missing script: "dve"', /doesn't know that command/],
    ["npm error enoent ENOENT: no such file or directory, open '/home/me/package.json'", /wrong folder/], ["'vite' is not recognized as an internal or external command", /doesn't know "vite"/], ['sh: 1: next: not found', /doesn't know "next"/],
    ['new row violates row-level security policy for table "orders"', /database said no/], ['relation "public.orders" does not exist', /table is missing/], ['Error: supabaseUrl is required.', /key is missing/], ["Access to fetch at 'https://a.b' from origin 'http://localhost:5173' has been blocked by CORS policy", /doesn't let your page in/],
    ["You're importing a component that needs `useState`. This React Hook only works in a Client Component.", /runs in the browser/], ['ReferenceError: window is not defined', /ran on your server/], ['useSearchParams() should be wrapped in a suspense boundary at page "/shop"', /ahead of time/], ['error: failed to push some refs to github.com', /GitHub has something/],
    ["Cannot find module 'zustand'", /package is missing/], ["TypeError: Cannot read properties of undefined (reading 'name')", /isn't there yet/],
  ])('%s', (log, title) => { expect(say(log).title).toMatch(title) })
})

describe('is this package real', () => {
  const day = 86_400_000
  const npm = (o: { latest?: any; week?: number; created?: number }) => async (url: string) => {
    const body = /downloads/.test(url) ? (o.week === undefined ? null : { downloads: o.week }) : /latest$/.test(url) ? o.latest : { time: { created: new Date(Date.now() - (o.created ?? 999) * day).toISOString() } }
    return { ok: !!body, status: body ? 200 : 404, json: async () => body }
  }
  it('reads the name out of a command or an import', () => {
    expect(['npm i -D zustand@latest', "import x from '@scope/kit/deep'", 'React', 'pnpm add @a/b', "const y = require('fs-extra')", '../evil', ''].map(packageName)).toEqual(['zustand', '@scope/kit', 'react', '@a/b', 'fs-extra', null, null])
    expect([near('reactt', 'react'), near('raect', 'react'), near('react', 'react'), near('preact', 'react'), near('vue', 'react')]).toEqual([true, true, false, true, false])
  })
  it('made up, new, a trick, or fine', async () => {
    expect(await packageCheck('react-super-pay', npm({}))).toMatchObject({ level: 'bad', title: '"react-super-pay" does not exist' })
    expect(await packageCheck('some-new-thing', npm({ latest: {}, week: 12, created: 5.01 }))).toMatchObject({ level: 'bad', lines: expect.arrayContaining([expect.stringMatching(/only 5 days old/)]) })
    expect(await packageCheck('axois', npm({ latest: {}, week: 90 }))).toMatchObject({ level: 'bad', lines: expect.arrayContaining([expect.stringMatching(/Did you mean "axios"/)]) })
    expect(await packageCheck('preact', npm({ latest: { description: 'Fast' }, week: 5_000_000 }))).toMatchObject({ level: 'good', title: '"preact" is real and well used' })
    expect(await packageCheck('request', npm({ latest: { deprecated: 'yes' }, week: 9_000_000 }))).toMatchObject({ level: 'look' })
    expect(await packageCheck('x', async () => { throw new Error('offline') })).toMatchObject({ level: 'look', title: expect.stringMatching(/Couldn't ask/) })
  })
})
