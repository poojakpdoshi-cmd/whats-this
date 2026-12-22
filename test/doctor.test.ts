import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { doctor, formatChecks, readEnvFiles } from '../src/doctor'

const project = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-doctor-'))
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}
const noModel = { OLLAMA_HOST: 'http://127.0.0.1:9' }
const texts = async (dir: string, env: NodeJS.ProcessEnv = noModel) => (await doctor(dir, env)).map((c) => `${c.status}: ${c.text}`)

describe('npx whats-this doctor', () => {
  it('says what is set up and what is missing, in plain words', async () => {
    const dir = project({
      'package.json': JSON.stringify({ dependencies: { react: '^19.0.0' }, devDependencies: { vite: '^6.0.0', 'whats-this': '^0.1.0' } }),
      'vite.config.ts': "import whatsThis from 'whats-this/vite'\nexport default { plugins: [whatsThis()] }",
      'node_modules/react/package.json': '{"version":"19.1.0"}',
    })
    const out = await texts(dir)
    expect(out).toContain('good: WhatsThis is added to vite.config.ts.')
    expect(out).toContain('warn: whats-this is listed but not downloaded yet. Run: npm install')
    expect(out).toContain('good: React 19.1.0 is supported.')
    expect(out.some((l) => l.startsWith('warn: Explanations: no AI model found'))).toBe(true)
  })

  it('catches a project that is not set up', async () => {
    expect(await texts(project({}))).toContain("bad: There's no package.json here. Run this from your project's main folder.")
    const old = await texts(project({ 'package.json': JSON.stringify({ dependencies: { react: '^17.0.2' } }), 'vite.config.js': 'export default {}' }))
    expect(old).toContain("bad: WhatsThis isn't in vite.config.js yet. Run: npx whats-this init")
    expect(old).toContain('warn: React ^17.0.2 is older than version 18. The card may miss which parts drew an element.')
  })

  it('warns when an API key file is not ignored by git', async () => {
    const dir = project({ 'package.json': '{}', 'vite.config.ts': "import w from 'whats-this/vite'", '.env': 'ANTHROPIC_API_KEY=abc123' })
    const out = await texts(dir, {})
    expect(out.some((l) => l.startsWith('good: Explanations: Anthropic'))).toBe(true)
    expect(out).toContain("bad: Your API key is in .env, but git doesn't ignore that file, so it could be shared by accident. Add .env to .gitignore.")
    fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n')
    expect((await texts(dir, {})).some((l) => l.includes("git doesn't ignore"))).toBe(false)
    expect(formatChecks(await doctor(dir, {}))).toMatch(/1 thing to fix|All set|things to fix/)
  })

  it('reads .env files like Vite', () => {
    const dir = project({ '.env': 'A=1\nexport B="two"\n# comment', '.env.local': "A=override\nC='3'" })
    expect(readEnvFiles(dir)).toEqual({ A: 'override', B: 'two', C: '3' })
  })

  it('runs from the command line', () => {
    const repo = fileURLToPath(new URL('..', import.meta.url))
    execSync('npx tsc -p tsconfig.json', { cwd: repo })
    let out = ''
    try { execSync(`node ${repo}/dist/cli.js doctor`, { cwd: project({}), env: { ...process.env, ...noModel } }) } catch (e: any) { out = e.stdout.toString() }
    expect(out).toContain("✗ There's no package.json here.")
    expect(out).toContain('1 thing to fix before WhatsThis works.')
  }, 60_000)
})
