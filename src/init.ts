/**
 * npx whats-this init
 * Adds WhatsThis to a React + Vite or Next.js project in one step:
 *  - adds whatsThis() to vite.config, or withWhatsThis() to next.config
 *  - adds whats-this to devDependencies (dependencies for Next.js)
 *  - optionally connects Claude Code (.mcp.json) and Cursor (.cursor/mcp.json)
 *  - makes sure .env.local (where an API key would go) is not committed
 */
import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'

export type ExplainChoice = 'auto' | 'off' | 'local' | 'key'

export interface InitOptions {
  cwd: string
  explain?: ExplainChoice
  /** Connect coding agents through MCP. */
  mcp?: boolean
  version?: string
}

export interface InitResult {
  ok: boolean
  messages: string[]
  changed: string[]
}

const CONFIG_NAMES = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs']

export function findViteConfig(cwd: string): string | null {
  for (const name of CONFIG_NAMES) if (fs.existsSync(path.join(cwd, name))) return path.join(cwd, name)
  return null
}

const NEXT_CONFIG_NAMES = ['next.config.ts', 'next.config.mts', 'next.config.mjs', 'next.config.js']

export function findNextConfig(cwd: string): string | null {
  for (const name of NEXT_CONFIG_NAMES) if (fs.existsSync(path.join(cwd, name))) return path.join(cwd, name)
  return null
}

/** Next.js or Vite? Some Next.js projects also have a vite.config, for their tests. */
export function isNextProject(cwd: string, pkg: any): boolean {
  return !!(pkg?.dependencies?.next ?? pkg?.devDependencies?.next) || (!!findNextConfig(cwd) && !findViteConfig(cwd))
}

/** Wraps what next.config exports in withWhatsThis(...). Returns null when it can't do that safely. */
export function wrapNextConfig(code: string, explain: ExplainChoice = 'auto'): string | null {
  let body: any[]
  try { body = parse(code, { sourceType: 'unambiguous', plugins: ['typescript'] }).program.body } catch { return null }
  const exported = body.find((n) => n.type === 'ExportDefaultDeclaration')?.declaration
  // The last module.exports = ... is the one that counts.
  const assigned = body.filter((n) => n.type === 'ExpressionStatement' && n.expression.type === 'AssignmentExpression' &&
    code.slice(n.expression.left.start, n.expression.left.end) === 'module.exports').at(-1)?.expression.right
  const value = exported ?? assigned
  if (!value || value.type === 'ClassDeclaration') return null
  const options = explain === 'auto' ? '' : `, { explain: { mode: '${explain}' } }`
  // Parentheses around the value are not part of it, so look at the text itself.
  const end = value.extra?.parenthesized ? code.indexOf(')', value.end) + 1 : value.end
  const start = value.extra?.parenthesized ? value.extra.parenStart : value.start
  const wrapped = `${code.slice(0, start)}withWhatsThis(${code.slice(start, end)}${options})${code.slice(end)}`
  const line = exported ? "import withWhatsThis from 'whats-this/next'\n" : "const withWhatsThis = require('whats-this/next')\n"
  const lastImport = body.filter((n) => n.type === 'ImportDeclaration').at(-1)
  // After the imports, or at the top but below lines like "// @ts-check".
  const at = lastImport ? code.indexOf('\n', lastImport.end) + 1 || lastImport.end : /^(#!.*\n|\/\/ @ts.*\n|\s*['"]use strict['"];?\n)*/.exec(code)![0].length
  return `${wrapped.slice(0, at)}${at && wrapped[at - 1] !== '\n' ? '\n' : ''}${line}${wrapped.slice(at)}`
}

const NEW_NEXT_CONFIG = (explain: ExplainChoice) => wrapNextConfig('/** @type {import(\'next\').NextConfig} */\nconst nextConfig = {}\n\nexport default nextConfig\n', explain)!

/** Returns the new config text, or null when it can't safely add the plugin. */
export function addPluginToConfig(code: string, explain: ExplainChoice = 'auto'): string | null {
  const call = explain === 'auto' ? 'whatsThis()' : `whatsThis({ explain: { mode: '${explain}' } })`
  const plugins = /plugins\s*:\s*\[/.exec(code)
  if (!plugins) return null
  const at = plugins.index + plugins[0].length
  const after = code.slice(at)
  // WhatsThis goes first so it sees your code before React's plugin changes it.
  let out = code.slice(0, at) + call + (/^\s*\]/.test(after) ? '' : ', ') + after
  const importLine = "import whatsThis from 'whats-this/vite'\n"
  // Whole import statements, including ones split over several lines.
  const imports = [...out.matchAll(/^import(?:[\s\S]*?from\s*)?['"][^'"]+['"];?[ \t]*$/gm)]
  if (imports.length) {
    const last = imports[imports.length - 1]
    const end = last.index! + last[0].length + 1
    out = out.slice(0, end) + importLine + out.slice(end)
  } else {
    out = importLine + out
  }
  return out
}

function writeJsonMerged(file: string, key: string, value: unknown): boolean {
  let data: any = {}
  if (fs.existsSync(file)) {
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return false }
  }
  data.mcpServers = { ...(data.mcpServers ?? {}), [key]: value }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
  return true
}

function readJson(file: string): any {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

export function init(opts: InitOptions): InitResult {
  const { cwd } = opts
  const messages: string[] = []
  const changed: string[] = []
  const pkgPath = path.join(cwd, 'package.json')
  if (!fs.existsSync(pkgPath)) {
    return { ok: false, changed, messages: ["I couldn't find a package.json here. Run this from your project's main folder (the one with package.json)."] }
  }
  const next = isNextProject(cwd, readJson(pkgPath))
  const configPath = next ? findNextConfig(cwd) ?? path.join(cwd, 'next.config.mjs') : findViteConfig(cwd)
  if (!configPath) {
    return { ok: false, changed, messages: ["I couldn't find a vite.config file or a next.config file. WhatsThis works with React apps that use Vite or Next.js for now."] }
  }

  // 1. vite.config or next.config
  const config = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : null
  if (next) {
    const name = path.basename(configPath)
    const wrapped = config === null ? NEW_NEXT_CONFIG(opts.explain ?? 'auto') : config.includes('whats-this/next') ? config : wrapNextConfig(config, opts.explain)
    if (wrapped === config) {
      messages.push(`WhatsThis is already in ${name}.`)
    } else if (!wrapped) {
      messages.push(`I couldn't find what ${name} exports. Add these two lines yourself:`,
        "  import withWhatsThis from 'whats-this/next'",
        '  export default withWhatsThis(nextConfig)')
    } else {
      fs.writeFileSync(configPath, wrapped)
      changed.push(name)
      messages.push(config === null ? `Made ${name} with WhatsThis in it.` : `Added WhatsThis to ${name}.`)
    }
  } else if (config!.includes('whats-this/vite')) {
    messages.push(`WhatsThis is already in ${path.basename(configPath)}.`)
  } else {
    const added = addPluginToConfig(config!, opts.explain)
    if (!added) {
      messages.push(`I couldn't find the plugins list in ${path.basename(configPath)}. Add these two lines yourself:`,
        "  import whatsThis from 'whats-this/vite'",
        '  plugins: [whatsThis(), react()]')
    } else {
      fs.writeFileSync(configPath, added)
      changed.push(path.basename(configPath))
      messages.push(`Added WhatsThis to ${path.basename(configPath)}.`)
    }
  }

  // 2. package.json
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  if (!pkg.devDependencies?.['whats-this'] && !pkg.dependencies?.['whats-this']) {
    // Next.js reads next.config on your live server too, where devDependencies are often left out.
    const list = next ? 'dependencies' : 'devDependencies'
    pkg[list] = { ...(pkg[list] ?? {}), 'whats-this': `^${opts.version ?? '0.0.1'}` }
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
    changed.push('package.json')
    messages.push(`Added whats-this to your ${list}. Run npm install to download it.`)
  }

  // 3. Coding agents
  if (opts.mcp) {
    const server = { command: 'npx', args: ['whats-this', 'mcp'] }
    if (writeJsonMerged(path.join(cwd, '.mcp.json'), 'whats-this', server)) changed.push('.mcp.json')
    if (writeJsonMerged(path.join(cwd, '.cursor', 'mcp.json'), 'whats-this', server)) changed.push('.cursor/mcp.json')
    messages.push('Connected Claude Code (.mcp.json) and Cursor (.cursor/mcp.json). Ask them "what does the thing I just clicked do?"')
  }

  // 4. Keep keys out of git
  if (opts.explain === 'key') {
    const gi = path.join(cwd, '.gitignore')
    const text = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : ''
    if (!/^(\*\.local|\.env\.local|\.env\*)\s*$/m.test(text)) {
      fs.writeFileSync(gi, text + (text && !text.endsWith('\n') ? '\n' : '') + '.env.local\n')
      changed.push('.gitignore')
    }
    messages.push('Put your key in a file called .env.local, like this: ANTHROPIC_API_KEY=your-key (or OPENAI_API_KEY=...). It stays on your computer and is not committed.')
  }
  if (opts.explain === 'local') messages.push('Install Ollama from ollama.com, then run: ollama pull qwen2.5-coder:7b')

  messages.push('Start your app with npm run dev, hold Alt (Option on Mac) and click anything. If something seems off, run: npx whats-this doctor')
  return { ok: true, messages, changed }
}
