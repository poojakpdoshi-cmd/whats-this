// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { record, summarize, cleanUrl } from '../src/recorder'
import { mountOverlay, inspect, describeKind } from '../src/overlay'

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

const ok = (status = 200) => vi.fn(async () => new Response('{}', { status }))

describe('record', () => {
  it('catches server calls, screen changes and page changes', async () => {
    vi.stubGlobal('fetch', ok(201))
    document.body.innerHTML = '<button data-wt-loc="src/App.tsx:20:5">Pay</button><span data-wt-loc="src/App.tsx:22:7">Total</span>'
    const button = document.querySelector('button')!
    button.addEventListener('click', async () => {
      button.textContent = 'Paying...'
      await fetch('/api/orders?id=5&token=secret', { method: 'post' })
      document.querySelector('span')!.textContent = 'Paid'
      history.pushState({}, '', '/thanks')
    })
    const fetchSeen = window.fetch
    const rec = await record(() => button.click(), { windowMs: 200, describe: describeKind })
    expect(window.fetch).toBe(fetchSeen) // put back afterwards
    expect(rec.requests).toEqual([{ method: 'POST', url: '/api/orders?id=…&token=…', status: 201, ms: expect.any(Number), failed: false }])
    expect(rec.changes.map((c) => `${c.kind} ${c.file}:${c.line}`)).toEqual(['a button src/App.tsx:20', 'a piece of text src/App.tsx:22'])
    expect(rec.navigations).toEqual(['/thanks'])
    const lines = summarize(rec)
    expect(lines[0]).toBe('Your app talked to a server once:')
    expect(lines[1]).toMatch(/^• POST \/api\/orders\?id=…&token=…: the server said it was saved \(201\), in \d+ ms\.$/)
    expect(lines[2]).toBe('The screen changed in 2 places: a button (App.tsx, line 20), a piece of text (App.tsx, line 22).')
    expect(lines[3]).toBe('The page address changed to /thanks.')
    history.replaceState({}, '', '/')
  })

  it('explains failed calls and errors in plain words', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('down')) throw new TypeError('Failed to fetch')
      return new Response('', { status: 401 })
    }))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const rec = await record(() => {
      fetch('/api/me').catch(() => {})
      fetch('https://other.example.com/down').catch(() => {})
      console.error('Cannot read properties of undefined (reading "id")')
    }, { windowMs: 150 })
    spy.mockRestore()
    const lines = summarize(rec)
    expect(lines).toContain('Your app talked to a server 2 times:')
    expect(lines.some((l) => l.startsWith('• GET /api/me: the server said you need to log in (401)'))).toBe(true)
    expect(lines.some((l) => l.startsWith("• GET https://other.example.com/down: the server didn't answer"))).toBe(true)
    expect(lines).toContain('Something went wrong: Cannot read properties of undefined (reading "id")')
  })

  it('leaves out WhatsThis calls and its own overlay', async () => {
    vi.stubGlobal('fetch', ok())
    const overlayBox = document.createElement('div')
    overlayBox.setAttribute('data-wt-loc', 'src/X.tsx:1:1')
    document.body.appendChild(overlayBox)
    const rec = await record(() => { fetch('/__whatsthis/trace?loc=x'); overlayBox.textContent = 'hi' }, { windowMs: 120, ignorePrefix: '/__whatsthis', ignore: overlayBox })
    expect(rec.requests).toEqual([])
    expect(rec.changes).toEqual([])
    expect(summarize(rec)[0]).toMatch(/^Nothing visible happened in \d+(\.\d)? seconds\.$/)
  })

  it('records XMLHttpRequest calls too (axios uses these)', async () => {
    class FakeXHR extends EventTarget {
      status = 0
      open(_m: string, _u: string) {}
      send() { setTimeout(() => { this.status = 500; this.dispatchEvent(new Event('loadend')) }, 10) }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    const rec = await record(() => { const x = new XMLHttpRequest(); x.open('put', '/api/cart'); x.send() }, { windowMs: 120 })
    expect(rec.requests).toEqual([{ method: 'PUT', url: '/api/cart', status: 500, ms: expect.any(Number), failed: true }])
    expect(summarize(rec)[1]).toMatch(/the server had an error on its side \(500\)/)
  })

  it('hides query values in addresses', () => {
    expect(cleanUrl('/a?x=1&y=2')).toBe('/a?x=…&y=…')
    expect(cleanUrl('https://api.example.com/v1/items')).toBe('https://api.example.com/v1/items')
  })
})

describe('"Do it for real" in the card', () => {
  it('runs a real React click and shows what happened', async () => {
    const req = createRequire(`${process.cwd()}/package.json`)
    const React = req('react')
    const { createRoot } = req('react-dom/client')
    const { flushSync } = req('react-dom')
    const { tagJsx } = await import('../src/tag')
    const src = [
      'function Cart() {',
      '  const [n, setN] = React.useState(0)',
      "  async function add() { await fetch('/api/cart', { method: 'POST' }); setN(n + 1) }",
      '  return <div><button onClick={add}>Add</button><span>{n} items</span></div>',
      '}',
    ].join('\n')
    const tagged = tagJsx(src, '/proj/src/Cart.jsx', { root: '/proj' })!.code
    const js = ts.transpileModule(tagged, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 } }).outputText
    const Cart = new Function('React', js + '\nreturn Cart')(React)
    vi.stubGlobal('fetch', ok())
    document.body.innerHTML = '<div id="root"></div>'
    flushSync(() => createRoot(document.getElementById('root')).render(React.createElement(Cart)))

    const overlay = mountOverlay({ root: '/proj', hint: false, watchMs: 300 })
    overlay.open(inspect(document.querySelector('button')!)!)
    const shadow = overlay.host.shadowRoot!
    const run = shadow.querySelector('.run') as HTMLButtonElement
    expect(run.textContent).toBe('Do it for real and watch')
    run.click()
    expect(run.textContent).toBe('Watching...')
    await vi.waitFor(() => expect(run.textContent).toBe('Do it again'), { timeout: 3000 })
    const live = shadow.querySelector('.live')!.textContent!
    expect(live).toContain('What really happened:')
    expect(live).toMatch(/POST \/api\/cart: the server answered OK \(200\)/)
    expect(live).toContain('The screen changed in one place: a piece of text (Cart.jsx, line 4).')
    expect(document.querySelector('span')!.textContent).toBe('1 items')
    // Regression: the button used to be wiped out with the old results, so "Do it again" did nothing.
    expect(run.isConnected).toBe(true)
    run.click()
    await vi.waitFor(() => expect(document.querySelector('span')!.textContent).toBe('2 items'), { timeout: 3000 })
    await vi.waitFor(() => expect(run.textContent).toBe('Do it again'), { timeout: 3000 })
    expect(shadow.querySelectorAll('.live h3')).toHaveLength(1)
    overlay.destroy()
  })

  it('is not offered for things that only show text', () => {
    document.body.innerHTML = '<p data-wt-loc="src/A.tsx:1:1">Hello</p>'
    const overlay = mountOverlay({ root: '/proj', hint: false })
    overlay.open(inspect(document.querySelector('p')!)!)
    expect(overlay.host.shadowRoot!.querySelector('.run')).toBeNull()
    overlay.destroy()
  })
})
