#!/usr/bin/env node
import { createInterface } from 'node:readline/promises'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { init, type ExplainChoice } from './init.js'

const HELP = `WhatsThis: click anything in your app and learn the code behind it.

  npx whats-this init     Add WhatsThis to this React project (Vite or Next.js)
      --yes               Use the defaults, ask nothing
      --mcp               Also connect Claude Code and Cursor
      --explain=off|local|key|auto
  npx whats-this doctor   Check the setup and say what to fix
  npx whats-this tokens src/App.tsx:20:5
                          How many tokens a fix prompt for that part takes, and what the whole files take
  npx whats-this mcp      Start the MCP server (your coding agent runs this)
`

function version(): string {
  try { return JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')).version } catch { return '0.0.1' }
}

async function ask(question: string, choices: string[]): Promise<number> {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    console.log(question)
    choices.forEach((c, i) => console.log(`  ${i + 1}) ${c}`))
    const answer = await rl.question('Pick a number (press Enter for 1): ')
    const n = Number(answer.trim() || '1')
    return Number.isInteger(n) && n >= 1 && n <= choices.length ? n - 1 : 0
  } finally {
    rl.close()
  }
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const [command, ...rest] = argv
  if (command === 'mcp') {
    const { runMcp } = await import('./mcp.js')
    await runMcp(process.cwd())
    return 0
  }
  if (command === 'doctor') {
    const { doctor, formatChecks } = await import('./doctor.js')
    const checks = await doctor(process.cwd())
    console.log(formatChecks(checks))
    return checks.some((c) => c.status === 'bad') ? 1 : 0
  }
  if (command === 'tokens') {
    const { traceElement } = await import('./trace.js')
    const { fixContext } = await import('./context.js')
    const trace = traceElement(process.cwd(), rest[0] ?? '')
    if (!trace) { console.log('Give a place in your code, like src/App.tsx:20:5 (file, line, column).'); return 1 }
    const c = fixContext(process.cwd(), trace, { kind: 'a part of the page', label: '', components: [] }, { problem: '' })
    console.log(`Small fix prompt: about ${c.tokens} tokens\nThe whole files:  about ${c.wholeTokens} tokens (${c.files.join(', ')})\nBoth counted the same way: characters divided by 4.`)
    if (rest.includes('--show')) console.log(`\n${c.text}`)
    return 0
  }
  if (command !== 'init') {
    console.log(HELP)
    return command && command !== '--help' && command !== 'help' ? 1 : 0
  }
  const flag = (name: string) => rest.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  const yes = !!flag('yes') || !process.stdin.isTTY
  let explain = (flag('explain')?.split('=')[1] as ExplainChoice | undefined) ?? undefined
  let mcp = !!flag('mcp')
  if (!yes && !explain) {
    const pick = await ask('How should WhatsThis explain things?', [
      'Automatically: use my API key if I add one, or Ollama if it is running, else no AI',
      'No AI (free, works right away)',
      'A free AI model on my computer (Ollama)',
      'My own API key (Anthropic, OpenAI, ...)',
    ])
    explain = (['auto', 'off', 'local', 'key'] as const)[pick]
  }
  if (!yes && !flag('mcp')) {
    mcp = (await ask('Do you use Claude Code or Cursor? WhatsThis can let them explain what you click.', ['Yes, connect them', 'No'])) === 0
  }
  const result = init({ cwd: process.cwd(), explain: explain ?? 'auto', mcp, version: version() })
  for (const m of result.messages) console.log(m)
  return result.ok ? 0 : 1
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === (await import('node:fs')).realpathSync(process.argv[1])
if (isMain) main().then((code) => { if (code) process.exitCode = code })
