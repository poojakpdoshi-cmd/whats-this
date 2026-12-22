import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { saveClick, readClicks, clicksFile } from '../src/clicks'

const repo = fileURLToPath(new URL('..', import.meta.url))
// A private copy of the demo app, so other test files can't touch its clicks.
const example = fs.mkdtempSync('/tmp/wt-mcp-')
fs.cpSync(fileURLToPath(new URL('../example/src', import.meta.url)), `${example}/src`, { recursive: true })

beforeAll(() => {
  execSync('npx tsc -p tsconfig.json', { cwd: repo })
  fs.rmSync(clicksFile(example), { force: true })
}, 60_000)

const textOf = (r: any) => r.content.map((c: any) => c.text).join('')

describe('clicks store', () => {
  it('keeps the newest first, updates repeats in place and keeps 10', () => {
    const root = fs.mkdtempSync('/tmp/wt-clicks-')
    for (let i = 0; i < 12; i++) saveClick(root, { loc: `src/A.tsx:${i}:1`, facts: { kind: 'a button', label: '', components: [] }, live: [], at: 't' })
    saveClick(root, { loc: 'src/A.tsx:5:1', facts: { kind: 'a button', label: 'again', components: [] }, live: ['x'], at: 't2' })
    const clicks = readClicks(root)
    expect(clicks).toHaveLength(10)
    expect(clicks[0]).toMatchObject({ loc: 'src/A.tsx:5:1', live: ['x'] })
    expect(clicks.filter((c) => c.loc === 'src/A.tsx:5:1')).toHaveLength(1)
  })
})

describe('MCP server over stdio (as Claude Code or Cursor would start it)', () => {
  it('lists its tools and explains the last click', async () => {
    const transport = new StdioClientTransport({ command: 'node', args: [`${repo}/dist/cli.js`, 'mcp'], cwd: example })
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(transport)
    try {
      const tools = (await client.listTools()).tools.map((t) => t.name).sort()
      expect(tools).toEqual(['whatsthis_explain', 'whatsthis_last_click', 'whatsthis_recent_clicks'])

      expect(textOf(await client.callTool({ name: 'whatsthis_last_click', arguments: {} }))).toMatch(/^Nothing has been clicked yet/)

      saveClick(example, {
        loc: 'src/App.tsx:20:5',
        facts: { kind: 'a button', label: 'Pay now (Rs 140)', components: ['App', 'PayButton'] },
        live: ["• POST /api/orders: the server said it couldn't find that (404), in 3 ms."],
        at: '2026-12-22T10:00:00.000Z',
      })
      const last = textOf(await client.callTool({ name: 'whatsthis_last_click', arguments: {} }))
      expect(last).toContain('Clicked: a button that says "Pay now (Rs 140)" (at 2026-12-22T10:00:00.000Z)')
      expect(last).toContain('Code: src/App.tsx, line 20')
      expect(last).toContain('Drawn by: App > PayButton')
      expect(last).toContain('    - That sends data to a server: POST /api/orders')
      expect(last).toContain("couldn't find that (404)")
      expect(last).toMatch(/You can tap it again while it's still working/)
      expect(last).toContain('export async function createOrder')

      const recent = textOf(await client.callTool({ name: 'whatsthis_recent_clicks', arguments: {} }))
      expect(recent).toBe('1. a button "Pay now (Rs 140)" at src/App.tsx:20:5 (2026-12-22T10:00:00.000Z)')

      const any = textOf(await client.callTool({ name: 'whatsthis_explain', arguments: { loc: 'src/App.tsx:32:9' } }))
      expect(any).toContain('No event handlers on it: it only shows things.')
      expect(textOf(await client.callTool({ name: 'whatsthis_explain', arguments: { loc: '../../etc/passwd:1:1' } }))).toMatch(/could not read/)
    } finally {
      await client.close()
      fs.rmSync(clicksFile(example), { force: true })
    }
  }, 60_000)
})

describe('CLI', () => {
  it('prints help', () => {
    expect(execSync(`node ${repo}/dist/cli.js --help`).toString()).toContain('npx whats-this init')
  })
})
