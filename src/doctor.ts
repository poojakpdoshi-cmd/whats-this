/**
 * npx whats-this doctor
 * Checks a project's setup and says, in plain words, what works and what to fix.
 */
import fs from 'node:fs'
import path from 'node:path'
import { findNextConfig, findViteConfig, isNextProject } from './init.js'
import { resolveModel } from './explain.js'
import { readEnvFiles } from './env.js'

export { readEnvFiles }

export interface Check {
  status: 'good' | 'warn' | 'bad'
  text: string
}

function readJson(file: string): any {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

const major = (v?: string) => Number(/(\d+)/.exec(v ?? '')?.[1] ?? NaN)

export async function doctor(cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<Check[]> {
  const checks: Check[] = []
  const good = (text: string) => checks.push({ status: 'good', text })
  const warn = (text: string) => checks.push({ status: 'warn', text })
  const bad = (text: string) => checks.push({ status: 'bad', text })

  const nodeMajor = major(process.versions.node)
  if (nodeMajor >= 20) good(`Node.js ${process.versions.node} is new enough.`)
  else bad(`Node.js ${process.versions.node} is too old. WhatsThis needs version 20 or newer from nodejs.org.`)

  const pkg = readJson(path.join(cwd, 'package.json'))
  if (!pkg) { bad("There's no package.json here. Run this from your project's main folder."); return checks }

  const usesNext = isNextProject(cwd, pkg)
  const config = usesNext ? findNextConfig(cwd) : findViteConfig(cwd)
  if (!config) bad(usesNext ? "WhatsThis isn't added yet: there's no next.config file. Run: npx whats-this init" : "There's no vite.config file or next.config file. WhatsThis works with React apps that use Vite or Next.js for now.")
  else if (fs.readFileSync(config, 'utf8').includes(usesNext ? 'whats-this/next' : 'whats-this/vite')) good(`WhatsThis is added to ${path.basename(config)}.`)
  else bad(`WhatsThis isn't in ${path.basename(config)} yet. Run: npx whats-this init`)

  const installed = (name: string) => readJson(path.join(cwd, 'node_modules', name, 'package.json'))?.version as string | undefined
  if (installed('whats-this') || fs.existsSync(path.join(cwd, 'node_modules', 'whats-this'))) good('The whats-this package is installed.')
  else if (pkg.devDependencies?.['whats-this'] || pkg.dependencies?.['whats-this']) warn('whats-this is listed but not downloaded yet. Run: npm install')

  const react = installed('react') ?? pkg.dependencies?.react
  if (!react) bad("React isn't installed. WhatsThis explains React apps for now.")
  else if (major(react) >= 18) good(`React ${react.replace(/^[^\d]*/, '')} is supported.`)
  else warn(`React ${react} is older than version 18. The card may miss which parts drew an element.`)

  const nextVersion = installed('next') ?? pkg.dependencies?.next
  if (usesNext && nextVersion && Number.isFinite(major(nextVersion))) {
    if (major(nextVersion) < 14) bad(`Next.js ${nextVersion} is too old. WhatsThis works with version 14 and newer.`)
    else if (major(nextVersion) === 14 && /--turbo/.test(pkg.scripts?.dev ?? '')) bad(`Next.js 14 with --turbo doesn't work with WhatsThis. Take --turbo out of the "dev" line in package.json, or move to Next.js 15.`)
    else good(`Next.js ${nextVersion.replace(/^[^\d]*/, '')} is supported.`)
  }

  const vite = usesNext ? undefined : installed('vite') ?? pkg.devDependencies?.vite
  if (vite && major(vite) < 5) warn(`Vite ${vite} is older than version 5. WhatsThis is tested on Vite 5 and 6.`)

  const merged = { ...readEnvFiles(cwd), ...env }
  const model = await resolveModel({}, merged)
  if (model.mode === 'key') {
    good(`Explanations: ${model.label}. The card asks before sending code.`)
    const gi = fs.existsSync(path.join(cwd, '.gitignore')) ? fs.readFileSync(path.join(cwd, '.gitignore'), 'utf8') : ''
    const keyFiles = ['.env', '.env.local'].filter((f) => fs.existsSync(path.join(cwd, f)) && /API_KEY\s*=/.test(fs.readFileSync(path.join(cwd, f), 'utf8')))
    for (const f of keyFiles) {
      const ignored = gi.split(/\r?\n/).some((l) => l.trim() === f || l.trim() === '*.local' && f.endsWith('.local') || l.trim() === '.env*')
      if (!ignored) bad(`Your API key is in ${f}, but git doesn't ignore that file, so it could be shared by accident. Add ${f} to .gitignore.`)
    }
  } else if (model.mode === 'local') {
    good(`Explanations: ${model.label}. Nothing leaves your computer.`)
  } else {
    warn('Explanations: no AI model found, so cards are built from your code alone. For free AI explanations, install Ollama and run: ollama pull qwen2.5-coder:7b')
  }

  const mcp = readJson(path.join(cwd, '.mcp.json'))?.mcpServers?.['whats-this'] || readJson(path.join(cwd, '.cursor', 'mcp.json'))?.mcpServers?.['whats-this']
  if (mcp) good('Claude Code or Cursor can ask WhatsThis about your clicks.')

  return checks
}

export function formatChecks(checks: Check[]): string {
  const mark = { good: '✓', warn: '!', bad: '✗' }
  const lines = checks.map((c) => `${mark[c.status]} ${c.text}`)
  const bads = checks.filter((c) => c.status === 'bad').length
  lines.push('', bads ? `${bads} thing${bads === 1 ? '' : 's'} to fix before WhatsThis works.` : 'All set. Start your app with npm run dev, hold Alt and click anything.')
  return lines.join('\n')
}
