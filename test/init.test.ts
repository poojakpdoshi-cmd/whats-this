import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { init, addPluginToConfig } from '../src/init'

const project = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-init-'))
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), 'utf8')

const viteTs = [
  "import { defineConfig } from 'vite'",
  'import {',
  '  something,',
  "} from './helpers'",
  "import react from '@vitejs/plugin-react'",
  '',
  'export default defineConfig({',
  '  plugins: [react()],',
  '})',
  '',
].join('\n')

describe('addPluginToConfig', () => {
  it('adds the import after the last import and puts whatsThis first', () => {
    const out = addPluginToConfig(viteTs)!
    expect(out).toContain("import react from '@vitejs/plugin-react'\nimport whatsThis from 'whats-this/vite'\n")
    expect(out).toContain("import {\n  something,\n} from './helpers'\nimport react") // multi-line import left whole
    expect(out).toContain('plugins: [whatsThis(), react()]')
  })
  it('handles an empty plugins list and a chosen mode', () => {
    expect(addPluginToConfig("export default { plugins: [] }", 'local')).toBe("import whatsThis from 'whats-this/vite'\nexport default { plugins: [whatsThis({ explain: { mode: 'local' } })] }")
  })
  it('gives up when there is no plugins list', () => {
    expect(addPluginToConfig('export default {}')).toBeNull()
  })
})

describe('npx whats-this init', () => {
  it('sets up a Vite project and connects coding agents', () => {
    const dir = project({
      'package.json': JSON.stringify({ name: 'shop', devDependencies: { vite: '^6' } }),
      'vite.config.ts': viteTs,
      '.cursor/mcp.json': JSON.stringify({ mcpServers: { other: { command: 'x' } } }),
    })
    const r = init({ cwd: dir, mcp: true, explain: 'auto', version: '0.1.0' })
    expect(r.ok).toBe(true)
    expect(r.changed).toEqual(['vite.config.ts', 'package.json', '.mcp.json', '.cursor/mcp.json'])
    expect(read(dir, 'vite.config.ts')).toContain('whatsThis(), react()')
    expect(JSON.parse(read(dir, 'package.json')).devDependencies['whats-this']).toBe('^0.1.0')
    expect(JSON.parse(read(dir, '.mcp.json'))).toEqual({ mcpServers: { 'whats-this': { command: 'npx', args: ['whats-this', 'mcp'] } } })
    expect(Object.keys(JSON.parse(read(dir, '.cursor/mcp.json')).mcpServers)).toEqual(['other', 'whats-this'])
    // Running it again changes nothing in vite.config.
    const again = init({ cwd: dir, version: '0.1.0' })
    expect(again.messages[0]).toBe('WhatsThis is already in vite.config.ts.')
    expect(again.changed).toEqual([])
  })

  it('keeps .env.local out of git when you choose your own key', () => {
    const dir = project({ 'package.json': '{}', 'vite.config.js': 'export default { plugins: [] }', '.gitignore': 'node_modules' })
    const r = init({ cwd: dir, explain: 'key' })
    expect(read(dir, '.gitignore')).toBe('node_modules\n.env.local\n')
    expect(r.messages.some((m) => m.startsWith('Put your key in a file called .env.local'))).toBe(true)
    const vite = project({ 'package.json': '{}', 'vite.config.js': 'export default { plugins: [] }', '.gitignore': '*.local\n' })
    init({ cwd: vite, explain: 'key' })
    expect(read(vite, '.gitignore')).toBe('*.local\n')
  })

  it('explains what is wrong in plain words', () => {
    expect(init({ cwd: project({}) }).messages[0]).toMatch(/couldn't find a package.json/)
    expect(init({ cwd: project({ 'package.json': '{}' }) }).messages[0]).toMatch(/couldn't find a vite.config file/)
    const odd = project({ 'package.json': '{}', 'vite.config.ts': 'export default makeConfig()' })
    expect(init({ cwd: odd }).messages[0]).toMatch(/couldn't find the plugins list/)
  })
})
