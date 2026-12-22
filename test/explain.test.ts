import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import { redactSecrets } from '../src/secrets'
import { resolveModel, gatherCode, riskChecks, explain, factsOnly, parseModelReply } from '../src/explain'
import { traceElement } from '../src/trace'

const example = fileURLToPath(new URL('../example', import.meta.url))
const facts = { kind: 'a button', label: 'Pay now (Rs 140)', components: ['App', 'PayButton'] }
const payTrace = () => traceElement(example, 'src/App.tsx:20:5')!

// A fake model server. It records what it was sent and answers like the real API.
type Seen = { url: string; headers: http.IncomingHttpHeaders; body: any }
async function fakeModel(reply: (seen: Seen) => unknown) {
  const seen: Seen[] = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const s = { url: req.url!, headers: req.headers, body: raw ? JSON.parse(raw) : null }
      seen.push(s)
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(reply(s)))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { url, seen, close: () => new Promise<void>((r) => server.close(() => r())) }
}

const goodReply = JSON.stringify({
  summary: 'This is the button that pays for everything in your cart.',
  steps: ['It shows "Paying..."', 'It sends your cart total to your server', 'It switches back to the normal text'],
  dataGoesTo: 'Your cart total goes to /api/orders on your own server.',
  couldBreak: ['Tapping twice can create two orders. Turn the button off while paying.'],
})

describe('hiding secrets', () => {
  it('hides keys, tokens and passwords but leaves normal code', () => {
    const code = [
      "const key = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz'",
      'const password = "hunter22"',
      "headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N' }",
      "const apiKey = process.env.KEY",
      "const title = 'Checkout'",
    ].join('\n')
    const { code: out, hidden } = redactSecrets(code)
    expect(hidden).toBe(3)
    expect(out).not.toContain('sk-ant-api03')
    expect(out).not.toContain('hunter22')
    expect(out).not.toContain('eyJhbGci')
    expect(out).toContain('process.env.KEY')
    expect(out).toContain("'Checkout'")
  })
})

describe('choosing how to explain', () => {
  it('uses no model when nothing is set up, or when turned off', async () => {
    expect((await resolveModel({}, { OLLAMA_HOST: 'http://127.0.0.1:9' })).mode).toBe('none')
    expect((await resolveModel({ mode: 'off' }, { ANTHROPIC_API_KEY: 'x' })).mode).toBe('none')
  })

  it('uses your key when one is set, and says code leaves the computer', async () => {
    const cfg = await resolveModel({}, { ANTHROPIC_API_KEY: 'test-key' })
    expect(cfg).toMatchObject({ mode: 'key', provider: 'anthropic', sendsCode: true, label: 'Anthropic (claude-haiku-4-5), with your key' })
    const oa = await resolveModel({}, { WHATSTHIS_API_KEY: 'k', WHATSTHIS_PROVIDER: 'openai', WHATSTHIS_MODEL: 'some-model', WHATSTHIS_BASE_URL: 'https://openrouter.example/api/v1' })
    expect(oa).toMatchObject({ provider: 'openai', model: 'some-model', baseUrl: 'https://openrouter.example/api/v1' })
  })

  it('uses Ollama on this computer when it is running and has the model', async () => {
    const ollama = await fakeModel(() => ({ models: [{ name: 'qwen2.5-coder:7b' }] }))
    try {
      const cfg = await resolveModel({}, { OLLAMA_HOST: ollama.url })
      expect(cfg).toMatchObject({ mode: 'local', provider: 'ollama', sendsCode: false, label: 'qwen2.5-coder:7b on this computer' })
      expect((await resolveModel({}, { OLLAMA_HOST: ollama.url, WHATSTHIS_LOCAL_MODEL: 'not-pulled' })).mode).toBe('none')
    } finally { await ollama.close() }
  })
})

describe('what gets sent', () => {
  it('sends only the functions behind the click, from the files involved', () => {
    const { files, code } = gatherCode(example, payTrace())
    expect(files).toEqual(['src/App.tsx', 'src/api/orders.ts'])
    expect(code).toContain('async function pay()')
    expect(code).toContain('export async function createOrder')
    expect(code).not.toContain("{ name: 'Notebook'") // unrelated code stays out
  })
})

describe('the no-model card', () => {
  it('spots the planted double-tap bug and other real risks in the demo', () => {
    const risks = riskChecks(example, payTrace())
    expect(risks[0]).toMatch(/^You can tap it again while it's still working, so it may run twice/)
    expect(risks).toContain('If the server fails, nothing tells the person using your app. The app may just look stuck.')
    expect(risks).toContain("It doesn't check whether the server said yes, so a failed save can look like it worked.")
  })

  it('builds a full card from the facts alone', () => {
    const ex = factsOnly(facts, payTrace(), example)
    expect(ex.summary).toBe('This is a button that says "Pay now (Rs 140)". When you click it, 3 things happen, including a trip to a server or database.')
    expect(ex.dataGoesTo).toBe('Sends data to a server: POST /api/orders')
    expect(ex.by).toBe('WhatsThis, from your code (no AI model)')
    expect(ex.sentFiles).toEqual([])
  })

  it('warns about secrets written in front-end code', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-secret-'))
    fs.mkdirSync(path.join(root, 'src'))
    fs.writeFileSync(path.join(root, 'src/A.tsx'), [
      "const apiKey = 'sk-proj-abcdefghijklmnopqrstuvwx'",
      "export const A = () => <button onClick={() => fetch('https://api.example.com', { headers: { k: apiKey } })}>Go</button>",
    ].join('\n'))
    const risks = riskChecks(root, traceElement(root, 'src/A.tsx:2:24')!)
    expect(risks.some((r) => r.startsWith('A secret key or password seems to be written in this code'))).toBe(true)
  })
})

describe('asking a model', () => {
  it('works with your own Anthropic key (fake server), never sending secrets', async () => {
    const api = await fakeModel(() => ({ content: [{ type: 'text', text: goodReply }] }))
    try {
      const cfg = await resolveModel({ baseUrl: api.url }, { ANTHROPIC_API_KEY: 'test-key-123' })
      const ex = await explain(example, cfg, facts, payTrace(), ['• POST /api/orders: the server said it was saved (201), in 80 ms.'])
      expect(ex.summary).toBe('This is the button that pays for everything in your cart.')
      expect(ex.couldBreak).toEqual(['Tapping twice can create two orders. Turn the button off while paying.'])
      expect(ex.sentFiles).toEqual(['src/App.tsx', 'src/api/orders.ts'])
      const sent = api.seen[0]
      expect(sent.url).toBe('/v1/messages')
      expect(sent.headers['x-api-key']).toBe('test-key-123')
      expect(sent.body.model).toBe('claude-haiku-4-5')
      const prompt = sent.body.messages[0].content
      expect(prompt).toContain('The person clicked a button that says "Pay now (Rs 140)".')
      expect(prompt).toContain('That sends data to a server: POST /api/orders')
      expect(prompt).toContain('the server said it was saved (201)')
      expect(prompt).toContain('async function pay()')
    } finally { await api.close() }
  })

  it('works with Ollama on this computer (fake server) and sends nothing outside', async () => {
    const ollama = await fakeModel((s) => (s.url === '/api/tags' ? { models: [{ name: 'qwen2.5-coder:7b' }] } : { message: { content: goodReply } }))
    try {
      const cfg = await resolveModel({}, { OLLAMA_HOST: ollama.url })
      const ex = await explain(example, cfg, facts, payTrace())
      expect(ex.by).toBe('qwen2.5-coder:7b on this computer')
      expect(ex.sentFiles).toEqual([])
      expect(ollama.seen[1].body).toMatchObject({ model: 'qwen2.5-coder:7b', stream: false, format: 'json' })
    } finally { await ollama.close() }
  })

  it('falls back to the no-model card when the answer is junk or the API is down', async () => {
    const api = await fakeModel(() => ({ choices: [{ message: { content: 'Sure! Here is an explanation without JSON.' } }] }))
    try {
      const cfg = await resolveModel({ provider: 'openai', baseUrl: api.url }, { OPENAI_API_KEY: 'k' })
      const ex = await explain(example, cfg, facts, payTrace())
      expect(api.seen[0].headers.authorization).toBe('Bearer k')
      expect(ex.by).toBe('WhatsThis, from your code (no AI model)')
      expect(ex.note).toMatch(/couldn't be read/)
      expect(ex.couldBreak.length).toBeGreaterThan(0)
    } finally { await api.close() }
    const down = await resolveModel({ baseUrl: 'http://127.0.0.1:9' }, { ANTHROPIC_API_KEY: 'k' })
    expect((await explain(example, down, facts, payTrace())).note).toMatch(/couldn't be reached/)
  })

  it('reads JSON even with extra words around it, and rejects empty answers', () => {
    expect(parseModelReply('Here you go:\n' + goodReply + '\nHope that helps')!.steps).toHaveLength(3)
    expect(parseModelReply('{"summary": ""}')).toBeNull()
    expect(parseModelReply('nope')).toBeNull()
  })
})
