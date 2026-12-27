/**
 * Turns the facts WhatsThis found (element, steps, real events, code) into a
 * short plain-words explanation. Three ways, chosen by the user:
 *  - local:  a model on this computer through Ollama. Free, nothing leaves the laptop.
 *  - key:    the user's own API key (Anthropic, OpenAI, or any OpenAI-compatible API).
 *  - none:   no model. A useful card is still built from the facts alone.
 */
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
import { safeProjectPath, type TraceResult } from './trace.js'
import { hasKey, redactSecrets } from './secrets.js'

export type Provider = 'ollama' | 'anthropic' | 'openai'

export interface ExplainOptions {
  /** "auto" (default): your key if set, else Ollama if it's running, else no model. */
  mode?: 'auto' | 'local' | 'key' | 'off'
  provider?: Provider
  model?: string
  apiKey?: string
  /** Override the API address (OpenRouter, Gemini's OpenAI-compatible API, a local proxy, tests). */
  baseUrl?: string
  /** Most code characters sent to a model per explanation. Default 12000. */
  maxCodeChars?: number
}

export interface ModelConfig {
  mode: 'local' | 'key' | 'none'
  provider: Provider | null
  model: string | null
  /** True when code leaves this computer. The overlay asks first. */
  sendsCode: boolean
  label: string
}

export interface ElementFacts {
  kind: string
  label: string
  components: string[]
}

export interface Explanation {
  summary: string
  steps: string[]
  dataGoesTo: string | null
  couldBreak: string[]
  by: string
  sentFiles: string[]
  /** Every file the steps touch, for fix prompts. */
  files: string[]
  note?: string
}

const DEFAULT_MODELS: Record<Provider, string> = {
  ollama: 'qwen2.5-coder:7b',
  anthropic: 'claude-haiku-4-5',
  openai: 'gpt-4o-mini',
}
const DEFAULT_URLS: Record<Provider, string> = {
  ollama: 'http://127.0.0.1:11434',
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
}
const NAMES: Record<Provider, string> = { ollama: 'Ollama', anthropic: 'Anthropic', openai: 'OpenAI' }

function keyFromEnv(env: NodeJS.ProcessEnv): { provider: Provider; apiKey: string } | null {
  if (env.WHATSTHIS_API_KEY) return { provider: (env.WHATSTHIS_PROVIDER as Provider) || 'anthropic', apiKey: env.WHATSTHIS_API_KEY }
  if (env.ANTHROPIC_API_KEY) return { provider: 'anthropic', apiKey: env.ANTHROPIC_API_KEY }
  if (env.OPENAI_API_KEY) return { provider: 'openai', apiKey: env.OPENAI_API_KEY }
  return null
}

async function ollamaHas(baseUrl: string, model: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(800) })
    if (!res.ok) return false
    const body: any = await res.json()
    return (body.models ?? []).some((m: any) => m.name === model || m.name === `${model}:latest` || m.model === model)
  } catch {
    return false
  }
}

export interface Resolved extends ModelConfig {
  apiKey?: string
  baseUrl?: string
}

/** Works out which way to explain, without ever exposing the key. */
export async function resolveModel(opts: ExplainOptions = {}, env: NodeJS.ProcessEnv = process.env): Promise<Resolved> {
  const none: Resolved = { mode: 'none', provider: null, model: null, sendsCode: false, label: 'no model (facts only)' }
  const mode = opts.mode ?? (env.WHATSTHIS_MODE as ExplainOptions['mode']) ?? 'auto'
  if (mode === 'off') return none
  const fromEnv = keyFromEnv(env)
  const apiKey = opts.apiKey ?? fromEnv?.apiKey
  if ((mode === 'key' || mode === 'auto') && apiKey) {
    const provider = opts.provider && opts.provider !== 'ollama' ? opts.provider : fromEnv?.provider ?? 'anthropic'
    const model = opts.model ?? env.WHATSTHIS_MODEL ?? DEFAULT_MODELS[provider]
    return { mode: 'key', provider, model, apiKey, baseUrl: opts.baseUrl ?? env.WHATSTHIS_BASE_URL ?? DEFAULT_URLS[provider], sendsCode: true, label: `${NAMES[provider]} (${model}), with your key` }
  }
  if (mode === 'local' || mode === 'auto') {
    const model = (opts.provider === 'ollama' || !opts.provider ? opts.model : undefined) ?? env.WHATSTHIS_LOCAL_MODEL ?? DEFAULT_MODELS.ollama
    const baseUrl = (opts.provider === 'ollama' ? opts.baseUrl : undefined) ?? env.OLLAMA_HOST ?? DEFAULT_URLS.ollama
    if (await ollamaHas(baseUrl, model)) return { mode: 'local', provider: 'ollama', model, baseUrl, sendsCode: false, label: `${model} on this computer` }
  }
  return none
}

// ---------- gathering code ----------

/** The function that starts at each step's line, plus the clicked element's line, capped. */
export function gatherCode(root: string, trace: TraceResult, maxChars = 12000, only?: 'browser' | 'server'): { files: string[]; code: string } {
  const wanted = new Map<string, Set<number>>()
  const add = (file: string, line: number) => { if (!wanted.has(file)) wanted.set(file, new Set()); wanted.get(file)!.add(line) }
  if (only !== 'server') add(trace.file, trace.line)
  for (const h of trace.handlers) for (const s of h.steps) if (s.file && s.line && (!only || !!s.server === (only === 'server'))) add(s.file, s.line)

  const parts: string[] = []
  const files: string[] = []
  let used = 0
  for (const [file, lines] of wanted) {
    const abs = safeProjectPath(root, file)
    if (!abs) continue
    let text: string
    try { text = fs.readFileSync(abs, 'utf8') } catch { continue }
    const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true)
    const snippets: string[] = []
    for (const line of [...lines].sort((a, b) => a - b)) {
      let best = null as ts.Node | null
      const visit = (node: ts.Node) => {
        const start = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
        const end = sf.getLineAndCharacterOfPosition(node.end).line + 1
        if (start <= line && line <= end && (ts.isFunctionLike(node) || ts.isVariableStatement(node))) best = node
        if (start <= line && line <= end) ts.forEachChild(node, visit)
      }
      visit(sf)
      // For the clicked element, show its whole component; for steps, the function itself.
      const node = best as ts.Node | null
      const chunk = node ? node.getText(sf) : text.split('\n').slice(Math.max(0, line - 6), line + 6).join('\n')
      const startLine = node ? sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 : Math.max(1, line - 5)
      if (!snippets.some((s) => s.includes(chunk))) snippets.push(`// ${file}, from line ${startLine}\n${chunk.split('\n').slice(0, 80).join('\n')}`)
    }
    for (const s of snippets) {
      if (used + s.length > maxChars) break
      parts.push(s); used += s.length
      if (!files.includes(file)) files.push(file)
    }
  }
  return { files, code: redactSecrets(parts.join('\n\n')).code }
}

// ---------- the no-model card ----------

export function riskChecks(root: string, trace: TraceResult): string[] {
  const risks: string[] = []
  const abs = safeProjectPath(root, trace.file)
  const source = abs ? fs.readFileSync(abs, 'utf8') : ''
  const elementLine = source.split('\n')[trace.line - 1] ?? ''
  const steps = trace.handlers.flatMap((h) => h.steps)
  // Code in the browser and code on your server break in different ways, so look at them apart.
  const calls = steps.some((s) => !s.server && (s.kind === 'network' || s.kind === 'database'))
  const talksToServer = calls || steps.some((s) => s.server)
  const { code } = gatherCode(root, trace, 50000, 'browser')
  const serverCode = gatherCode(root, trace, 50000, 'server').code
  const read = (f: string) => { const p = safeProjectPath(root, f); try { return p ? fs.readFileSync(p, 'utf8') : '' } catch { return '' } }
  const onServer = new Set(steps.filter((s) => s.server && s.file).map((s) => s.file!))
  if (trace.file && !/^\s*(\/\/.*\s*)*['"]use server['"]/.test(source)) onServer.delete(trace.file)

  // Signing out has nothing to save: twice is as good as once, and a failure is no news.
  const leaving = /\b(sign_?out|log_?out)\w*\(/i.test(code + serverCode) && !steps.some((s) => s.kind === 'database' && !s.server)
  if (!leaving && talksToServer && trace.handlers.some((h) => /^When you (click|submit) it/.test(h.event)) && !(trace.guarded ?? (/\bdisabled\s*=/.test(elementLine) || /\bdisabled\s*=/.test(code)))) {
    risks.push("You can tap it again while it's still working, so it may run twice (for example, two orders). Turning the button off while it works fixes this.")
  }
  const catches = /\btry\s*\{|\.catch\(|\bonError\b|\btoast\.promise\(|\bisError\b|\bok\b[^;]{0,60}?(toast|alert|throw|set\w*(Error|Message))\b/
  if (leaving) { /* nothing to lose */ }
  else if (trace.errorScreen && !calls) {
    if (!catches.test(code + serverCode) && !hasErrorFile(root)) risks.push("If this fails on your server, the whole page is replaced by an error screen. Catching the error in that code, or adding an error.tsx file with a friendly message, fixes this.")
  } else if (talksToServer && !catches.test(code)) {
    risks.push("If the server fails, nothing tells the person using your app. The app may just look stuck.")
  }
  // Reading a picked file ("blob:") is not a call to a server.
  if (/\bfetch\(/.test(code) && !(/['"]blob:/.test(code) && code.match(/\bfetch\(/g)!.length === 1) && !/\.ok\b|\.status\b/.test(code)) {
    risks.push("It doesn't check whether the server said yes, so a failed save can look like it worked.")
  }
  if (/\b(changes (a row|rows) in|deletes (a row|rows) from) the "/.test(steps.filter((s) => s.server).map((s) => s.text).join('\n')) && !/NODE_ENV|auth|session|user|cookie|header|token|role|admin/i.test(serverCode)) {
    risks.push("WhatsThis found no login check in the code on your server. Anyone who finds this address could change or delete your data. Checking who is asking, inside that code, fixes this.")
  }
  if ([...onServer].some((f) => hasKey(read(f)))) {
    risks.push('A secret key or password seems to be written in the code on your server. If you share this code, for example on GitHub, others can read it. Moving it to a .env.local file fixes this.')
  }
  if (hasKey(trace.files.filter((f) => !onServer.has(f)).map(read).join('\n'))) {
    risks.push('A secret key or password seems to be written in this code. Anyone can see front-end code, so it should live on a server instead.')
  }
  return risks
}

/** Next.js shows app/error.tsx instead of its own error screen. */
const hasErrorFile = (root: string) => ['app', 'src/app'].some((d) => ['tsx', 'jsx', 'js'].some((e) => fs.existsSync(path.join(root, d, `error.${e}`))))

function listWords(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

export function factsOnly(facts: ElementFacts, trace: TraceResult | null, root: string, live: string[] = []): Explanation {
  const steps = trace?.handlers.flatMap((h) => h.steps.filter((s) => s.depth === 0).map((s) => s.text)) ?? []
  const places = [...new Set(trace?.handlers.flatMap((h) => h.steps).map((s) => s.where).filter((w): w is string => !!w) ?? [])]
  // No AI: the card's title already says what it is and the step list says what happens,
  // so a made-up summary would only repeat them.
  const summary = ''
  return {
    summary,
    steps: steps.slice(0, 6),
    dataGoesTo: places.length ? `It goes to ${listWords(places)}.` : live.find((l) => l.startsWith('•'))?.slice(2) ?? null,
    couldBreak: trace ? riskChecks(root, trace) : [],
    by: 'WhatsThis, from your code (no AI model)',
    sentFiles: [],
    files: trace?.files ?? [],
  }
}

// ---------- asking a model ----------

const SYSTEM = [
  'You explain code to a beginner who built this app with help from AI and does not read code well.',
  'Use plain, friendly words and short sentences. If you must use a technical word, explain it in a few words.',
  'Use only the facts and code you are given. If something is unclear, say you are not sure rather than guessing.',
  'Reply with JSON only, no other text, in this shape:',
  '{"summary": "one sentence: what this is and what it is for",',
  ' "steps": ["up to 5 short steps of what happens when it is used, in order"],',
  ' "dataGoesTo": "where information goes, in one sentence, or null",',
  ' "couldBreak": ["up to 3 real risks you can see in this code, each with a simple fix"]}',
].join('\n')

export function buildPrompt(facts: ElementFacts, trace: TraceResult | null, code: string, live: string[], checks: string[]): string {
  return [
    `The person clicked ${facts.kind}${facts.label ? ` that says "${facts.label}"` : ''}.`,
    facts.components.length ? `It is drawn by these parts of the app, outermost first: ${facts.components.join(' > ')}.` : '',
    trace?.handlers.length ? 'What WhatsThis found in the code:\n' + trace.handlers.map((h) => `${h.event}:\n` + h.steps.map((s) => `${'  '.repeat(s.depth)}- ${s.text}${s.file ? ` [${s.file}:${s.line}]` : ''}`).join('\n')).join('\n') : 'No event handlers were found on it.',
    live.length ? 'What really happened when it was run just now:\n' + live.join('\n') : '',
    checks.length ? 'Risks WhatsThis already spotted (keep the true ones):\n' + checks.map((c) => `- ${c}`).join('\n') : '',
    'The code (secrets were replaced with [hidden]):\n```\n' + code + '\n```',
  ].filter(Boolean).join('\n\n')
}

export function parseModelReply(text: string): Omit<Explanation, 'by' | 'sentFiles' | 'files'> | null {
  const match = /\{[\s\S]*\}/.exec(text)
  if (!match) return null
  try {
    const j = JSON.parse(match[0])
    if (typeof j.summary !== 'string' || !j.summary.trim()) return null
    const list = (v: unknown, n: number) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, n) : [])
    return {
      summary: j.summary.trim(),
      steps: list(j.steps, 5),
      dataGoesTo: typeof j.dataGoesTo === 'string' && j.dataGoesTo.trim() && j.dataGoesTo !== 'null' ? j.dataGoesTo.trim() : null,
      couldBreak: list(j.couldBreak, 3),
    }
  } catch {
    return null
  }
}

const LANGUAGE: Record<string, string> = { hi: 'Hindi, in Devanagari letters, in simple everyday words. Keep technical names in English', hinglish: 'Hinglish: everyday Hindi written in English letters, the way Indian friends text. Keep technical words in English' }

async function callModel(cfg: Resolved, prompt: string): Promise<string> {
  const signal = AbortSignal.timeout(cfg.mode === 'local' ? 90_000 : 30_000)
  if (cfg.provider === 'ollama') {
    const res = await fetch(`${cfg.baseUrl}/api/chat`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: cfg.model, stream: false, format: 'json', options: { temperature: 0.2 }, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }] }),
    })
    if (!res.ok) throw new Error(`Ollama answered ${res.status}`)
    return ((await res.json()) as any).message?.content ?? ''
  }
  if (cfg.provider === 'anthropic') {
    const res = await fetch(`${cfg.baseUrl}/v1/messages`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey!, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: cfg.model, max_tokens: 800, system: SYSTEM, messages: [{ role: 'user', content: prompt }] }),
    })
    if (!res.ok) throw new Error(`Anthropic answered ${res.status}`)
    const body: any = await res.json()
    return (body.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('')
  }
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({ model: cfg.model, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }] }),
  })
  if (!res.ok) throw new Error(`The API answered ${res.status}`)
  return ((await res.json()) as any).choices?.[0]?.message?.content ?? ''
}

export async function explain(root: string, cfg: Resolved, facts: ElementFacts, trace: TraceResult | null, live: string[] = [], lang = ''): Promise<Explanation> {
  const base = factsOnly(facts, trace, root, live)
  if (cfg.mode === 'none' || !trace) return base
  const { files, code } = gatherCode(root, trace)
  try {
    const reply = parseModelReply(await callModel(cfg, buildPrompt(facts, trace, code, live, base.couldBreak) + (Object.hasOwn(LANGUAGE, lang) ? `\n\nWrite every value in ${LANGUAGE[lang]}. Keep the JSON keys in English.` : '')))
    if (!reply) return { ...base, note: "The AI's answer couldn't be read, so this card shows what WhatsThis found by itself." }
    return { ...reply, couldBreak: reply.couldBreak.length ? reply.couldBreak : base.couldBreak, by: cfg.label, sentFiles: cfg.sendsCode ? files : [], files: base.files }
  } catch (err) {
    return { ...base, note: `The AI couldn't be reached (${err instanceof Error ? err.message : 'unknown error'}), so this card shows what WhatsThis found by itself.` }
  }
}
