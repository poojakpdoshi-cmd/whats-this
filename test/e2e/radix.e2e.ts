import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import type { Browser, Page } from 'playwright-core'
import { launch } from './browser'

const PORT = 5198
let server: ViteDevServer
let browser: Browser
const problems: string[] = []

describe('real shadcn/ui (Radix Slot and Dialog) with Tailwind v4 in real Chromium', () => {
  beforeAll(async () => {
    server = await createServer({ configFile: 'test/fixtures/radix/vite.config.ts', cacheDir: 'node_modules/.vite-e2e-radix', logLevel: 'silent', server: { port: PORT, host: '127.0.0.1', strictPort: true } })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { await browser?.close(); await server?.close() })

  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /data-wt-loc|Invalid prop|Unknown prop/.test(m.text()))) problems.push(`${m.type()}: ${m.text()} ${m.location().url}`) })
    await page.goto(`http://127.0.0.1:${PORT}/`)
    await page.waitForSelector('button.edit')
    return page
  }
  const altClick = async (page: Page, selector: string) => {
    const box = (await (await page.$(selector))!.boundingBox())!
    await page.keyboard.down('Alt')
    await page.mouse.click(box.x + 5, box.y + 5)
    await page.keyboard.up('Alt')
    await page.waitForFunction(() => {
      const root = document.querySelector('whats-this-overlay')!.shadowRoot!
      return root.querySelector('.card h2') && !root.querySelector('.steps')!.textContent!.startsWith('Reading') && root.querySelector('.footer')!.textContent!.includes('Explained by')
    })
    return page.evaluate(() => (document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.card') as HTMLElement).innerText)
  }

  it('Tailwind styles load and the tags reach the real DOM through Slot', async () => {
    const page = await open()
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('h1')!).fontWeight)).toBe('700')
    const tags = await page.evaluate(() => ({
      edit: document.querySelector('button.edit')!.getAttribute('data-wt-loc'),
      help: document.querySelector('a.help')!.getAttribute('data-wt-loc'),
    }))
    expect(tags.edit).toMatch(/^src\/App\.tsx:\d+:\d+$/)
    expect(tags.help).toMatch(/^src\/App\.tsx:\d+:\d+$/)
    await page.close()
  }, 30_000)

  it('explains the trigger, the link, and the buttons inside the Radix pop-up', async () => {
    const page = await open()
    expect(await altClick(page, 'button.edit')).toContain('It opens a pop-up window.')
    expect(await page.evaluate(() => !!document.querySelector('[role="dialog"]'))).toBe(false) // looking didn't open it
    await page.keyboard.press('Escape')
    expect(await altClick(page, 'a.help')).toContain('It opens another website: https://example.com/help')
    await page.keyboard.press('Escape')
    await page.click('button.edit')
    await page.waitForSelector('button.save')
    const save = await altClick(page, 'button.save')
    expect(save).toContain('It sends data to a server: PUT /api/profile')
    expect(save).toContain('It goes to your server at /api/profile.')
    expect(await page.evaluate(() => !!document.querySelector('[role="dialog"]'))).toBe(true) // Alt + click inside the pop-up didn't close it
    const cancel = await altClick(page, 'button.cancel')
    expect(cancel).toContain('It closes a pop-up window.')
    await page.close()
  }, 30_000)

  it('caused no React warnings or page errors', () => {
    expect(problems, problems.join('\n')).toEqual([])
  })
})
