// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { tagJsx } from '../src/tag'
import { componentChain, inspect, describeKind, describeLabel, cardText, editorLink, mountOverlay, fixPrompt, askPrompt, renderExplanation, interactiveParts } from '../src/overlay'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false

const source = [
  'const Shell = memo(function Shell({ children }) {',
  '  return <main><h1>Checkout</h1>{children}</main>',
  '})',
  'function PayButton({ total, onPaid }) {',
  '  function pay() { onPaid(total) }',
  '  return <button className="pay" onClick={pay}>Pay {total}</button>',
  '}',
  'function App({ onPaid }) {',
  '  return <Shell><p>Two items</p><PayButton total={140} onPaid={onPaid} /></Shell>',
  '}',
].join('\n')

function renderApp(requireFrom: string, onPaid: (n: number) => void) {
  const req = createRequire(requireFrom)
  const React = req('react')
  const { createRoot } = req('react-dom/client')
  const { flushSync } = req('react-dom')
  const tagged = tagJsx(source, '/proj/src/App.jsx', { root: '/proj' })!.code
  // esbuild refuses to run inside jsdom, so compile JSX with TypeScript here.
  const js = ts.transpileModule(tagged, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 } }).outputText
  const App = new Function('React', 'memo', js + '\nreturn App')(React, React.memo)
  document.body.innerHTML = '<div id="root"></div>'
  const root = createRoot(document.getElementById('root'))
  // In a real app main.tsx renders <App />, which WhatsThis tags like any other component use.
  flushSync(() => root.render(React.createElement(App, { onPaid, 'data-wt-loc': 'src/main.jsx:5:3' })))
  return { version: React.version as string, root }
}

const altClick = (el: Element, altKey = true) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey }))

for (const [name, from] of [
  ['React 19', `${process.cwd()}/package.json`],
  ['React 18', `${process.cwd()}/test/react18/package.json`],
] as const) {
  describe(`overlay on ${name}`, () => {
    let paid: ReturnType<typeof vi.fn>
    beforeEach(() => {
      document.documentElement.querySelectorAll('whats-this-overlay').forEach((n) => n.remove())
      localStorage.clear()
      paid = vi.fn()
    })

    it('reads the component chain and click handler from React', () => {
      const { version } = renderApp(from, paid)
      expect(version.startsWith(name === 'React 19' ? '19.' : '18.')).toBe(true)
      const info = inspect(document.querySelector('button')!)!
      expect(info.location).toEqual({ file: 'src/App.jsx', line: 6, column: 10 })
      // PayButton is passed into Shell as children, so React draws it inside Shell.
      expect(info.components).toEqual(['App', 'Shell', 'PayButton'])
      expect(info.actions).toEqual([{ event: 'you click it', handler: 'pay' }])
      const heading = inspect(document.querySelector('h1')!)!
      expect(heading.components).toEqual(['App', 'Shell'])
    })

    it('Alt + click opens the card and does not trigger the app', () => {
      renderApp(from, paid)
      const overlay = mountOverlay({ root: '/proj', hint: false })
      const button = document.querySelector('button')!
      altClick(button)
      expect(paid).not.toHaveBeenCalled()
      const card = overlay.host.shadowRoot!.querySelector('.card') as HTMLElement
      expect(card.style.display).toBe('block')
      const text = card.textContent!
      expect(text).toContain('This is a button that says "Pay 140"')
      expect(text).toContain('Its code is in App.jsx, line 6.')
      expect(text).toContain('It is drawn by the PayButton part of your app, which sits inside Shell, inside App.')
      expect(text).toContain('When you click it, your app runs the function pay.')
      expect((card.querySelector('a') as HTMLAnchorElement).href).toBe('vscode://file/proj/src/App.jsx:6:10')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(card.style.display).toBe('none')
      overlay.destroy()
    })

    it('a normal click still works', () => {
      renderApp(from, paid)
      const overlay = mountOverlay({ root: '/proj', hint: false })
      altClick(document.querySelector('button')!, false)
      expect(paid).toHaveBeenCalledWith(140)
      expect((overlay.host.shadowRoot!.querySelector('.card') as HTMLElement).style.display).not.toBe('block')
      overlay.destroy()
    })
  })
}

describe('steps from the code', () => {
  it('shows what runs, step by step, once the trace arrives', async () => {
    document.body.innerHTML = '<button data-wt-loc="src/App.tsx:20:5">Pay now</button>'
    const trace = {
      handlers: [{ event: 'When you click it', steps: [
        { text: 'Your app runs "pay".', depth: 0, fn: 'pay', file: 'src/App.tsx', line: 14 },
        { text: 'It runs "createOrder" from another file (orders.ts).', depth: 0, fn: 'createOrder', file: 'src/api/orders.ts', line: 3 },
        { text: 'That sends data to a server: POST /api/orders', depth: 1 },
      ] }],
      files: ['src/App.tsx', 'src/api/orders.ts'],
    }
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(trace), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const overlay = mountOverlay({ root: '/proj', hint: false, traceUrl: '/__whatsthis/trace' })
    overlay.open(inspect(document.querySelector('button')!)!)
    await vi.waitFor(() => expect(overlay.host.shadowRoot!.querySelectorAll('.steps li').length).toBe(3))
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toBe('/__whatsthis/trace?loc=src%2FApp.tsx%3A20%3A5')
    expect(init.headers['x-whats-this']).toBe('1')
    const card = overlay.host.shadowRoot!.querySelector('.card')!
    expect(card.querySelector('h3')!.textContent).toBe('When you click it:')
    expect(card.querySelector('li.inner')!.textContent).toBe('That sends data to a server: POST /api/orders')
    expect(card.textContent).toContain('Code behind it: pay (App.tsx, line 14), createOrder (orders.ts, line 3).')
    overlay.destroy()
    vi.unstubAllGlobals()
  })

  it('still shows the card when the trace fails', async () => {
    document.body.innerHTML = '<p data-wt-loc="src/A.tsx:1:1">Hi</p>'
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const overlay = mountOverlay({ root: '/proj', hint: false, traceUrl: '/__whatsthis/trace' })
    overlay.open(inspect(document.querySelector('p')!)!)
    await vi.waitFor(() => expect(overlay.host.shadowRoot!.querySelector('.steps')!.textContent).toBe(''))
    expect(overlay.host.shadowRoot!.querySelector('.card')!.textContent).toContain('This is a paragraph that says "Hi"')
    overlay.destroy()
    vi.unstubAllGlobals()
  })
})

describe('plain-words explanation in the card', () => {
  const explanation = {
    summary: 'This is the button that pays for your cart.',
    dataGoesTo: 'Your cart total goes to /api/orders.',
    couldBreak: ['Tapping twice can create two orders.'],
    by: 'Anthropic (claude-haiku-4-5), with your key',
    sentFiles: ['src/App.tsx', 'src/api/orders.ts'],
  }
  const routes = (config: object) => vi.fn(async (url: string) =>
    new Response(JSON.stringify(url.startsWith('/__whatsthis/config') ? config : explanation), { status: 200 }))
  const opts = { root: '/proj', hint: false, configUrl: '/__whatsthis/config', explainUrl: '/__whatsthis/explain' }

  it('asks before sending code to a provider, then explains', async () => {
    localStorage.clear()
    document.body.innerHTML = '<button data-wt-loc="src/App.tsx:20:5">Pay</button>'
    const fetchMock = routes({ mode: 'key', provider: 'anthropic', sendsCode: true, label: 'Anthropic (claude-haiku-4-5), with your key' })
    vi.stubGlobal('fetch', fetchMock)
    const overlay = mountOverlay(opts)
    overlay.open(inspect(document.querySelector('button')!)!)
    const shadow = overlay.host.shadowRoot!
    await vi.waitFor(() => expect(shadow.querySelector('.plain button')).not.toBeNull())
    expect(shadow.querySelector('.plain')!.textContent).toContain('WhatsThis can send the code behind it to Anthropic (claude-haiku-4-5), with your key. Passwords and keys it finds are hidden first.')
    expect(fetchMock).toHaveBeenCalledTimes(1) // only the config, no code sent yet
    ;(shadow.querySelector('.plain button') as HTMLButtonElement).click()
    await vi.waitFor(() => expect(shadow.querySelector('.plain-summary .summary')?.textContent).toBe('This is the button that pays for your cart.'))
    const text = shadow.querySelector('.card')!.textContent!
    expect(text).toContain('Where the data goes:Your cart total goes to /api/orders.')
    expect(text).toContain('What could break:Tapping twice can create two orders.')
    expect(text).toContain('Sent: App.tsx, orders.ts.')
    const sent = JSON.parse((fetchMock.mock.calls[1] as any)[1].body)
    expect(sent).toEqual({ loc: 'src/App.tsx:20:5', facts: { kind: 'a button', label: 'Pay', components: [] } })
    overlay.destroy()
    // Next time it doesn't ask again.
    const again = mountOverlay(opts)
    again.open(inspect(document.querySelector('button')!)!)
    await vi.waitFor(() => expect(again.host.shadowRoot!.querySelector('.plain-summary .summary')).not.toBeNull())
    again.destroy()
    vi.unstubAllGlobals()
  })

  it('explains straight away with a local model, without asking', async () => {
    localStorage.clear()
    document.body.innerHTML = '<button data-wt-loc="src/App.tsx:20:5">Pay</button>'
    vi.stubGlobal('fetch', routes({ mode: 'local', provider: 'ollama', sendsCode: false, label: 'qwen2.5-coder:7b on this computer' }))
    const overlay = mountOverlay(opts)
    overlay.open(inspect(document.querySelector('button')!)!)
    await vi.waitFor(() => expect(overlay.host.shadowRoot!.querySelector('.plain-summary .summary')).not.toBeNull())
    overlay.destroy()
    vi.unstubAllGlobals()
  })
})

describe('copy-ready prompts for your AI tool', () => {
  const setup = () => {
    document.body.innerHTML = '<button data-wt-loc="src/App.tsx:20:5">Pay now</button>'
    return inspect(document.querySelector('button')!)!
  }

  it('writes a fix prompt that names the thing, the files and the problem', () => {
    const info = setup()
    expect(fixPrompt(info, ['src/App.tsx', 'src/api/orders.ts'], 'You can tap it twice.')).toBe([
      'In my app, there is a button that says "Pay now" (src/App.tsx, line 20).',
      'The code behind it is in: src/App.tsx, src/api/orders.ts.',
      'Problem: You can tap it twice.',
      'Please fix this with the smallest change that works, without changing anything else.',
      'Then tell me in simple words what you changed and how I can check that it works.',
    ].join('\n'))
    expect(askPrompt(info, ['src/App.tsx'])).toContain('Do not change any code yet.')
  })

  it('copies the prompt when you press the button', async () => {
    const info = setup()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const box = document.createElement('div')
    renderExplanation(box, { summary: 'Pays.', dataGoesTo: null, couldBreak: ['You can tap it twice.'], by: 'x', sentFiles: [], files: ['src/App.tsx', 'src/api/orders.ts'] }, info)
    const [fix, ask] = [...box.querySelectorAll('button.copy')] as HTMLButtonElement[]
    expect(fix.textContent).toBe('Copy a fix prompt')
    expect(ask.textContent).toBe('Copy a question for your AI')
    fix.click()
    await vi.waitFor(() => expect(fix.textContent).toBe('Copied. Paste it into your AI tool.'))
    expect((writeText.mock.calls[0] as any)[0]).toContain('Problem: You can tap it twice.')
  })
})

describe('page tour (Alt + Shift + W)', () => {
  it('lists each usable part once, skipping hidden ones and plain text', () => {
    document.body.innerHTML = [
      '<button data-wt-loc="src/App.tsx:20:5">Pay now</button>',
      '<ul><li><a href="/a" data-wt-loc="src/List.tsx:4:9">One</a></li><li><a href="/b" data-wt-loc="src/List.tsx:4:9">Two</a></li></ul>',
      '<p data-wt-loc="src/App.tsx:30:7">Just text</p>',
      '<div hidden><button data-wt-loc="src/Modal.tsx:3:3">Secret</button></div>',
      '<input data-wt-loc="src/Form.tsx:8:5" placeholder="Email">',
    ].join('')
    expect(interactiveParts(document).map((i) => `${i.kind} ${i.label}`)).toEqual(['a button Pay now', 'a link One', 'a text box Email'])
  })

  it('opens from the keyboard, fills in what each part does, and opens its card', async () => {
    document.body.innerHTML = '<button data-wt-loc="src/App.tsx:20:5">Pay now</button><input data-wt-loc="src/Form.tsx:8:5" placeholder="Email">'
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ lines: {
      'src/App.tsx:20:5': 'When you click it, it sends data to a server: POST /api/orders',
    } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const overlay = mountOverlay({ root: '/proj', hint: false, tourUrl: '/__whatsthis/tour' })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'W', code: 'KeyW', altKey: true, shiftKey: true }))
    const shadow = overlay.host.shadowRoot!
    await vi.waitFor(() => expect(shadow.querySelector('.tour-line')!.textContent).toBe('When you click it, it sends data to a server: POST /api/orders'))
    expect(shadow.querySelector('.tour h2')!.textContent).toBe('This page has 2 things you can use')
    expect(JSON.parse((fetchMock.mock.calls[0] as any)[1].body)).toEqual({ locs: ['src/App.tsx:20:5', 'src/Form.tsx:8:5'] })
    ;(shadow.querySelector('.tour-item') as HTMLButtonElement).click()
    expect((shadow.querySelector('.tour') as HTMLElement).style.display).toBe('none')
    expect(shadow.querySelector('.card h2')!.textContent).toBe('This is a button that says "Pay now"')
    overlay.destroy()
    vi.unstubAllGlobals()
  })
})

describe('keyboard and screen readers', () => {
  it('moves focus into the card and back when it closes', () => {
    document.body.innerHTML = '<button data-wt-loc="src/App.tsx:20:5">Pay now</button>'
    const button = document.querySelector('button')!
    button.focus()
    const overlay = mountOverlay({ root: '/proj', hint: false })
    overlay.open(inspect(button)!)
    const card = overlay.host.shadowRoot!.querySelector('.card') as HTMLElement
    expect(card.getAttribute('role')).toBe('dialog')
    expect(overlay.host.shadowRoot!.activeElement).toBe(card)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.activeElement).toBe(button)
    overlay.destroy()
  })
})

describe('Alt + press is for looking only', () => {
  it('keeps pointer and mouse presses from the app while Alt is held (menus that open on press)', () => {
    document.body.innerHTML = '<button data-wt-loc="src/Menu.tsx:3:5">Menu</button>'
    const button = document.querySelector('button')!
    const seen: string[] = []
    for (const t of ['pointerdown', 'mousedown', 'mouseup']) button.addEventListener(t, () => seen.push(t))
    const overlay = mountOverlay({ root: '/proj', hint: false })
    for (const t of ['pointerdown', 'mousedown', 'mouseup']) button.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, altKey: true }))
    expect(seen).toEqual([])
    for (const t of ['pointerdown', 'mousedown', 'mouseup']) button.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }))
    expect(seen).toEqual(['pointerdown', 'mousedown', 'mouseup'])
    overlay.destroy()
  })
})

describe('component chain', () => {
  it('keeps only your own components, not library wrappers like router internals', () => {
    const named = (name: string) => Object.defineProperty(function () {}, 'name', { value: name })
    const el = document.createElement('button')
    ;(el as any).__reactFiber$test = {
      type: 'button', memoizedProps: {},
      return: { type: named('Button'), memoizedProps: { 'data-wt-loc': 'src/ProductCard.tsx:14:7' },
        return: { type: named('ProductCard'), memoizedProps: { 'data-wt-loc': 'src/Home.tsx:20:9' },
          return: { type: named('RenderedRoute'), memoizedProps: {},
            return: { type: named('Home'), memoizedProps: { 'data-wt-loc': 'src/main.tsx:9:30' },
              return: { type: named('Navigation'), memoizedProps: {}, return: null } } } } },
    }
    expect(componentChain(el)).toEqual(['Home', 'ProductCard', 'Button'])
  })
})

describe('plain words', () => {
  it('names common elements the way a beginner would', () => {
    const el = (html: string) => { document.body.innerHTML = html; return document.body.firstElementChild! }
    expect(describeKind(el('<input type="checkbox">'))).toBe('a checkbox')
    expect(describeKind(el('<input>'))).toBe('a text box')
    expect(describeKind(el('<div role="button"></div>'))).toBe('a button')
    expect(describeKind(el('<nav></nav>'))).toBe('the navigation menu')
    expect(describeKind(el('<marquee></marquee>'))).toBe('a <marquee> element')
    expect(describeLabel(el('<input placeholder="Your email">'))).toBe('Your email')
    expect(describeLabel(el(`<p>${'word '.repeat(30)}</p>`)).endsWith('...')).toBe(true)
  })

  it('says when nothing runs on click', () => {
    document.body.innerHTML = '<p data-wt-loc="src/A.tsx:3:5">Hello</p>'
    const { lines } = cardText(inspect(document.querySelector('p')!)!)
    expect(lines).toContain('It only shows things. Nothing runs when you click it.')
  })

  it('builds editor links on Mac, Linux and Windows', () => {
    const loc = { file: 'src/App.tsx', line: 4, column: 2 }
    expect(editorLink('/Users/me/shop', loc)).toBe('vscode://file/Users/me/shop/src/App.tsx:4:2')
    expect(editorLink('D:\\code\\shop\\', loc)).toBe('vscode://file/D:/code/shop/src/App.tsx:4:2')
  })

  it('shows the one-time hint only once', () => {
    localStorage.clear()
    const a = mountOverlay({ root: '/p' })
    expect(a.host.shadowRoot!.querySelector('.hint')!.textContent).toContain('hold Alt')
    a.destroy()
    const b = mountOverlay({ root: '/p' })
    expect(b.host.shadowRoot!.querySelector('.hint')).toBeNull()
    b.destroy()
  })
})
