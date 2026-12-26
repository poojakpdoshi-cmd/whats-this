import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchCheck, routePattern } from '../src/audit'
import { appMap, mapMarkdown } from '../src/map'
import { whereIs } from '../src/search'
import { describeEdit, describeFile } from '../src/changes'
import { applyEdit, editable } from '../src/edit'
import { History, readLastEdit } from '../src/history'
import { explainCrash, explainMessage, projectFile } from '../src/crash'
import { traceElement } from '../src/trace'
import { judge, type Try } from '../src/whatif'
import { emptied } from '../src/check'
import { contrast } from '../src/access'
import { originalPlace, parseStack } from '../src/crashwatch'
import { translate } from '../src/i18n'
import { LOOKS, setLook } from '../src/tools'
import { dataReport, dataText } from '../src/privacy'
import { packageNews } from '../src/packages'
import { pagesOf } from '../src/project'
import { tagJsx } from '../src/tag'

let root: string
const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text) }
const get = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-tools-'))) })
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))
const locOf = (file: string, bit: string) => { const t = get(file); const i = t.indexOf(bit); const before = t.slice(0, i).split('\n'); return `${file}:${before.length}:${before.at(-1)!.length + 1}` }
const titles = () => launchCheck(root).map((i) => i.title)

describe('launch check', () => {
  it('finds keys, local addresses, private logs and filler, each with its line', () => {
    put('src/App.tsx', "const key = 'sk-ant-abcdefghijklmnop1234'\nexport function App() {\n  const password = ''\n  console.log(password)\n  console.log('hi password')\n  fetch('http://localhost:3000/api')\n  return <p>Your Company Name</p>\n}\n")
    const items = launchCheck(root)
    const at = (t: string) => items.find((i) => i.title === t)?.places.map((p) => p.line)
    expect(at('A key or password is written in your code')).toEqual([1])
    expect(at('Private data is printed in the browser')).toEqual([4])
    expect(at('Test messages are still printed')).toEqual([5])
    expect(at('An address only works on your computer')).toEqual([6])
    expect(at('Filler text is still on the page')).toEqual([7])
    expect(JSON.stringify(items)).not.toContain('sk-ant') // the key itself is never repeated
  })
  it('is quiet about code that is fine', () => {
    put('src/App.tsx', [
      "import { Link } from 'react-router-dom'",
      "const labels = { password: 'Password', token: 'Your token' }",
      'export function App({ open }) {',
      '  return <form onSubmit={send}><DialogTrigger asChild><button>Open</button></DialogTrigger><button>Send</button>',
      '    <button {...rest}>Any</button><button type="button" onClick={open}>Go</button><label><button>x</button></label>',
      '    <input placeholder="Your name here" /></form>',
      '}',
    ].join('\n'))
    expect(titles()).toEqual([])
  })
  it('finds links to pages that do not exist, in Next.js and in React Router', () => {
    put('package.json', '{"dependencies":{"next":"16"}}')
    put('app/page.tsx', 'export default function Home() { return <main><a href="/about">a</a><a href="/shop/5">b</a><a href="/nope">c</a><a href="/logo.png">d</a><a href="https://x.com">e</a><a href="#end">f</a></main> }')
    put('app/(site)/about/page.tsx', 'export default function About() { return <p>hi</p> }')
    put('app/shop/[id]/page.tsx', 'export default function Shop() { return <p id="end">hi</p> }')
    put('public/logo.png', 'x')
    const bad = launchCheck(root).find((i) => i.title === "A link opens a page that doesn't exist")
    expect(bad?.places.map((p) => p.note)).toEqual(['/nope'])
    fs.rmSync(path.join(root, 'app'), { recursive: true }); fs.rmSync(path.join(root, 'package.json'))
    put('src/App.tsx', "import Cart from './Cart'\nexport const App = () => <Routes><Route path='/' element={<Home />} /><Route path='/user' element={<User />}><Route path=':id' element={<Cart />} /></Route><Route path='*' element={<Lost />} /></Routes>")
    put('src/Cart.tsx', "export default function Cart() { return <p><Link to='/user/7'>a</Link><Link to='/carts'>b</Link></p> }")
    expect(pagesOf(root).pages).toEqual([{ route: '/', file: 'src/App.tsx' }, { route: '/*', file: 'src/App.tsx' }, { route: '/user', file: 'src/App.tsx' }, { route: '/user/:id', file: 'src/Cart.tsx' }])
    expect(launchCheck(root).find((i) => /page that doesn't exist/.test(i.title))?.places.map((p) => p.note)).toEqual(['/carts'])
  })
  it('knows route patterns', () => {
    for (const [r, yes, no] of [['/a/[id]', '/a/1', '/a'], ['/d/[...x]', '/d/1/2', '/d'], ['/d/[[...x]]', '/d', '/e'], ['/u/:id', '/u/3', '/u/3/4'], ['/f/*', '/f/a/b', '/g']]) { expect(routePattern(r).test(yes), r).toBe(true); expect(routePattern(r).test(no), r).toBe(false) }
    expect(routePattern('/*').test('/anything')).toBe(false)
  })
  it('warns about a secrets file git does not ignore, without reading it out', () => {
    put('.env', 'STRIPE_SECRET_KEY=sk_live_abc123456789\n')
    expect(titles()).toContain('Your secrets file could be shared by accident')
    expect(JSON.stringify(launchCheck(root))).not.toContain('sk_live')
    put('.gitignore', 'node_modules\n.env\n')
    expect(titles()).toEqual([])
  })
})

describe('map and search', () => {
  it('lists pages with their parts, calls and data', () => {
    const map = appMap(path.resolve('test/fixtures/shop'))
    expect(map.pages.map((p) => p.route)).toEqual(['/', '/cart'])
    expect(map.pages[0].calls).toEqual([{ text: 'POST /api/signup', file: 'src/components/SignupDialog.tsx' }])
    expect(map.pages[0].parts).toEqual(['ProductCard', 'SignupDialog'])
    expect(map.pages[1].calls).toEqual([])
    expect(map.shared).toContain('src/context/CartContext.tsx')
    expect(mapMarkdown(map, 'shop')).toContain('## /cart')
  })
  it('finds things by ordinary words, other words for them, and a little Hinglish', () => {
    const demo = path.resolve('demo')
    expect(whereIs(demo, 'where is the pay button')[0].what).toContain('Place order')
    expect(whereIs(demo, 'order hatao')[0].what).toContain('Delete all orders')
    expect(whereIs(demo, 'where is the total worked out?').some((h) => h.what.includes('cartTotal'))).toBe(true)
    expect(whereIs(demo, 'zebra')).toEqual([])
    expect(whereIs(demo, '')).toEqual([])
  })
})

describe('what the last edit changed', () => {
  const change = (before: string, after: string, file = 'src/A.tsx') => describeFile(root, { file, before, after })
  it('names words, buttons, server calls and packages', () => {
    const n = change(
      "export function A() { return <main><h1>Hi</h1><button onClick={go}>Buy</button></main> }",
      "import dayjs from 'dayjs'\nexport function A() { fetch('/api/x', { method: 'POST' }); return <main><h1>Hello</h1><button onClick={go}>Order</button><a href='/b'>More</a></main> }")
    expect(n.lines).toContain('The words "Hi" are now "Hello".')
    expect(n.lines).toContain('The words on the button changed: "Buy" is now "Order".')
    expect(n.lines).toContain('It adds a link that says "More".')
    expect(n.lines).toContain('It now talks to a server: POST /api/x.')
    expect(n.lines).toContain('It uses code from "dayjs".')
    expect(n.warn).toEqual([])
  })
  it('tells looks from work, and comments from code', () => {
    expect(change('export const A = () => <p className="a">x</p>', 'export const A = () => <p className="b">x</p>').lines).toEqual(['It changes how the A part looks.'])
    expect(change('const a = 1', '// new\nconst a  =  1').lines).toEqual(['Only comments or spacing changed. It works the same.'])
    expect(change('export function sum(a) { return a }', 'export function sum(a) { return a * 2 }', 'src/s.ts').lines).toEqual(['It changes how "sum" works.'])
    expect(change('a{}', 'b{}', 'src/a.css').lines[0]).toContain('how things look')
    expect(change('x', '').lines).toEqual(['This file was deleted.'])
  })
  it('warns when a server call goes away, and when a field is renamed in one file only', () => {
    expect(change("export function f() { fetch('/api/x', { method: 'POST' }) }", 'export function f() {}').warn).toEqual(['It no longer talks to your server here: POST /api/x.'])
    // The demo's own mistake: qty became quantity in cart.ts only.
    fs.cpSync('demo/src', path.join(root, 'src'), { recursive: true })
    const before = get('src/cart.ts')
    const after = before.replace('item.price * item.qty', 'item.price * item.quantity').replace('...pick, qty: 1', '...pick, quantity: 1')
    put('src/cart.ts', after)
    const s = describeEdit(root, [{ file: 'src/cart.ts', before, after }])
    expect(s.files[0].warn[0]).toBe('It now uses the name "quantity" where it used "qty", but App.tsx still uses "qty". If they mean the same thing, values can get lost.')
    expect(s.headline).toBe('The last edit changed cart.ts, and one thing is worth a look')
  })
  it('reads the last edit from another program without touching the history', () => {
    put('src/a.ts', 'a')
    const h = new History(root)
    put('src/a.ts', 'bb'); h.scan()
    const index = get('node_modules/.cache/whats-this/history/index.json')
    expect(readLastEdit(root)).toEqual([{ file: 'src/a.ts', before: 'a', after: 'bb' }])
    expect(get('node_modules/.cache/whats-this/history/index.json')).toBe(index)
    expect(readLastEdit(path.join(root, 'src'))).toBeNull()
  })
})

describe('packages', () => {
  it('finds ones that are not listed, and ones nothing uses', () => {
    put('package.json', JSON.stringify({ dependencies: { react: '1', dayjs: '1', leftpad: '1', 'my-font': '1', '@scope/a': '1' }, devDependencies: { vite: '1' } }))
    put('tsconfig.json', '{ "compilerOptions": { "paths": { "@/*": ["./src/*"], "lib/*": ["./src/lib/*"] } } }')
    put('node_modules/lucky/index.js', '')
    put('src/a.tsx', "import fs from 'node:fs'\nimport path from 'path'\nimport { x } from '@/b'\nimport y from 'lib/z'\nimport d from 'dayjs/plugin/utc'\nimport q from '@scope/a/sub'\nimport type { T } from 'only-types'\nimport made from 'react-magic-pay'\nimport l from 'lucky'\nconst m = import('./c')\n")
    put('src/a.css', '@import "my-font/index.css";')
    expect(packageNews(root)).toEqual({ missing: [{ name: 'react-magic-pay', file: 'src/a.tsx', line: 8, there: false }, { name: 'lucky', file: 'src/a.tsx', line: 9, there: true }], unused: ['leftpad'] })
    expect(titles()).toEqual(['A package is used but not in your project', 'A package works only by luck', 'A package may not be used'])
    fs.rmSync(path.join(root, 'package.json'))
    expect(packageNews(root)).toEqual({ missing: [], unused: [] })
  })
})

describe('personal data', () => {
  it('lists what is asked, kept and shared', () => {
    put('src/A.tsx', "import Stripe from 'stripe'\nexport function A() {\n  localStorage.setItem('password', p)\n  fetch('https://api.other.com/x')\n  return <form><input type=\"email\" /><input placeholder=\"Phone number\" /><input type=\"search\" name=\"name\" /><input type=\"file\" /></form>\n}")
    const r = dataReport(root)
    expect(r.asks.map((a) => a.what)).toEqual(['Email address', 'Phone number', 'Files or photos'])
    expect(r.keeps.map((a) => a.what)).toEqual([`"password" in the person's own browser`])
    expect(r.shares.map((a) => a.what)).toEqual(['Stripe (payments): card details and what people buy', 'api.other.com (called from your code)'])
    expect(r.look[0]).toContain('should never be kept there')
    expect(r.look[1]).toContain('no privacy page')
    put('src/Privacy.tsx', 'export const Privacy = () => <p>x</p>')
    expect(dataReport(root).look).toHaveLength(1)
    expect(dataText(r)).toContain('## What it asks for')
  })
})

describe('edit in place', () => {
  const file = 'src/App.tsx'
  let h: History
  const start = (code: string) => { put(file, code); put('package.json', '{"dependencies":{"tailwindcss":"4"}}'); h = new History(root) }
  const edit = (bit: string, ask: object, shown = '') => applyEdit(root, h, { loc: locOf(file, bit), shown, ...ask })

  it('changes words and classes, as an edit of its own that Undo takes back', () => {
    const code = 'export const A = () => (\n  <h1 className="big">\n    Hello there\n  </h1>\n)\n'
    start(code)
    expect(editable(root, locOf(file, '<h1'))).toEqual({ text: 'Hello there', classes: 'big', tailwind: true })
    expect(edit('<h1', { wasText: 'Hello there', text: 'Bye', wasClasses: 'big', classes: 'big md:p-2' })).toMatchObject({ ok: true, file, line: 2 })
    expect(get(file)).toBe('export const A = () => (\n  <h1 className="big md:p-2">\n    Bye\n  </h1>\n)\n')
    expect(h.undo().ok).toBe(true)
    expect(get(file)).toBe(code)
  })
  it('writes signs that would be code as plain words', () => {
    start('export const A = () => <p>Hi</p>')
    expect(edit('<p>', { wasText: 'Hi', text: '</p>{evil()}<script> & "more"' }).ok).toBe(true)
    expect(get(file)).toBe('export const A = () => <p>{"</p>{evil()}<script> & \\"more\\""}</p>')
  })
  it('picks the words that are showing, and other kinds of words', () => {
    start("export const A = ({ on }) => <div><button>{on ? 'Stop' : 'Start'}</button><input placeholder=\"Name\" /><p>{on} x {on} y</p><b>{on}</b></div>")
    expect(edit('<button', { wasText: 'Start', text: 'Begin' }, 'Start').ok).toBe(true)
    expect(edit('<input', { wasText: 'Name', text: 'Your "name"' }, 'Name').ok).toBe(true)
    expect(get(file)).toContain(`{on ? 'Stop' : "Begin"}`)
    expect(get(file)).toContain('placeholder={"Your \\"name\\""}')
    expect(editable(root, locOf(file, '<p>')).why).toContain('put together from several pieces')
    expect(editable(root, locOf(file, '<b>')).why).toContain('come from your data')
  })
  it('refuses anything unsafe or out of date, and then writes nothing', () => {
    const code = 'export const A = () => <p className="a">Hi</p>'
    start(code)
    for (const ask of [{ wasText: 'Old', text: 'New' }, { wasText: 'Hi', text: '  ' }, { wasClasses: 'a', classes: 'a" onClick="x' }, { wasClasses: 'a', classes: 'a{b}' }, { wasClasses: 'zzz', classes: 'b' }, {}]) expect(edit('<p', ask).ok, JSON.stringify(ask)).toBe(false)
    expect(applyEdit(root, null, { loc: locOf(file, '<p'), wasText: 'Hi', text: 'New' }).ok).toBe(false)
    for (const loc of ['../x.tsx:1:1', '/etc/x.tsx:1:1', 'node_modules/a/b.tsx:1:1', `${file}:9:9`]) expect(applyEdit(root, h, { loc, wasText: 'Hi', text: 'New' }).ok, loc).toBe(false)
    expect(get(file)).toBe(code)
  })
  it('never writes through a link to a file outside the project', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-out-'))
    fs.writeFileSync(path.join(out, 'B.tsx'), 'export const B = () => <p>Hi</p>')
    start('export const A = 1')
    fs.symlinkSync(out, path.join(root, 'src/linked'))
    expect(applyEdit(root, h, { loc: 'src/linked/B.tsx:1:24', wasText: 'Hi', text: 'New' }).ok).toBe(false)
    expect(fs.readFileSync(path.join(out, 'B.tsx'), 'utf8')).toContain('Hi')
    fs.rmSync(out, { recursive: true })
  })
  it('swaps one kind of look and leaves the rest alone', () => {
    const look = (n: string) => LOOKS.find((l) => l.name === n)!
    expect(setLook('flex text-sm hover:text-lg text-red-500', look('Text size'), 'text-4xl')).toBe('flex text-4xl hover:text-lg text-red-500')
    expect(setLook('px-2 py-1 flex', look('Space inside'), 'px-6 py-3')).toBe('px-6 py-3 flex')
    expect(setLook('flex', look('Background'), 'bg-blue-600')).toBe('flex bg-blue-600')
    expect(setLook('bg-black/50 p-1', look('Background'), '')).toBe('p-1')
  })
})

describe('errors in plain words', () => {
  it('knows the common ones', () => {
    for (const [m, t] of [["Cannot read properties of undefined (reading 'map')", "isn't there yet"], ['items.map is not a function', 'expected a list'], ['go is not a function', "isn't a function"], ['foo is not defined', "doesn't exist"], ['Failed to fetch', "couldn't reach"], ['Unexpected token \'<\', "<!doctype "... is not valid JSON', 'web page instead of data'], ['Too many re-renders. React limits', 'forever'], ['Failed to resolve import "dayjs" from "src/a.ts"', 'package is missing'], ['Failed to resolve import "./b" from "src/a.ts"', 'file your code asks for'], ['Each child in a list should have a unique "key" prop.', 'name tags']]) expect(explainMessage(m).title, m).toContain(t)
    expect(explainMessage('Weird thing 42').why).toContain('Weird thing 42')
  })
  it('finds the line by the name of the function when the browser gives no exact one', () => {
    put('src/list.tsx', 'export function List({ items }) {\n  const n = 1\n  return items.rows.map((x) => x)\n}\n')
    const c = explainCrash(root, "TypeError: Cannot read properties of undefined (reading 'map')", [{ fn: 'List', file: '', line: 0, column: 0 }])
    expect(c).toMatchObject({ file: 'src/list.tsx', line: 3 })
    expect(c.prompt).toContain('items.rows.map')
    // A place outside the project is not opened.
    expect(explainCrash(root, 'x', [{ fn: '', file: '../../etc/passwd', line: 1, column: 1, exact: true }]).file).toBeUndefined()
  })
  it('reads stacks from Chrome and Firefox, and leaves libraries out', () => {
    expect(parseStack('TypeError: x\n    at pay (http://localhost:5173/src/App.tsx?t=1:12:5)\n    at async http://localhost:5173/src/b.ts:3:1\n    at r (http://localhost:5173/node_modules/.vite/deps/react-dom.js:1:1)')).toEqual([
      { fn: 'pay', url: 'http://localhost:5173/src/App.tsx?t=1', line: 12, column: 5 }, { fn: '', url: 'async http://localhost:5173/src/b.ts', line: 3, column: 1 }].map((f) => ({ ...f, url: f.url.replace('async ', '') })))
    expect(parseStack('pay@http://localhost:5173/src/App.tsx:12:5')[0]).toMatchObject({ fn: 'pay', line: 12 })
  })
  it('follows a source map back to the line you wrote', () => {
    const code = 'const a = 1\nexport const A = () => (\n  <p>\n    {a.b.c}\n  </p>\n)\n'
    const out = tagJsx(code, '/p/src/A.tsx', { root: '/p' })!
    const col = out.code.split('\n')[3].indexOf('a.b.c') + 1
    expect(originalPlace(JSON.parse(out.map.toString()), 4, col)).toMatchObject({ line: 4 })
    const map = JSON.parse(out.map.toString())
    expect(originalPlace({ sections: [{ offset: { line: 10, column: 0 }, map }] }, 14, col)).toMatchObject({ line: 4 })
  })
  it('turns bundler names into project files', () => {
    expect(projectFile(root, 'webpack-internal:///(app-pages-browser)/./app/page.tsx')).toBe('app/page.tsx')
    expect(projectFile(root, `file://${root}/pages/a.tsx`)).toBe('pages/a.tsx')
    expect(projectFile(root, '/src/App.tsx')).toBe('src/App.tsx')
    expect(projectFile(root, 'turbopack:///[project]/app/page.tsx')).toBe('app/page.tsx')
  })
})

describe('where a part gets its data', () => {
  it('explains getServerSideProps and getStaticProps', () => {
    put('pages/a.tsx', "export async function getServerSideProps() {\n  const r = await fetch('https://api.shop.com/items')\n  if (!r.ok) return { notFound: true }\n  return { props: { n: 1 } }\n}\nexport default function A({ n }) { return <div><p>{n}</p><h1>Fixed</h1></div> }")
    const t = traceElement(root, locOf('pages/a.tsx', '<p>'))!
    expect(t.handlers).toEqual([])
    expect(t.before![0].event).toBe('Every time someone opens this page')
    expect(t.before![0].steps.map((s) => s.text)).toEqual(['Your server gets the page ready first, with "getServerSideProps".', 'Your server asks another server for data: GET https://api.shop.com/items', 'In some cases your server shows the "page not found" screen instead.'])
    // Fixed words don't come from anywhere.
    expect(traceElement(root, locOf('pages/a.tsx', '<h1>'))!.before).toBeUndefined()
    put('pages/b.tsx', 'export const getStaticProps = async () => ({ props: { n: await prisma.item.count() }, revalidate: 60 })\nexport default function B({ n }) { return <p>{n}</p> }')
    expect(traceElement(root, locOf('pages/b.tsx', '<p>'))!.before![0]).toMatchObject({ event: 'When you build your app, and again after 60 seconds' })
  })
})

describe('What if?', () => {
  const t = (x: Partial<Try>): Try => ({ before: ['Shop'], during: ['Shop'], after: ['Shop'], errors: [], other: [], goes: [], reacted: false, stuck: false, calls: 1, twice: 1, ...x })
  const ok = t({ after: ['Shop', 'Saved!'] })
  it('judges what a person would see', () => {
    expect(judge('fail', ok, t({ after: [] })).line).toContain('goes blank')
    expect(judge('fail', ok, t({ after: ['Shop', 'Saved!'] }))).toMatchObject({ level: 'bad', line: 'When the server has an error, it still shows "Saved!", as if it had worked.' })
    expect(judge('fail', ok, t({ after: ['Shop', 'Try again'] })).level).toBe('good')
    expect(judge('fail', ok, t({ after: ['Shop', 'Saving...'] })).line).toContain('stays on "Saving..." forever')
    expect(judge('fail', ok, t({ stuck: true })).level).toBe('bad')
    expect(judge('fail', ok, t({})).level).toBe('look')
    expect(judge('fail', ok, t({ other: ['it shows a message box: "Sorry"'] })).level).toBe('good')
    expect(judge('loggedout', ok, t({ goes: ['/login'] })).line).toContain('it opens /login')
    expect(judge('empty', ok, t({ errors: ['x is undefined'] })).level).toBe('bad')
    expect(judge('empty', ok, t({ after: ['Shop', 'Total: NaN'] })).level).toBe('bad')
    expect(judge('slow', ok, t({ twice: 2 })).line).toContain('runs twice')
    expect(judge('slow', ok, t({})).level).toBe('look')
    expect(judge('slow', ok, t({ during: ['Shop', 'Saving...'], reacted: true })).level).toBe('good')
    const page = t({ before: [], after: ['Shop', 'Milk'] })
    expect(judge('fail', page, t({ before: [], after: ['Shop'] }), true)).toMatchObject({ level: 'look', line: 'When the server has an error, "Milk" is missing and nothing says why.' })
    expect(judge('fail', page, t({ before: [], after: ['Shop', 'Loading...'] }), true).level).toBe('bad')
  })
  it('does not take a number that went missing for a message', () => {
    const n = t({ after: ['Shop', 'Orders so far: 1'] })
    for (const [l, end] of [['Orders so far:', 'and nothing says why.'], ['Orders so far: 0', 'and nothing says why.']]) expect(judge('fail', n, t({ after: ['Shop', l] }), true)).toEqual({ level: 'look', line: `When the server has an error, "Orders so far: 1" turns into "${l}" ${end}` })
    expect(judge('empty', n, t({ after: ['Shop', 'Orders so far: 0'] }), true).level).toBe('good')
    expect(judge('empty', n, t({ after: ['Shop', 'Orders so far:'] }), true).level).toBe('look')
  })
  it('empties an answer but keeps its shape', () => {
    expect(emptied('[1,2]')).toBe('[]')
    expect(emptied('{"items":[1],"page":2}')).toBe('{"items":[],"page":2}')
    expect(emptied('{"count":3}')).toBe('{}')
    expect(emptied('<html>')).toBe('<html>')
  })
})

it('measures contrast the usual way', () => {
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21)
  expect(contrast([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 1)
})

describe('Hindi and Hinglish', () => {
  it('translates whole sentences, pieces inside them, and leaves names alone', () => {
    expect(translate('This is a button that says "a link"', 'hinglish')).toBe('Yeh ek button hai jis par "a link" likha hai')
    expect(translate('When the server has an error, nothing breaks.', 'hi')).toBe('सर्वर में एरर आए तो कुछ नहीं टूटता।')
    expect(translate('Your server adds a new row to the "like" table in your database.', 'hi')).toBe('आपका सर्वर डेटाबेस की "like" टेबल में नई पंक्ति जोड़ता है।')
    expect(translate("If the server fails, nothing tells the person using your app. The app may just look stuck.", 'hinglish')).toBe('Server fail ho toh app use karne wale ko kuch pata nahi chalta. App bas atka hua lagega.')
  })
  it('keeps English when it has no words for it, and in English changes nothing', () => {
    expect(translate('Some model wrote this.', 'hi')).toBe('Some model wrote this.')
    expect(translate('Stop', 'en')).toBe('Stop')
    expect(translate('Stop', 'xx')).toBe('Stop')
  })
})
