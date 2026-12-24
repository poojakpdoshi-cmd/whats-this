/** Installs WhatsThis into a real Next.js app the way you would (npm pack, npm install), then starts it. */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const REPO = path.resolve(import.meta.dirname, '../..')
const run = (cmd: string, args: string[], cwd: string) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })

export interface NextApp { dir: string; version: string }

let tarball: string | null = null

export function installNextApp(packages: string[] = []): NextApp {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'whats-this-next-')))
  if (!tarball) {
    run('npm', ['run', '--silent', 'build'], REPO)
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'whats-this-pack-'))
    process.on('exit', () => fs.rmSync(out, { recursive: true, force: true }))
    tarball = path.join(out, run('npm', ['pack', '--silent', '--pack-destination', out], REPO).trim().split('\n').pop()!)
  }
  fs.cpSync(path.join(REPO, 'test/fixtures/next-app'), dir, { recursive: true })
  run('npm', ['install', '--no-audit', '--no-fund', tarball, ...packages], dir)
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules/next/package.json'), 'utf8'))
  const major = Number(version.split('.')[0])
  // Older versions call proxy.ts "middleware.ts", and version 14 has no next.config.ts.
  if (major < 16) fs.renameSync(path.join(dir, 'proxy.ts'), path.join(dir, 'middleware.ts'))
  if (major < 15) {
    fs.rmSync(path.join(dir, 'next.config.ts'))
    fs.writeFileSync(path.join(dir, 'next.config.mjs'), "import withWhatsThis from 'whats-this/next'\nexport default withWhatsThis({})\n")
  }
  return { dir, version }
}

export interface Running { url: string; port: number; log: () => string; stop: () => Promise<void> }

export async function startNext(app: NextApp, port: number, args: string[]): Promise<Running> {
  let log = ''
  // Its own process group, so stopping it also stops the server Next.js starts inside.
  const child: ChildProcess = spawn(process.execPath, ['node_modules/next/dist/bin/next', ...args, '-p', String(port)], {
    cwd: app.dir, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: undefined, NEXT_TELEMETRY_DISABLED: '1', OLLAMA_HOST: 'http://127.0.0.1:9' } as NodeJS.ProcessEnv,
  })
  child.stdout!.on('data', (d) => { log += d })
  child.stderr!.on('data', (d) => { log += d })
  const url = `http://localhost:${port}`
  const until = Date.now() + 60_000
  for (;;) {
    if (child.exitCode !== null || Date.now() > until) throw new Error(`Next.js ${app.version} did not start:\n${log}`)
    try { await fetch(`${url}/favicon.ico`, { redirect: 'manual' }); break } catch { await new Promise((r) => setTimeout(r, 200)) }
  }
  return {
    url, port, log: () => log,
    stop: async () => {
      if (child.exitCode !== null) return
      const gone = new Promise((r) => child.once('exit', r))
      try { process.kill(-child.pid!, 'SIGKILL') } catch { child.kill('SIGKILL') }
      await gone
    },
  }
}

export const buildNext = (app: NextApp) => run(process.execPath, ['node_modules/next/dist/bin/next', 'build'], app.dir)
export const removeNextApp = (app?: NextApp) => { if (app) fs.rmSync(app.dir, { recursive: true, force: true, maxRetries: 5 }) }
