import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import whatsThis from '../../src/vite'
import { launch } from './browser'

// The small app of the batch 3 tests, copied so that edits and hidden findings never touch the real files.
const root = path.resolve('test/.tmp-start')
const URL = 'http://127.0.0.1:5204/'
let server: ViteDevServer, browser: Browser, ctx: BrowserContext, page: Page
const realFetch = globalThis.fetch
const asked: string[] = []

const inBox = (sel: string) => page.locator(`whats-this-overlay ${sel}`)
const press = (name: string | RegExp) => inBox('.panel').getByRole('button', { name }).first().click()
const panel = () => inBox('.panel').innerText()
const heading = (text: string | RegExp) => inBox('.panel h2').filter({ hasText: text }).waitFor({ timeout: 20_000 }).catch(async (e) => { throw new Error(`${e.message}\nThe panel says:\n${await panel()}`) })
const clip = () => page.evaluate(() => navigator.clipboard.readText())
const shot = async (name: string) => { if (process.env.WT_SHOTS) await page.screenshot({ path: `${process.env.WT_SHOTS}/${name}.png` }) }
const open = async () => { await inBox('.launch').click(); await inBox('.panel').waitFor() }

describe('where to start, in real Chromium', () => {
  beforeAll(async () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.cpSync('test/fixtures/wobbly', root, { recursive: true })
    // The dev server runs in here, so npm can be played by the test.
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input)
      if (!/npmjs\.org/.test(url)) return realFetch(input, init)
      asked.push(url)
      return /zustand/.test(url) ? new Response(JSON.stringify(/downloads/.test(url) ? { downloads: 9_000_000 } : { description: 'State' })) : new Response('{}', { status: 404 })
    }) as typeof fetch
    server = await createServer({ configFile: false, root, cacheDir: path.resolve('node_modules/.vite-e2e-start'), logLevel: 'silent', plugins: [whatsThis({ hint: false }), react()], server: { port: 5204, host: '127.0.0.1', strictPort: true } })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { globalThis.fetch = realFetch; await browser?.close(); await server?.close(); fs.rmSync(root, { recursive: true, force: true }) })
  beforeEach(async () => {
    await ctx?.close()
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) })
    page = await ctx.newPage()
    page.setDefaultTimeout(10_000)
    await page.goto(URL)
    await inBox('.launch').waitFor()
  })

  it('first steps: ticks what you did, and goes away for good', async () => {
    await open()
    expect(await inBox('.first li').allInnerTexts()).toHaveLength(3)
    expect(await inBox('.first li.done').count()).toBe(0)
    await shot('first-steps')
    await inBox('.panel .close').click()
    await page.locator('h1').click({ modifiers: ['Alt'] })
    await inBox('.card').filter({ hasText: 'Chai club' }).first().waitFor()
    await page.keyboard.press('Escape')
    await open()
    expect(await inBox('.first li.done').innerText()).toMatch(/Hold Alt/)
    await press('Hide this')
    await page.reload(); await inBox('.launch').waitFor(); await open()
    await inBox('.tools').first().waitFor()
    expect(await inBox('.first').count()).toBe(0)
  })

  it('what should I do next: three things, one message, and it sees the fix', async () => {
    await open()
    await press(/^What should I do next/)
    await heading('Do these three next')
    const titles = await inBox('.found').first().locator('li > b').allInnerTexts()
    expect(titles).toHaveLength(3)
    await shot('what-next')
    await press('Copy all of these as one message')
    await expect.poll(clip).toMatch(/one at a time/)
    expect(await clip()).toContain(`1. ${titles[0]}`)
    expect(await panel()).toContain('After these')
    // The dead link in the menu: fix it, look again.
    const app = path.join(root, 'src/App.tsx')
    const was = fs.readFileSync(app, 'utf8')
    fs.writeFileSync(app, was.replace(' <Link to="/offers">Offers</Link>', ''))
    try {
      await press('I fixed something. Look again')
      await expect.poll(panel, { timeout: 15_000 }).toMatch(/Fixed since last time: A link opens a page that doesn't exist \(src\/App\.tsx\)/)
      expect(await panel()).toContain('1 thing fixed so far.')
      await shot('fixed-one')
    } finally { fs.writeFileSync(app, was) }
  })

  it('"Not a problem" hides a finding, in the terminal too, and brings it back', async () => {
    await open()
    await press(/^What should I do next/)
    await heading('Do these three next')
    const li = inBox('.found').first().locator('li').first()
    const title = await li.locator('b').innerText()
    await li.getByRole('button', { name: 'Not a problem' }).click()
    const all = li.getByRole('button', { name: /^Hide all/ })
    if (await all.count()) await all.click()
    await li.getByText(`Hidden: ${title}`).waitFor()
    expect(Object.values(JSON.parse(fs.readFileSync(path.join(root, '.whats-this.json'), 'utf8')).notAProblem)[0]).toContain(title)
    await press(/Look again/)
    await expect.poll(async () => (await inBox('.found').first().locator('li > b').allInnerTexts()).includes(title)).toBe(false)
    expect(await panel()).toContain('You said: not a problem')
    await shot('not-a-problem')
    while (await inBox('.panel').getByRole('button', { name: 'Show it again' }).count()) { await press('Show it again'); await page.waitForTimeout(400) }
    await expect.poll(async () => (await inBox('.found').first().locator('li > b').allInnerTexts()).includes(title)).toBe(true)
    fs.rmSync(path.join(root, '.whats-this.json'))
  })

  it('finds the tool for "my app is slow", and still the part for "leave button"', async () => {
    await open()
    await inBox('.find input').fill('my app is slow'); await page.keyboard.press('Enter')
    await inBox('.panel h3').filter({ hasText: 'Tools for that' }).waitFor()
    await shot('find-a-tool')
    await press('Why does it feel slow?')
    await expect.poll(async () => inBox('.panel h2').innerText()).not.toBe('This looks right')
    await press('Back')
    await inBox('.find input').fill('leave the club'); await page.keyboard.press('Enter')
    await inBox('.found').filter({ hasText: 'Leave the club' }).waitFor()
    expect(await panel()).not.toContain('Tools for that')
  })

  it('explains a pasted error, a file and a package', async () => {
    await open()
    await press('Explain an error')
    await inBox('#wt-ask').fill("Failed to compile.\n\n/vercel/path0/src/pages/Home.tsx:9:3\nType error: Property 'totl' does not exist on type 'Order'.")
    await press('Explain it')
    await inBox('.found').filter({ hasText: "A name doesn't fit" }).waitFor()
    expect(await panel()).toContain('src/pages/Home.tsx, line 9')
    await shot('explain-an-error')
    await press('Back')
    await press('What is this file?')
    await inBox('#wt-ask').fill('Join'); await page.keyboard.press('Enter')
    await inBox('.found').filter({ hasText: 'src/parts/Join.tsx' }).waitFor()
    expect(await panel()).toMatch(/Can you delete it\? No/)
    await shot('what-is-this-file')
    await press('Back')
    await press('Is this package real?')
    await inBox('#wt-ask').fill('npm install react-super-pay'); await page.keyboard.press('Enter')
    await inBox('.found').filter({ hasText: '"react-super-pay" does not exist' }).waitFor()
    await shot('is-it-real')
    await inBox('#wt-ask').fill('zustand'); await page.keyboard.press('Enter')
    await inBox('.found').filter({ hasText: '"zustand" is real and well used' }).waitFor()
    expect(asked.every((u) => /^https:\/\/(registry|api)\.npmjs\.org\/.*(react-super-pay|zustand)/.test(u))).toBe(true)
  })

  it('works at phone size and in the dark', async () => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await open()
    await press(/^What should I do next/)
    await heading('Do these three next')
    expect(await page.evaluate(() => { const p = document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.panel')!; return p.scrollWidth <= p.clientWidth })).toBe(true)
    await shot('phone-dark')
  })
})
