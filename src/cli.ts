#!/usr/bin/env node
import { createInterface } from 'node:readline/promises'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { init, type ExplainChoice } from './init.js'

const HELP = `WhatsThis: click anything in your app and learn the code behind it.

  npx whats-this init     Add WhatsThis to this React project (Vite or Next.js)
      --yes               Use the defaults, ask nothing
      --mcp               Also connect Claude Code and Cursor
      --explain=off|local|key|auto
  npx whats-this doctor   Check the setup and say what to fix
  npx whats-this next     What should I do next? The three things that matter most (--prompt: a message for your AI)
  npx whats-this help slow
                          Find the right command with your own words
  npx whats-this error "..."
                          Explain an error from the terminal or your host (or: npm run build 2>&1 | npx whats-this error)
  npx whats-this file useAuth
                          What is this file, who uses it, and can I delete it?
  npx whats-this package some-name
                          Is this package real, before you install it? (asks npm, sends only the name)
  npx whats-this hidden   What you marked as "not a problem"
  npx whats-this check    Is it ready to launch? Lists what to fix first (add --strict to fail a build on it)
  npx whats-this map      A map of your app: pages, parts, server calls, data (--out=MAP.md saves it)
  npx whats-this where pay button
                          Find the code behind ordinary words
  npx whats-this changes  What the last edit changed, in plain words
  npx whats-this data     What your app knows about people, where it is kept and who else gets it
  npx whats-this safe     Who can get in? Database rules, server addresses, passwords (--strict fails a build)
  npx whats-this settings Which settings (.env) your app needs, and what is missing (--save makes .env.example)
  npx whats-this money    What could cost you money: paid services, and calls that run too often
  npx whats-this leftovers
                          Files, code and packages that nothing uses
  npx whats-this totry    A list of things to try yourself, made for this app
  npx whats-this report   Everything on one page (--out=report.html)
  npx whats-this readme   A README made from your code (--out=README.md)
  npx whats-this notes    Notes for your AI (--out=AGENTS.md)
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
  if (command === 'next') {
    const { todoPrompt, todoText, whatNext } = await import('./todo.js')
    const r = whatNext(process.cwd(), !rest.includes('--prompt'))
    console.log(rest.includes('--prompt') ? todoPrompt(r.top) : todoText(process.cwd(), r))
    return 0
  }
  if (command === 'error') {
    const { explainPasted, pastedText } = await import('./crash.js')
    let log = rest.filter((a) => a !== '--prompt').join(' ')
    if (!log && !process.stdin.isTTY) { const parts: Buffer[] = []; for await (const c of process.stdin) parts.push(Buffer.from(c)); log = Buffer.concat(parts).toString('utf8') }
    if (!log.trim()) { console.log('Put the message behind it, like: npx whats-this error "Port 5173 is in use"\nOr send a whole log: npm run build 2>&1 | npx whats-this error'); return 1 }
    const c = explainPasted(process.cwd(), log)
    console.log(rest.includes('--prompt') ? c.prompt : pastedText(c))
    return 0
  }
  if (command === 'file') {
    const { aboutFile, aboutText, filesNamed } = await import('./about.js')
    if (!rest.length) { console.log('Say which one, like: npx whats-this file useAuth'); return 1 }
    const about = aboutFile(process.cwd(), rest.join(' '))
    const others = filesNamed(process.cwd(), rest.join(' ')).slice(1)
    console.log(about ? aboutText(about) + (others.length ? `\n\nThe name also fits: ${others.join(', ')}` : '') : `There is no file like "${rest.join(' ')}" here.`)
    return about ? 0 : 1
  }
  if (command === 'package') {
    const { packageCheck, packageText } = await import('./pkgcheck.js')
    if (!rest.length) { console.log('Say which one, like: npx whats-this package zustand'); return 1 }
    const v = await packageCheck(rest.join(' '))
    console.log(packageText(v))
    return v.level === 'bad' ? 1 : 0
  }
  if (command === 'hidden') {
    const { hiddenText, hide } = await import('./hidden.js')
    const back = rest.find((a) => a.startsWith('--show='))?.slice(7)
    if (back) console.log(hide(process.cwd(), back, '', true) ? 'It shows up in the checks again.' : 'Nothing is hidden under that code.')
    else console.log(hiddenText(process.cwd()))
    return 0
  }
  if (command === 'check') {
    const { launchCheck, launchText } = await import('./audit.js')
    const items = launchCheck(process.cwd())
    console.log(launchText(items))
    return rest.includes('--strict') && items.some((i) => i.level === 'fix') ? 1 : 0
  }
  if (command === 'map') {
    const { appMap, mapMarkdown } = await import('./map.js')
    const text = mapMarkdown(appMap(process.cwd()), process.cwd().split(/[\\/]/).pop())
    const out = rest.find((a) => a.startsWith('--out='))?.slice(6)
    if (!out) { console.log(text); return 0 }
    if (existsSync(out) && !readFileSync(out, 'utf8').startsWith('# Map of ')) { console.log(`${out} is there already and isn't a map, so it was left alone. Pick another name.`); return 1 }
    writeFileSync(out, text); console.log(`Saved ${out}.`)
    return 0
  }
  if (command === 'data') {
    const { dataReport, dataText } = await import('./privacy.js')
    console.log(dataText(dataReport(process.cwd()), process.cwd().split(/[\\/]/).pop()))
    return 0
  }
  if (command === 'safe') {
    const { safetyCheck, safetyText } = await import('./safety.js')
    const r = safetyCheck(process.cwd())
    console.log(safetyText(r))
    return rest.includes('--strict') && r.items.some((i) => i.level === 'fix') ? 1 : 0
  }
  if (command === 'settings') {
    const { envExample, settingsReport, settingsText } = await import('./settings.js')
    const r = settingsReport(process.cwd())
    console.log(settingsText(r))
    if (!rest.includes('--save')) return 0
    const { saveNew } = await import('./handover.js')
    const problem = saveNew(process.cwd(), '.env.example', envExample(r))
    console.log(`\n${problem ? '.env.example is there already, so it was left alone.' : 'Saved .env.example, with names only.'}`)
    return problem ? 1 : 0
  }
  if (command === 'money') { const { moneyReport, moneyText } = await import('./money.js'); console.log(moneyText(moneyReport(process.cwd()))); return 0 }
  if (command === 'leftovers') { const { leftovers, leftoverText } = await import('./leftovers.js'); console.log(leftoverText(leftovers(process.cwd()))); return 0 }
  if (command === 'totry') { const { checklistText, thingsToTry } = await import('./checklist.js'); console.log(checklistText(thingsToTry(process.cwd()), process.cwd().split(/[\\/]/).pop())); return 0 }
  if (command === 'readme' || command === 'notes') {
    const { agentNotes, readmeText, saveNew } = await import('./handover.js')
    const text = (command === 'readme' ? readmeText : agentNotes)(process.cwd())
    const out = rest.find((a) => a.startsWith('--out='))?.slice(6)
    if (!out) { console.log(text); return 0 }
    const problem = saveNew(process.cwd(), out, text)
    console.log(problem ?? `Saved ${out}.`)
    return problem ? 1 : 0
  }
  if (command === 'report') {
    const { healthReport } = await import('./report.js')
    const out = rest.find((a) => a.startsWith('--out='))?.slice(6) ?? 'health-report.html'
    if (existsSync(out) && !readFileSync(out, 'utf8').includes('<title>Health report: ')) { console.log(`${out} is there already and isn't a report, so it was left alone. Pick another name.`); return 1 }
    writeFileSync(out, healthReport(process.cwd())); console.log(`Saved ${out}. Send it only to people you trust: it lists what is still open.`)
    return 0
  }
  if (command === 'where') {
    const { whereIs, hitsText } = await import('./search.js')
    if (!rest.length) { console.log('Say what you are looking for, like: npx whats-this where pay button'); return 1 }
    const hits = whereIs(process.cwd(), rest.join(' '))
    console.log(hitsText(hits))
    return hits.length ? 0 : 1
  }
  if (command === 'changes') {
    const { readLastEdit } = await import('./history.js')
    const { describeEdit, changesText } = await import('./changes.js')
    const edit = readLastEdit(process.cwd())
    console.log(edit?.length ? changesText(describeEdit(process.cwd(), edit)) : 'No edit noticed yet. WhatsThis notices edits while your app runs (npm run dev) and you have opened it once.')
    return 0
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
    // "help slow", or a command that doesn't exist.
    const words = command === 'help' ? rest.join(' ') : command?.startsWith('-') ? '' : argv.join(' ')
    if (words) {
      const { findTools, TOOLS } = await import('./finder.js')
      const hits = findTools(words)
      const line = (t: { name: string; about: string; cli?: string }) => `  ${t.name}\n    ${t.about}.\n    ${t.cli ? `npx whats-this ${t.cli}` : 'In your running app: press the WhatsThis button.'}`
      console.log(hits.length ? `For "${words}":\n${hits.map(line).join('\n')}` : `WhatsThis has nothing for "${words}". All of it: npx whats-this help`)
      return command === 'help' || TOOLS.some((t) => t.cli === command) ? 0 : 1
    }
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
