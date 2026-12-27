/**
 * WhatsThis MCP server, for coding agents that speak MCP (Claude Code, Cursor, ...).
 * The agent you already use explains your clicks, so there's no extra cost.
 *
 *   npx whats-this mcp      (run from your project folder; your agent starts it for you)
 */
import { aboutFile, aboutText } from './about.js'
import { packageCheck, packageText } from './pkgcheck.js'
import { todoPrompt, todoText, whatNext } from './todo.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { readClicks, type StoredClick } from './clicks.js'
import { traceElement } from './trace.js'
import { fixContext } from './context.js'
import { launchCheck, launchText } from './audit.js'
import { appMap, mapMarkdown } from './map.js'
import { dataReport, dataText } from './privacy.js'
import { safetyCheck, safetyText } from './safety.js'
import { settingsReport, settingsText } from './settings.js'
import { moneyReport, moneyText } from './money.js'
import { leftovers, leftoverText } from './leftovers.js'
import { usesLines, usesOf } from './uses.js'
import { PAGE_CHECKS } from './report.js'
import { hitsText, whereIs } from './search.js'
import { changesText, describeEdit } from './changes.js'
import { readLastEdit } from './history.js'
import { explainCrash } from './crash.js'
import { readNote, type CheckNote, type ErrorNote, type PageCheckNote, type ProblemNote } from './notes.js'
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
  for (const h of trace.before ?? []) lines.push(`Where its data comes from. ${h.event}:`, ...h.steps.map((s) => `${'  '.repeat(s.depth + 1)}- ${s.text}${s.file ? ` [${s.file}:${s.line}]` : ''}`))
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

  server.registerTool('whatsthis_error', {
    title: 'Why did it crash?',
    description: 'The last error the running app had, in plain words, with the file, the line and only the code around it. Use this first when the person says "it crashed", "white screen" or "there is an error".',
    inputSchema: {},
  }, async () => {
    const e = readNote<ErrorNote>(root, 'error')
    if (!e) return text('No error has been explained yet. Ask the person to press the WhatsThis button when it says that something went wrong.')
    const c = explainCrash(root, e.message, e.frames)
    return text(`Seen on ${e.path} at ${e.at}.\n\n${c.prompt}`)
  })

  server.registerTool('whatsthis_last_edit', {
    title: 'What did the last edit change?',
    description: 'The last edit to the code in plain words, file by file, with things worth a second look (a removed button, a lost server call, a renamed field that other files still use). Use it after you changed code, to check yourself and to tell the person what changed.',
    inputSchema: {},
  }, async () => {
    const edit = readLastEdit(root)
    return text(edit?.length ? changesText(describeEdit(root, edit)) : 'No edit has been noticed yet. WhatsThis notices edits while the app runs (npm run dev) and its page has been opened once.')
  })

  server.registerTool('whatsthis_launch_check', {
    title: 'Is it ready to launch?',
    description: 'What to fix before other people use this app, read from the code: keys in the code, links to pages that do not exist, buttons that do nothing, addresses that only work on this computer, filler text, missing error messages. Use it when they ask "is it ready", "can I publish it" or "what is missing".',
    inputSchema: {},
  }, async () => text(launchText(launchCheck(root))))

  server.registerTool('whatsthis_next', {
    title: 'What should I do next?',
    description: 'The three things that matter most right now in this app, worst first, with files, lines and what to change. It puts the launch check, the open doors, costs, settings and the last checks in the browser together, and says what was fixed since the last look. Use it when they ask "what now", "what is missing" or "improve my app", and again after you fixed something. Fix one at a time and wait for their yes.',
    inputSchema: {},
  }, async () => { const r = whatNext(root); return text(`${todoText(root, r)}${r.top.length ? `\n\n${todoPrompt(r.top)}` : ''}`) })

  server.registerTool('whatsthis_about_file', {
    title: 'What is this file?',
    description: 'What a file is for, in plain words: what it shows, what it calls, which pages and files use it, and whether it can be deleted. Takes a path or just a name like "useAuth" or "package.json". Use it before you change a file, to see what else changes along, and when they ask what a file is.',
    inputSchema: { name: z.string().describe('A path or a name, like src/hooks/useAuth.ts or useAuth') },
  }, async ({ name }) => { const a = aboutFile(root, name); return text(a ? aboutText(a) : `There is no file like "${name.slice(0, 80)}" in this project.`) })

  server.registerTool('whatsthis_check_package', {
    title: 'Is this package real?',
    description: 'Asks npm if a package exists, how many people use it, how old it is, and if its name is a trick on a well-known one. Use it before you add any package to the project. Only the name is sent.',
    inputSchema: { name: z.string().describe('The package name, like zustand') },
  }, async ({ name }) => text(packageText(await packageCheck(name))))

  server.registerTool('whatsthis_app_map', {
    title: 'Map of the app',
    description: 'Every page with its file, its parts, its server calls and its data, plus files used on several pages. Much smaller than reading the project. Use it to get to know the app before a bigger change.',
    inputSchema: {},
  }, async () => text(mapMarkdown(appMap(root))))

  server.registerTool('whatsthis_where_is', {
    title: 'Where is it in the code?',
    description: 'Finds the part of the page and the code behind ordinary words, like "pay button" or "menu at the top". Returns files, lines and what each part does. Use it before searching the files yourself.',
    inputSchema: { words: z.string().describe('What the person calls it, like "the pay button"') },
  }, async ({ words }) => text(hitsText(whereIs(root, words))))

  server.registerTool('whatsthis_personal_data', {
    title: 'What does the app know about people?',
    description: 'Which personal details the app asks for, where they are kept and which outside services get something, with files and lines. Use it for a privacy page, or when they ask where the data goes.',
    inputSchema: {},
  }, async () => text(dataText(dataReport(root))))

  server.registerTool('whatsthis_who_can_get_in', {
    title: 'Who can get in?',
    description: 'Open doors read from the code: database tables without rules (Supabase, Firebase), server addresses that change data without a login check, passwords checked in the browser, text glued into database commands. Also lists who can use each table and address. Use it before launch, after you add a table or an API route, and when they ask if the app is safe.',
    inputSchema: {},
  }, async () => text(safetyText(safetyCheck(root))))

  server.registerTool('whatsthis_settings', {
    title: 'Which settings does the app need?',
    description: 'Every name the code reads from .env, whether it has a value (never the value itself), what is missing, and names that can not work in the browser the way they are written. Use it when a key "is undefined", when the live app does not work but the local one does, or before they put the app online.',
    inputSchema: {},
  }, async () => text(settingsText(settingsReport(root))))

  server.registerTool('whatsthis_costs', {
    title: 'What could cost money?',
    description: 'Paid services the code uses, and calls that run too often: loops without end, timers, a call for every letter typed. Use it when they ask about costs or a high bill.',
    inputSchema: {},
  }, async () => text(moneyText(moneyReport(root))))

  server.registerTool('whatsthis_leftovers', {
    title: 'What can be thrown away?',
    description: 'Files, functions, packages and pictures that nothing seems to use, and files that are nearly the same. Use it for a clean-up. Check each one before you delete it.',
    inputSchema: {},
  }, async () => text(leftoverText(leftovers(root))))

  server.registerTool('whatsthis_what_uses_this', {
    title: 'What else uses this?',
    description: 'The pages and places that change along when you change one part, given its location like "src/App.tsx:20:5". Use it before you edit a shared part.',
    inputSchema: { loc: z.string().describe('File, line and column, like src/App.tsx:20:5') },
  }, async ({ loc }) => { const u = usesOf(root, loc); return text(u ? [`${u.file}${u.component ? `, in ${u.component}` : ''}`, ...usesLines(u)].join('\n') : `WhatsThis could not read ${loc}.`) })

  server.registerTool('whatsthis_page_checks', {
    title: 'Pages, forms, phone, easy-to-use, speed, sharing and "what if" checks',
    description: 'What the person\'s last checks in the browser found: do all pages open, do the forms cope with odd input, does the page fit a phone, can everyone use it, what makes it slow, how its shared link looks, and what happens when the server fails, is slow, sends nothing or says they are logged out. Use it when they ask you to fix those.',
    inputSchema: {},
  }, async () => {
    const all = readNote<PageCheckNote>(root, 'pagechecks') ?? {}
    const names = PAGE_CHECKS
    const out = (Object.keys(names) as (keyof typeof names)[]).filter((k) => all[k]).map((k) => {
      const c = all[k]!
      return `${names[k]} Checked ${c.path} at ${c.at}.\n${c.findings.length ? c.findings.map((f) => `- ${f.what}${f.loc ? ` [${f.loc}]` : ''}: ${f.lines.join(' ')}`).join('\n') : 'Nothing found.'}`
    })
    return text(out.length ? out.join('\n\n') : 'None of these checks has been run yet. Ask the person to press the WhatsThis button in the corner of their app and pick one under "Check it before others use it".')
  })

  return server
}

export async function runMcp(root = process.cwd()): Promise<void> {
  await createMcpServer(root).connect(new StdioServerTransport())
}
