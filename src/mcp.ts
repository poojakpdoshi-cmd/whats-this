/**
 * WhatsThis MCP server, for coding agents that speak MCP (Claude Code, Cursor, ...).
 * The agent you already use explains your clicks, so there's no extra cost.
 *
 *   npx whats-this mcp      (run from your project folder; your agent starts it for you)
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { readClicks, type StoredClick } from './clicks.js'
import { traceElement } from './trace.js'
import { fixContext } from './context.js'
import { readNote, type CheckNote, type ProblemNote } from './notes.js'
import { gatherCode, riskChecks, type ElementFacts } from './explain.js'

const GUIDE = 'Explain it to the person in plain, friendly words for a beginner who built the app with AI help: what it is for, what happens step by step, where the data goes, and what could break with a simple fix. Base the answer on the facts and code below.'

/** Everything an agent needs about one element, as readable text. */
export function describeForAgent(root: string, loc: string, facts?: ElementFacts, live: string[] = [], at?: string, form?: string): string {
  const trace = traceElement(root, loc, form)
  if (!trace) return `WhatsThis could not read ${loc}. The file may have moved since it was clicked.`
  const lines: string[] = []
  const what = facts ? `${facts.kind}${facts.label ? ` that says "${facts.label}"` : ''}` : 'an element'
  lines.push(`Clicked: ${what}${at ? ` (at ${at})` : ''}`)
  lines.push(`Code: ${trace.file}, line ${trace.line}`)
  if (facts?.components.length) lines.push(`Drawn by: ${facts.components.join(' > ')}`)
  if (trace.handlers.length) {
    for (const h of trace.handlers) {
      lines.push(`${h.event}:`)
      for (const s of h.steps) lines.push(`${'  '.repeat(s.depth + 1)}- ${s.text}${s.file ? ` [${s.file}:${s.line}]` : ''}`)
    }
  } else lines.push('No event handlers on it: it only shows things.')
  if (live.length) lines.push('What really happened when it was run:', ...live.map((l) => `  ${l}`))
  const risks = riskChecks(root, trace)
  if (risks.length) lines.push('Risks WhatsThis spotted:', ...risks.map((r) => `  - ${r}`))
  lines.push(`Files involved: ${trace.files.join(', ')}`)
  const { code } = gatherCode(root, trace)
  lines.push('', 'Code behind it (secrets replaced with [hidden]):', '```', code, '```')
  return lines.join('\n')
}

export function createMcpServer(root: string): McpServer {
  const server = new McpServer({ name: 'whats-this', version: '0.0.1' })
  const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] })

  server.registerTool('whatsthis_last_click', {
    title: 'What did I just click?',
    description: `The element the person last Alt + clicked in their running app with WhatsThis, with the steps behind it, real results, risks and code. Use this when they ask about "this button", "what I clicked" or "what does this do". ${GUIDE}`,
    inputSchema: {},
  }, async () => {
    const [last] = readClicks(root)
    if (!last) return text('Nothing has been clicked yet. Ask the person to run their app (npm run dev), hold Alt (Option on Mac) and click the part they want to understand.')
    return text(describeForAgent(root, last.loc, last.facts, last.live, last.at, last.form))
  })

  server.registerTool('whatsthis_recent_clicks', {
    title: 'Recent clicks',
    description: 'The last 10 elements the person clicked with WhatsThis, newest first. Use the location with whatsthis_explain to look at one.',
    inputSchema: {},
  }, async () => {
    const clicks = readClicks(root)
    if (!clicks.length) return text('Nothing has been clicked yet.')
    return text(clicks.map((c: StoredClick, i) => `${i + 1}. ${c.facts.kind}${c.facts.label ? ` "${c.facts.label}"` : ''} at ${c.loc} (${c.at})`).join('\n'))
  })

  server.registerTool('whatsthis_explain', {
    title: 'Explain a part of the app',
    description: `Facts and code behind any element, given its location like "src/App.tsx:20:5". ${GUIDE}`,
    inputSchema: { loc: z.string().describe('File, line and column, like src/App.tsx:20:5') },
  }, async ({ loc }) => text(describeForAgent(root, loc)))

  server.registerTool('whatsthis_problem', {
    title: 'What is wrong?',
    description: 'The problem the person last reported or copied with WhatsThis, with only the code lines, results and edit behind it. Use this first when they say "fix this", "it broke" or "something is wrong". It is much smaller than reading the files, so read more only if you need it.',
    inputSchema: {},
  }, async () => {
    const p = readNote<ProblemNote>(root, 'problem')
    if (!p) return text('No problem has been reported yet. Ask the person to hold Alt (Option on Mac), click the part that is wrong, and press "Something\'s wrong with this".')
    return text(fixContext(root, p.loc ? traceElement(root, p.loc, p.form) : null, p.facts, p).text)
  })

  server.registerTool('whatsthis_break_check', {
    title: 'What did the last edit break?',
    description: 'The last Break check: what each part of the page did before an edit and what it does now, with the edit itself. Use it after you changed code and the person ran a check, or when they ask what broke.',
    inputSchema: {},
  }, async () => {
    const c = readNote<CheckNote>(root, 'check')
    if (!c) return text('No check has been run yet. Ask the person to press the WhatsThis button in the corner of their app, "Remember how it works now" before an edit and "See what broke" after it.')
    const found = c.findings.filter((f) => f.level !== 'new')
    if (!found.length) return text(`Everything on ${c.path} still works as before (checked at ${c.at}).`)
    const words: Record<string, string> = { broke: 'STOPPED WORKING', changed: 'CHANGED' }
    return text([`Checked ${c.path} at ${c.at}.`, ...found.map((f) => `${words[f.level] ?? f.level}: ${f.what}${f.loc ? ` [${f.loc}]` : ''}\n${f.lines.map((l) => `  - ${l}`).join('\n')}`), ...(c.edit ? ['The edit:', c.edit] : [])].join('\n'))
  })

  return server
}

export async function runMcp(root = process.cwd()): Promise<void> {
  await createMcpServer(root).connect(new StdioServerTransport())
}
