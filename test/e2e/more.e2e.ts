import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import whatsThis from '../../src/vite'
import { launch } from './browser'

// A small app with several pages, forms, a pop-up and a server, copied so that edits never touch the real files.
const root = path.resolve('test/.tmp-more')
const home = path.join(root, 'src/pages/Home.tsx')
const URL = 'http://127.0.0.1:5203/'
let server: ViteDevServer, browser: Browser, ctx: BrowserContext, page: Page
const calls: string[] = []

const inBox = (sel: string) => page.locator(`whats-this-overlay ${sel}`)
const panel = () => inBox('.panel').innerText()
const tool = async (name: string | RegExp) => { if (!(await inBox('.panel').isVisible())) await inBox('.launch').click(); await inBox('.tools .tool').filter({ hasText: name }).click() }
const heading = (text: string | RegExp) => inBox('.panel h2').filter({ hasText: text }).waitFor({ timeout: 45_000 })
  .catch(async (e) => { throw new Error(`${e.message}\nThe panel says:\n${await panel()}`) })
const back = () => inBox('.panel .back').click()
const clip = () => page.evaluate(() => navigator.clipboard.readText())
const shot = async (name: string) => { if (process.env.WT_SHOTS) await page.screenshot({ path: `${process.env.WT_SHOTS}/${name}.png` }) }
const download = async (name: string) => { const [file] = await Promise.all([page.waitForEvent('download'), inBox('.panel').getByRole('button', { name }).click()]); return { name: file.suggestedFilename(), text: fs.readFileSync((await file.path())!, 'utf8') } }

describe('batch 3 tools in real Chromium', () => {
  beforeAll(async () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.cpSync('test/fixtures/wobbly', root, { recursive: true })
    server = await createServer({
      configFile: false, root, cacheDir: path.resolve('node_modules/.vite-e2e-more'), logLevel: 'silent',
      plugins: [whatsThis({ hint: false }), react(), {
        name: 'api', configureServer(s) {
          s.middlewares.use('/api', (req, res) => {
            calls.push(`${req.method} /api${req.url}`)
            res.setHeader('Content-Type', 'application/json')
            if (req.url === '/orders') { res.statusCode = 500; return res.end('{}') }
            res.end('{"ok":true}')
          })
        },
      }],
      server: { port: 5203, host: '127.0.0.1', strictPort: true },
    })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { await browser?.close(); await server?.close(); fs.rmSync(root, { recursive: true, force: true }) })
  beforeEach(async () => {
    await ctx?.close()
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) })
    page = await ctx.newPage()
    page.setDefaultTimeout(10_000)
    await page.goto(URL)
    await page.getByRole('heading', { name: 'Chai club' }).waitFor()
    await inBox('.launch').waitFor()
    calls.length = 0
  })

  it('opens every page, also the broken one you are not looking at', async () => {
    await tool('Do all pages open?')
    await heading(/things? to look at/)
    const text = await panel()
    await shot('pages')
    const say = async (what: string) => (await inBox('.found li').filter({ has: page.getByText(what, { exact: true }) }).innerText())
    expect(await say('The page /broken')).toMatch(/Fix this[\s\S]*Cannot read properties of undefined/)
    expect(await say('The page /orders')).toContain('A call to your server went wrong: GET /api/orders (500).')
    expect(await say('The page /')).toContain('It opens.')
    // The real address came from a link.
    expect(await say('The page /tea/7')).toContain('It opens.')
    expect(await say('A link to /offers')).toContain("It opens a page that doesn't exist.")
    expect(text).toMatch(/Not opened: .*\/logout/)
    expect(text).toMatch(/Not opened: .*\/cup\/:id/)
    expect(page.url()).toBe(URL)
    expect(await page.locator('iframe').count()).toBe(0)
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([])
  }, 90_000)

  it('sends forms empty, odd and twice, and nothing reaches the server', async () => {
    await tool('Do the forms cope?')
    await heading('1 thing to look at')
    await shot('forms')
    const [join, feedback] = await inBox('.found li').allInnerTexts()
    for (const t of ['It can be sent with nothing filled in.', 'it is sent 2 times', '"Email" takes "asha@"', '"Cups a day" takes -5.', 'what people typed is gone']) expect(join).toContain(t)
    expect(feedback).not.toContain('Worth a look')
    for (const t of ['Sent empty, it says "Write a few words first."', 'Pressed twice quickly, it is still sent once.', 'what people typed is still there']) expect(feedback).toContain(t)
    expect(calls).toEqual([])
  }, 120_000)

  it('Break check looks inside a pop-up, and does not press a GET that changes something', async () => {
    const before = fs.readFileSync(home, 'utf8')
    await inBox('.launch').click()
    await inBox('.panel').getByRole('button', { name: 'Remember how it works now' }).click()
    await heading('Ready for your next change')
    expect(calls).not.toContain('GET /api/read-all')
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([])
    try {
      fs.writeFileSync(home, before.replace("    await fetch('/api/leave', { method: 'POST', body: JSON.stringify({ id: 1 }) })\n", ''))
      await inBox('.launch.alert').waitFor({ timeout: 15_000 })
      if (!(await inBox('.panel').isVisible())) await inBox('.launch').click()
      await inBox('.panel').getByRole('button', { name: 'See what broke' }).click()
      await heading('1 thing stopped working')
      const text = await panel()
      await shot('popup-break')
      expect(text).toContain('A button that says "Yes, leave" (after you press a button that says "Leave the club")')
      expect(text).toContain('It no longer talks to your server (POST /api/leave).')
    } finally { fs.writeFileSync(home, before) }
  }, 120_000)

  it('who can get in, settings, costs and leftovers', async () => {
    await tool('Who can get in?')
    await heading('2 open doors to close first')
    let text = await panel()
    await shot('safety')
    expect(text).toContain('Anyone can read and change a database table')
    expect(text).toMatch(/server\/index\.js, line \d+ \(POST \/api\/leave\)/)
    expect(text).toMatch(/The "teas" table\s+Anyone can read|the "teas" table\s+Anyone can read/)
    await inBox('.found').getByRole('button', { name: 'Copy a fix prompt' }).first().click()
    await inBox('.found').getByText('Copied').waitFor()
    expect(await clip()).toContain('row level security')
    await back(); await tool('Settings your app needs')
    await heading('2 settings need you'); await shot('settings')
    text = await panel()
    expect(text).toContain('Rename it to VITE_MAPS_KEY')
    const env = await download('Save .env.example')
    expect(env.text).toContain('VITE_SHOP_NAME=\n')
    await back(); await tool('What could cost you money?')
    await heading('No paid services found')
    await back(); await tool('What can be thrown away?')
    await heading(/may be left over/); await shot('leftovers')
    expect(await panel()).toContain('OldBadge: a part of the page that nothing uses')
  }, 60_000)

  it('things to try remembers your ticks, and the files can be saved', async () => {
    await tool('Things to try yourself')
    await heading('Things to try yourself')
    await inBox('.try').first().click()
    await shot('totry')
    expect(await panel()).toMatch(/1 of \d+ tried/)
    await page.reload(); await inBox('.launch').waitFor()
    await tool('Things to try yourself')
    await inBox('.try.done').waitFor()
    await inBox('.panel').getByRole('button', { name: 'Start over' }).click()
    await inBox('.panel').getByText(/0 of \d+ tried/).waitFor()
    await back(); await tool('README and notes for your AI')
    await heading('README and notes for your AI'); await shot('handover')
    expect((await download('Save AGENTS.md')).text).toContain('- `/tea/:id` in `src/pages/Tea.tsx`')
    expect((await download('Save README.md')).text).toContain('# Chai club')
    await back(); await tool('Health report')
    await heading('Your health report is ready')
    const report = await download('Save the report')
    expect(report.name).toContain('tmp-more-health-report.html')
    const view = await ctx.newPage()
    await view.setContent(report.text)
    expect(await view.locator('h1').innerText()).toContain('Health report')
    if (process.env.WT_SHOTS) await view.screenshot({ path: `${process.env.WT_SHOTS}/report.png`, fullPage: true })
  }, 60_000)

  it('asks your AI for a change, and says where else the part shows', async () => {
    await page.locator('.badge').click({ modifiers: ['Alt'] })
    await inBox('.change').getByRole('button', { name: 'Ask my AI for a change' }).click()
    await inBox('.wish').getByText('It shows on 2 pages: /, /orders.').waitFor()
    await inBox('.wish textarea').fill('Make it green')
    await shot('wish')
    await inBox('.wish').getByRole('button', { name: 'Copy a message for your AI' }).click()
    await inBox('.wish').getByText('Copied').waitFor()
    const text = await clip()
    expect(text).toMatch(/^What I want: Make it green/)
    expect(text).toContain('It shows on 2 pages'); expect(text).toContain('src/parts/Badge.tsx')
  }, 30_000)
})
