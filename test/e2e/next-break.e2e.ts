import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { launch } from './browser'
import { installNextApp, removeNextApp, startNext, type NextApp, type Running } from './next-app'

const ui = (page: Page, sel: string) => page.locator(`whats-this-overlay ${sel}`)
const press = (page: Page, name: string) => ui(page, '.panel').getByRole('button', { name, exact: true }).click()
const heading = (page: Page, text: string | RegExp) => ui(page, '.panel h2').filter({ hasText: text }).waitFor({ timeout: 45_000 })
  .catch(async (e) => { throw new Error(`${e.message}\nThe panel says:\n${await ui(page, '.panel').innerText()}`) })

describe.each([['16', 4320, []], ['14', 4321, ['next@14', 'react@18', 'react-dom@18']]] as const)('Break check and Undo on Next.js %s', (major, port, packages) => {
  let browser: Browser, app: NextApp, next: Running
  beforeAll(async () => { app = installNextApp([...packages]); [next, browser] = await Promise.all([startNext(app, port, ['dev']), launch()]) }, 180_000)
  afterAll(async () => { await browser?.close(); await next?.stop(); removeNextApp(app) })

  const open = async (where: string) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    page.setDefaultTimeout(10_000)
    await page.goto(next.url + where)
    await page.waitForSelector('whats-this-overlay', { state: 'attached', timeout: 30_000 })
    await ui(page, '.launch').click()
    await press(page, 'Remember how it works now')
    await heading(page, 'Ready for your next change')
    return page
  }
  const remembered = (page: Page) => page.evaluate(() => fetch(`/_next/static/__whatsthis/baseline?path=${location.pathname}`, { headers: { 'x-whats-this': '1' } }).then((r) => r.json())).then((r: any) => r.snapshot)

  it('holds back a call to your own API, finds the break and takes it back', async () => {
    expect(app.version.split('.')[0]).toBe(major)
    const page = await open('/checkout')
    const pay = (await remembered(page)).parts.find((p: any) => p.label === 'Pay now')
    expect(pay).toMatchObject({ label: 'Pay now', calls: [{ method: 'POST', url: '/api/orders', held: true, sends: { item: 'Rye loaf' } }], goes: ['/thanks'], errors: [] })

    const file = path.join(app.dir, 'app/checkout/page.tsx')
    const original = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, original.replace("router.push('/thanks')", "setError('Thanks')").replace("item: 'Rye loaf'", 'item: null'))
    await ui(page, '.launch.alert').waitFor({ timeout: 15_000 })
    await press(page, 'See what broke')
    await heading(page, /stopped working/)
    const found = await ui(page, '.found').innerText()
    expect(found).toContain('It now sends item = null instead of Rye loaf.')
    expect(found).toContain('It no longer opens /thanks.')
    await press(page, 'Undo the last edit')
    await heading(page, 'still work the same')
    expect(fs.readFileSync(file, 'utf8')).toBe(original)
    expect(await page.evaluate(() => fetch('/api/orders').then((r) => r.json()))).toEqual([])
    await page.close()
  }, 150_000)

  it('holds back server actions', async () => {
    const page = await open('/')
    const parts = (await remembered(page)).parts
    if (process.env.WT_DEBUG) console.log(JSON.stringify(parts.map((p: any) => ({ k: p.kind, l: p.label, calls: p.calls.map((c: any) => `${c.method} ${c.url} ${c.held}`), shows: p.shows, goes: p.goes, other: p.other, errors: p.errors })), null, 1))
    const like = parts.find((p: any) => p.label.startsWith('Like'))
    expect(like.calls).toMatchObject([{ method: 'POST', held: true }])
    await press(page, 'Check anyway')
    await heading(page, 'still work the same')
    // The first real like is number 1, so none of the presses before it arrived.
    await ui(page, '.panel .close').click()
    await page.locator('button.like').first().click()
    await page.getByText('Like (1)').waitFor()
    await page.close()
  }, 150_000)
})
