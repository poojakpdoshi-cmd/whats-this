import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import whatsThis from '../../src/vite'
import { launch } from './browser'

// A small app with the usual mistakes, copied so that edits never touch the real files.
const root = path.resolve('test/.tmp-tools')
const app = path.join(root, 'src/App.tsx')
const URL = 'http://127.0.0.1:5197/'
let server: ViteDevServer
let browser: Browser
let ctx: BrowserContext
let page: Page
const writes: string[] = []

const inBox = (sel: string) => page.locator(`whats-this-overlay ${sel}`)
const panel = () => inBox('.panel').innerText()
const tool = async (name: string | RegExp) => { if (!(await inBox('.panel').isVisible())) await inBox('.launch').click(); await inBox('.tools .tool').filter({ hasText: name }).click() }
const heading = (text: string | RegExp) => inBox('.panel h2').filter({ hasText: text }).waitFor({ timeout: 45_000 })
  .catch(async (e) => { throw new Error(`${e.message}\nThe panel says:\n${await panel()}`) })
const clip = () => page.evaluate(() => navigator.clipboard.readText())
const shot = async (name: string) => { if (process.env.WT_SHOTS) await page.screenshot({ path: `${process.env.WT_SHOTS}/${name}.png` }) }
const altClick = async (sel: string) => { await page.locator(sel).first().click({ modifiers: ['Alt'] }); await inBox('.card').waitFor() }

describe('the tools in real Chromium', () => {
  beforeAll(async () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.cpSync('test/fixtures/messy', root, { recursive: true })
    server = await createServer({
      configFile: false, root, cacheDir: path.resolve('node_modules/.vite-e2e-tools'), logLevel: 'silent',
      plugins: [whatsThis({ hint: false }), react(), tailwindcss(), {
        name: 'api', configureServer(s) {
          // A picture of 2000 by 100 dots, 600 KB.
          s.middlewares.use('/big.bmp', (_req, res) => { const b = Buffer.alloc(54 + 600_000, 200); b.fill(0, 0, 54); b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(2000, 18); b.writeInt32LE(100, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); res.setHeader('Content-Type', 'image/bmp'); res.end(b) })
          s.middlewares.use('/api/slow', (_req, res) => { setTimeout(() => res.end('{}'), 1200) })
          s.middlewares.use('/api', (req, res) => {
            if (req.method !== 'GET') writes.push(`${req.method} ${req.url}`)
            res.setHeader('Content-Type', 'application/json'); res.end('{"notes":["Buy milk","Call Ravi"]}')
          })
        },
      }],
      server: { port: 5197, host: '127.0.0.1', strictPort: true },
    })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { await browser?.close(); await server?.close(); fs.rmSync(root, { recursive: true, force: true }) })
  beforeEach(async () => {
    await ctx?.close()
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) })
    page = await ctx.newPage()
    page.setDefaultTimeout(10_000)
    await page.goto(URL)
    await page.getByText('Buy milk').waitFor()
    await inBox('.launch').waitFor()
    writes.length = 0
  })

  it('What if the server fails: the page and each part, without asking the real server to do anything', async () => {
    await tool('What if the server fails?')
    await heading(/things? to look at/)
    const text = await panel()
    await shot('what-if')
    // The page never checks for a failed answer, so notes.map gets nothing.
    expect(text).toMatch(/When the server has an error, the whole page goes blank/)
    expect(text).toContain('When the server has an error, it still shows "Paid. Thank you!", as if it had worked.')
    expect(text).toContain('When the server is slow, it can be pressed again while it waits, so it runs twice.')
    const save = await inBox('.found li').filter({ hasText: 'Save my name' }).innerText()
    expect(save).toContain('When the server has an error, it says "Could not save. Please try again.".')
    expect(save).toContain('When the server is slow, it says "Saving..." while it waits.')
    expect(save).not.toContain('Fix this')
    expect(writes).toEqual([])
    expect(await page.locator('iframe').count()).toBe(0)
  }, 120_000)

  it('What if, for one part, from its card', async () => {
    await altClick('button.buy')
    await inBox('.whatif').getByRole('button', { name: 'What if the server fails?' }).click()
    await inBox('.whatif .found li').waitFor({ timeout: 45_000 })
    expect(await inBox('.whatif').innerText()).toContain('as if it had worked')
    expect(writes).toEqual([])
  }, 60_000)

  it('Phone check finds what does not fit', async () => {
    await tool('Does it fit a phone?')
    await heading(/things? to look at/)
    const text = await panel()
    await shot('phone')
    expect(text).toMatch(/too wide"[\s\S]*It sticks out \d+ pixels on the right, so the whole page slides sideways/)
    expect(text).toMatch(/It is only 14 by 14 pixels/)
    await inBox('.panel').getByRole('button', { name: 'Look at it at phone size' }).click()
    const frame = page.frameLocator('iframe[data-whats-this]')
    await frame.getByText('Buy milk').waitFor()
    // It can be used, and still nothing is sent.
    await frame.getByRole('button', { name: 'Pay Rs 30' }).click()
    await frame.getByText('Paid. Thank you!').waitFor()
    await shot('phone-view')
    await inBox('.phonebar button').click()
    expect(await page.locator('iframe').count()).toBe(0)
    expect(writes).toEqual([])
  }, 60_000)

  it('Can everyone use it: labels, descriptions and colors', async () => {
    await tool('Can everyone use it?')
    await heading(/things? to look at/)
    const text = await panel()
    await shot('access')
    expect(text).toContain("It has no description, so people who can't see it get nothing.")
    expect(text).toContain('It has no label.')
    expect(text).toMatch(/Its words are hard to read: .*1\.6 to 1/)
    expect(text).toContain('The page has no main heading (h1).')
    // White on blue is fine.
    expect(text).not.toContain('Pay Rs 30')
  }, 30_000)

  it('Is it ready to launch, map, and where is', async () => {
    await tool('Is it ready to launch?')
    await heading(/Not yet/)
    let text = await panel()
    await shot('launch')
    for (const t of ['An address only works on your computer', 'A button does nothing', 'A link goes nowhere', 'Filler text is still on the page', 'The title is still the starter one', 'Test messages are still printed']) expect(text).toContain(t)
    await inBox('.panel').getByRole('button', { name: 'Back', exact: true }).click()
    await tool('Map of your app')
    await heading('Your app has 1 page')
    text = await panel()
    expect(text).toContain('Parts: Pay, Profile, Save')
    expect(text).toContain('POST /api/pay')
    await inBox('.panel').getByRole('button', { name: 'Copy the map for your AI' }).click()
    await inBox('.panel').getByText('Copied').waitFor()
    expect(await clip()).toContain('- GET /api/notes (`src/api.ts`)')
    const [file] = await Promise.all([page.waitForEvent('download'), inBox('.panel').getByRole('button', { name: 'Save it as a file' }).click()])
    expect(file.suggestedFilename()).toBe('app-map.md')
    await inBox('.panel').getByRole('button', { name: 'Back', exact: true }).click()
    await inBox('.find input').fill('where is the payment button')
    await inBox('.find input').press('Enter')
    await heading('This looks right')
    const first = inBox('.found li').first()
    expect(await first.innerText()).toContain('A button that says "Pay Rs 30" in Pay')
    await first.getByRole('button', { name: 'Show me' }).click()
    await inBox('.card h2').filter({ hasText: 'Pay Rs 30' }).waitFor()
  }, 60_000)

  it('changes words and looks in the code, and takes them back', async () => {
    const before = fs.readFileSync(app, 'utf8')
    await altClick('h2.title')
    await inBox('.change').getByRole('button', { name: 'Change the words or the look' }).click()
    await inBox('.change input').first().fill('Notes & ideas {mine}')
    await inBox('.change select').first().selectOption('text-4xl')
    await shot('change')
    await inBox('.change').getByRole('button', { name: 'Save it in my code' }).click()
    await page.getByText('Notes & ideas {mine}').waitFor()
    const line = fs.readFileSync(app, 'utf8').split('\n').find((l) => l.includes('Notes & ideas'))!
    expect(line.trim()).toBe('<h2 className="title text-4xl font-bold">{"Notes & ideas {mine}"}</h2>')
    expect(await page.locator('h2.title').evaluate((e) => getComputedStyle(e).fontSize)).toBe('36px')
    await inBox('.change').getByRole('button', { name: 'Undo' }).click()
    await inBox('.change').getByText('Undone. Your code is as it was.').waitFor()
    expect(fs.readFileSync(app, 'utf8')).toBe(before)
    await page.getByText('My notes').waitFor()
  }, 60_000)

  it('explains a crash with the right file and line', async () => {
    await page.locator('button.crash').click()
    await inBox('.launch.crash').waitFor()
    await inBox('.launch').click()
    await heading(/What went wrong$/)
    const text = await panel()
    await shot('crash')
    expect(text).toContain("Your code used something that isn't there yet")
    expect(text).toContain('It asked for "name" from a value that is empty (undefined).')
    expect(text).toContain('src/Profile.tsx, line 2')
    await inBox('.found').getByRole('button', { name: 'Copy a fix prompt' }).first().click()
    await inBox('.found').getByText('Copied').first().waitFor()
    expect(await clip()).toContain("const first = user.name.split(' ')[0]")
  }, 30_000)

  it('notices an answer that is not data, and a crash from before WhatsThis was ready', async () => {
    await page.route('**/api/notes', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Not here</p>' }))
    await page.addInitScript(() => { if (window === window.top) setTimeout(() => { throw new Error('early bird') }, 15) })
    await page.reload()
    await inBox('.launch.crash').waitFor()
    await page.waitForTimeout(300)
    await inBox('.launch').click()
    await heading(/What went wrong$/)
    const text = await panel()
    expect(text).toContain('The server sent a web page instead of data')
    expect(text).toMatch(/src\/api\.ts, line [45]/)
    expect(text).toContain('early bird')
  }, 30_000)

  it('explains a typo that stops the code from loading, then lets go when it is fixed', async () => {
    const file = path.join(root, 'src/Profile.tsx')
    const good = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, good.replace("[0]\n", "[0\n"))
    try {
      await inBox('.launch.crash').waitFor({ timeout: 15_000 })
      await inBox('.launch').evaluate((b: HTMLElement) => b.click())
      await heading(/What went wrong$/)
      expect(await panel()).toContain('There is a typo in the code')
      expect(await panel()).toMatch(/src\/Profile\.tsx, line [23]/)
    } finally { fs.writeFileSync(file, good) }
    await page.waitForFunction(() => !document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.launch.crash'), null, { timeout: 15_000 })
  }, 60_000)

  it('says what the last edit changed, and warns about a button that went away', async () => {
    const before = fs.readFileSync(app, 'utf8')
    await inBox('.launch').click()
    fs.writeFileSync(app, before.replace('      <button className="dead rounded border px-4 py-2">Share</button>\n', '').replace('>Log out<', '>Sign out<'))
    try {
      await page.getByText('Sign out').waitFor()
      await tool('What did the last edit change?')
      await heading('The last edit changed App.tsx, and one thing is worth a look')
      const text = await panel()
      await shot('changes')
      expect(text).toContain('It takes away a button that says "Share".')
      expect(text).toContain('The words on the button changed: "Log out" is now "Sign out".')
      expect(text).not.toContain('It changes how')
    } finally { fs.writeFileSync(app, before) }
  }, 60_000)

  it('goes back to an earlier version, over more than one edit', async () => {
    const before = fs.readFileSync(app, 'utf8')
    fs.writeFileSync(app, before.replace('My notes', 'First try'))
    await page.getByText('First try').waitFor()
    // An edit made on the page is always one of its own.
    await altClick('h2.title')
    await inBox('.change').getByRole('button', { name: 'Change the words or the look' }).click()
    await inBox('.change input').first().fill('Second try')
    await inBox('.change').getByRole('button', { name: 'Save it in my code' }).click()
    await page.getByText('Second try').waitFor()
    await tool('Earlier versions')
    await heading('Earlier versions')
    await inBox('.found li').filter({ hasText: 'The words "First try" are now "Second try".' }).waitFor()
    await shot('versions')
    await inBox('.found li').filter({ hasText: 'are now "First try"' }).getByRole('button', { name: /Go back to before this/ }).click()
    await page.getByText('My notes').waitFor()
    expect(fs.readFileSync(app, 'utf8')).toBe(before)
  }, 60_000)

  it('the shared link, personal data, words and speed', async () => {
    await tool('How does the shared link look?')
    await heading('How the shared link looks')
    let text = await panel()
    await shot('share')
    expect(text).toContain('Its title is still the starter one ("Vite + React + TS").')
    expect(text).toContain('It has no picture.')
    await inBox('.panel .back').click()
    await tool('What does it know about people?')
    await heading('What your app knows about people')
    text = await panel()
    expect(text).toMatch(/What it asks for\s+Name\s+src\/App\.tsx, line \d+/)
    await inBox('.panel .back').click()
    await tool('Words explained')
    expect(await panel()).toContain('A set of addresses where one program asks another for something.')
    await inBox('.panel .back').click()
    await page.evaluate(async () => {
      const img = document.querySelector('img.photo') as HTMLImageElement
      await Promise.all([fetch('/api/slow').then((r) => r.text()), new Promise((r) => { img.onload = r; img.src = '/big.bmp' })])
    })
    await tool('Why does it feel slow?')
    await heading(/things? to look at/)
    text = await panel()
    await shot('speed')
    expect(text).toMatch(/The call to \/api\/slow\s+It took 1\.\d seconds to answer\./)
    expect(text).toContain('The picture is 2000 pixels wide but shows at 40, and people download 600 KB for it.')
  }, 60_000)

  it('speaks Hindi and Hinglish, and goes back to English', async () => {
    await inBox('.launch').click()
    await inBox('select.lang').selectOption('hi')
    expect(await panel()).toContain('सर्वर फ़ेल हो जाए तो?')
    await shot('hindi-panel')
    // How tall the panel gets depends on the fonts of the computer, so it can cover the button.
    await inBox('.panel .close').click()
    await altClick('button.buy')
    await inBox('.steps ol').waitFor()
    const card = await inBox('.card').innerText()
    await shot('hindi-card')
    expect(card).toContain('यह एक बटन है जिस पर "Pay Rs 30" लिखा है')
    expect(card).toContain('जब आप क्लिक करते हैं:')
    expect(card).toContain('आपका ऐप "buy" चलाता है।')
    await inBox('.launch').click()
    await inBox('select.lang').selectOption('hinglish')
    expect(await inBox('.card').innerText()).toContain('Yeh ek button hai jis par "Pay Rs 30" likha hai')
    await inBox('select.lang').selectOption('en')
    expect(await inBox('.card').innerText()).toContain('This is a button that says "Pay Rs 30"')
    // The app itself is never translated.
    expect(await page.locator('button.buy').innerText()).toBe('Pay Rs 30')
  }, 30_000)

  it('says where the words on the page come from', async () => {
    await altClick('ul.list li')
    await inBox('.steps').getByText('When this part first appears').waitFor()
    expect(await inBox('.steps').innerText()).toContain('That asks a server for data: GET /api/notes')
  }, 30_000)
})
