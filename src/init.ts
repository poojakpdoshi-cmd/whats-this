/**
 * npx whats-this init
 * Adds WhatsThis to a React + Vite project in one step:
 *  - adds whatsThis() to vite.config
 *  - adds whats-this to devDependencies
 *  - optionally connects Claude Code (.mcp.json) and Cursor (.cursor/mcp.json)
 *  - makes sure .env.local (where an API key would go) is not committed
 */
import fs from 'node:fs'
import path from 'node:path'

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

export function init(opts: InitOptions): InitResult {
  const { cwd } = opts
  const messages: string[] = []
  const changed: string[] = []
  const pkgPath = path.join(cwd, 'package.json')
  if (!fs.existsSync(pkgPath)) {
    return { ok: false, changed, messages: ["I couldn't find a package.json here. Run this from your project's main folder (the one with package.json)."] }
  }
  const configPath = findViteConfig(cwd)
  if (!configPath) {
    return { ok: false, changed, messages: ["I couldn't find a vite.config file. WhatsThis works with React apps that use Vite for now."] }
  }

  // 1. vite.config
  const config = fs.readFileSync(configPath, 'utf8')
  if (config.includes('whats-this/vite')) {
    messages.push(`WhatsThis is already in ${path.basename(configPath)}.`)
  } else {
    const next = addPluginToConfig(config, opts.explain)
    if (!next) {
      messages.push(`I couldn't find the plugins list in ${path.basename(configPath)}. Add these two lines yourself:`,
        "  import whatsThis from 'whats-this/vite'",
        '  plugins: [whatsThis(), react()]')
    } else {
      fs.writeFileSync(configPath, next)
      changed.push(path.basename(configPath))
      messages.push(`Added WhatsThis to ${path.basename(configPath)}.`)
    }
  }

  // 2. package.json
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  if (!pkg.devDependencies?.['whats-this'] && !pkg.dependencies?.['whats-this']) {
    pkg.devDependencies = { ...(pkg.devDependencies ?? {}), 'whats-this': `^${opts.version ?? '0.0.1'}` }
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
    changed.push('package.json')
    messages.push('Added whats-this to your devDependencies. Run npm install to download it.')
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
