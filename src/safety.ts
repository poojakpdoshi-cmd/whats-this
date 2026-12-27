/** "Who can get in?": database rules, server addresses and passwords, read from the code. Nothing is tried on your server. */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { resolveModule, scan, type FileInfo } from './trace.js'
import { withoutHidden } from './hidden.js'
import type { LaunchItem } from './audit.js'
import { attrOf, elementsIn, isNext, lineIn, onServerSide, openFile, sourceFiles } from './project.js'

export interface Door { what: string; who: string; file: string; line: number }
export interface SafetyReport {
  items: LaunchItem[]
  /** Each way in, and who can use it, as far as the code says. */
  doors: Door[]
  /** What could not be read here. */
  unseen: string[]
}

const read = (root: string, f: string) => { try { return fs.readFileSync(path.join(root, f), 'utf8') } catch { return '' } }
const lineAt = (text: string, i: number) => text.slice(0, i).split('\n').length

// ---------- the ways in to your server ----------

export interface ServerRoute { method: string; route: string; file: string; line: number; text: string; node: ts.Node }
const METHODS = /^(GET|POST|PUT|PATCH|DELETE)$/

/** The addresses your own server answers: Next.js routes, and app.get('/x') in Express, Hono and Fastify. */
export function serverRoutes(root: string, files = sourceFiles(root)): ServerRoute[] {
  const out: ServerRoute[] = []
  const next = isNext(root)
  const mounts = mountsIn(root, files)
  for (const f of files) {
    const app = /^(?:src\/)?app\/(?:(.*)\/)?route\.[jt]sx?$/.exec(f)
    const api = next ? /^(?:src\/)?pages\/(api\/.+)\.[jt]sx?$/.exec(f) : null
    const quick = openFile(root, f)
    if (!quick) continue
    const { sf } = quick
    if (next && sf.statements[0] && ts.isExpressionStatement(sf.statements[0]) && /^['"]use server['"]/.test(sf.statements[0].getText(sf))) {
      for (const st of sf.statements) if (ts.isFunctionDeclaration(st) && st.name && ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) out.push({ method: 'ACTION', route: st.name.text, file: f, line: lineIn(quick, st), text: st.getText(sf), node: st })
    }
    if (app) {
      const route = '/' + (app[1] ?? '').split('/').filter((s) => s && !/^\(.*\)$/.test(s)).join('/')
      for (const st of sf.statements) {
        const open = ts.canHaveModifiers(st) && ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        if (!open) continue
        if (ts.isFunctionDeclaration(st) && st.name && METHODS.test(st.name.text)) out.push({ method: st.name.text, route, file: f, line: lineIn(quick, st), text: st.getText(sf), node: st })
        if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && METHODS.test(d.name.text)) out.push({ method: d.name.text, route, file: f, line: lineIn(quick, d), text: d.getText(sf), node: d })
      }
    } else if (api) {
      const main = sf.statements.find((s) => (ts.isExportAssignment(s)) || (ts.canHaveModifiers(s) && ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)))
      const asked = [...sf.text.matchAll(/method\s*[!=]==?\s*['"](\w+)['"]|case\s+['"](GET|POST|PUT|PATCH|DELETE)['"]/g)].map((m) => m[1] ?? m[2]).filter((m) => METHODS.test(m))
      const route = '/' + api[1].replace(/\/index$/, '')
      if (main) for (const method of asked.length ? new Set(asked) : ['ANY']) out.push({ method, route, file: f, line: lineIn(quick, main), text: sf.text, node: sf })
    } else if (/\.(get|post|put|patch|delete)\(\s*['"`]\//.test(sf.text) && /\b(express|hono|fastify|koa|Router)\b/i.test(sf.text)) {
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^(get|post|put|patch|delete)$/.test(n.expression.name.text) && n.arguments.length > 1 && ts.isStringLiteralLike(n.arguments[0]) && n.arguments[0].text.startsWith('/')) {
          out.push({ method: n.expression.name.text.toUpperCase(), route: `${mounts.get(f) ?? ''}${n.arguments[0].text}`.replace(/(.)\/$/, '$1'), file: f, line: lineIn(quick, n), text: n.getText(sf), node: n })
        }
        ts.forEachChild(n, visit)
      }
      visit(sf)
    }
  }
  return out
}

/** app.use('/orders', orderRoutes): the addresses in that file start with /orders. */
function mountsIn(root: string, files: string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const f of files) {
    const info = openFile(root, f)
    if (!info || !/\.(use|route)\(\s*['"`]\//.test(info.sf.text)) continue
    const { imports } = scan(info.sf)
    for (const m of info.sf.text.matchAll(/\.(?:use|route)\(\s*['"`](\/[^'"`]*)['"`]\s*,[^;\n]*?(\w+)\s*\)/g)) {
      const spec = imports.get(m[2])?.spec ?? new RegExp(`\\b${m[2]}\\s*=\\s*require\\(\\s*['"]([^'"]+)`).exec(info.sf.text)?.[1]
      const abs = spec ? resolveModule(root, info.abs, spec) : null
      if (abs) out.set(path.relative(root, abs).split(path.sep).join('/'), m[1].replace(/\/$/, ''))
    }
  }
  return out
}

const CHANGES = /\.(update|updateMany|updateOne|delete|deleteMany|deleteOne|remove|findByIdAndUpdate|findByIdAndDelete|findOneAndUpdate|findOneAndDelete)\s*\(|\b(UPDATE\s+["\w.]+\s+SET|DELETE\s+FROM|DROP\s+TABLE|TRUNCATE)\b/
const ADDS = /\.(insert|insertOne|insertMany|create|createMany|upsert|addDoc|setDoc)\s*\(|\bINSERT\s+INTO\b/
/** Things that happen for real although nothing in your database changes. */
const ACTS = /\b(sendMail|emails\.send|messages\.create|charges\.create|paymentIntents\.create|refunds\.create)\b/
/** map.delete(), headers.delete() and searchParams.delete() are not your data. */
const HARMLESS = /(?:\(await cookies\(\)\)|\b(cookies\(\)|cookieStore|headers|searchParams|params|map|set|cache|seen|Object|crypto|hash|hmac|res|response)\w*)\s*\.\s*(delete|set|update|create|remove)\s*\(/gi
const changesData = (text: string) => CHANGES.test(text.replace(HARMLESS, ''))
const addsData = (text: string) => ADDS.test(text.replace(HARMLESS, ''))
const KNOWS_WHO = /\b(\w*(?:authenticat|authoriz)\w*|(?:ensure|require|check|is|assert|must|get|with|verify)(?:Current)?(?:Auth|Login|LoggedIn|SignedIn|Admin|User|Session|Owner|Permission|Role)\w*|hasPermission|auth|getServerSession|getSession|getUser|currentUser|requireUser|requireAuth|requireAdmin|isAdmin|verifyToken|verifyIdToken|authenticate\w*|authorize\w*|protect|withAuth|jwt\w*|session|userId|user_id|bearer|authorization|x-api-key|CRON_SECRET|getToken|validateRequest|passport|clerk\w*)\b/i
/** What the functions it calls look like inside, one step away: getMe() may be where the login check lives. */
function helpersOf(root: string, info: FileInfo, text: string): string {
  const { imports } = scan(info.sf)
  const body = (at: FileInfo, name: string) => at.sf.statements.find((s) => (ts.isFunctionDeclaration(s) && s.name?.text === name) || (ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name)))?.getText(at.sf) ?? ''
  const out: string[] = []
  for (const name of new Set([...text.matchAll(/(?<![.\w])([a-zA-Z_]\w*)\s*\(/g)].map((m) => m[1]))) {
    const here = body(info, name)
    if (here && here !== text) { out.push(here); continue }
    const imp = imports.get(name)
    const abs = imp ? resolveModule(root, info.abs, imp.spec) : null
    const there = abs ? openFile(root, path.relative(root, abs).split(path.sep).join('/')) : null
    if (there) out.push(body(there, imp!.name))
  }
  return out.join('\n')
}

const PAID_AI = /\b(openai|anthropic|generateText|streamText|generateObject|streamObject|GoogleGenerativeAI|GoogleGenAI|replicate|elevenlabs|fal\.(run|subscribe))\b/i
const LIMITS = /rate.?limit|limiter|too many requests|\b429\b|quota|credits?\b/i

/** A GET that changes something: Break check must not press its way into those. As patterns for the address. */
export function changingGets(root: string): string[] {
  return serverRoutes(root).filter((r) => (r.method === 'GET' || r.method === 'ANY') && (changesData(r.text) || addsData(r.text) || ACTS.test(r.text)))
    .map((r) => '^' + r.route.split('/').filter(Boolean).map((s) => (/^\[\[?\.\.\.|^\*/.test(s) ? '/.*' : /^\[.+\]$|^:/.test(s) ? '/[^/]+' : '/' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('') + '/?$')
}

/** A login check in middleware.ts or proxy.ts covers the addresses it names, or all of them. */
function guardFor(root: string): (route: string) => boolean {
  const f = ['middleware', 'proxy', 'src/middleware', 'src/proxy'].flatMap((b) => [`${b}.ts`, `${b}.js`]).find((x) => fs.existsSync(path.join(root, x)))
  const text = f ? read(root, f) : ''
  if (!text || !KNOWS_WHO.test(text)) return () => false
  const matcher = /matcher\s*:\s*(\[[\s\S]*?\]|['"`][^'"`]*['"`])/.exec(text)?.[1]
  if (!matcher) return () => true
  const paths = [...matcher.matchAll(/['"`]([^'"`]+)['"`]/g)].map((m) => m[1])
  return (route) => paths.some((p) => (p.includes('(?!') ? !/\(\?!\(?[^)]*\bapi\b/.test(p) || !route.startsWith('/api') : route.startsWith(p.split(/[:(*]/)[0].replace(/\/$/, '') || '/')))
}

// ---------- database rules ----------

interface Policy { name: string; cmd: string; roles: string; using: string; check: string; file: string; line: number }
interface Table { name: string; file: string; line: number; locked: boolean; columns: string; policies: Policy[] }

const ALWAYS = /^\(*\s*(true|1\s*=\s*1)\s*\)*$/i
const PERSONAL = /\b(e?mail|phone|address|password|birth\w*|dob|card\w*|salary|passport|aadhaa?r|full_name|last_name)\b/i
/** The text inside the brackets that open at i. */
function inBrackets(s: string, i: number): string {
  let depth = 0
  for (let j = i; j < s.length; j++) { if (s[j] === '(') depth++; if (s[j] === ')' && --depth === 0) return s.slice(i + 1, j).trim() }
  return s.slice(i + 1).trim()
}

/** Plays your database files in order, and says how the tables end up. */
export function tablesIn(files: { file: string; text: string }[]): Map<string, Table> {
  const tables = new Map<string, Table>()
  for (const { file, text } of files) {
    // Comments and function bodies go, line numbers stay.
    const blank = (m: string) => m.replace(/[^\n]/g, ' ')
    const sql = text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/--[^\n]*/g, blank).replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, blank)
    let from = 0
    for (const raw of sql.split(';')) {
      const start = from + (/^\s*/.exec(raw)?.[0].length ?? 0)
      from += raw.length + 1
      const s = raw.trim().replace(/\s+/g, ' ')
      if (!s) continue
      const line = lineAt(sql, start)
      const clean = (n: string) => { const parts = n.replace(/"/g, '').split('.'); return parts.length > 1 && parts[0].toLowerCase() !== 'public' ? null : parts.at(-1)!.toLowerCase() }
      let m: RegExpExecArray | null
      if ((m = /^create (?:unlogged )?table (?:if not exists )?([\w".]+)\s*\(/i.exec(s))) { const n = clean(m[1]); if (n && !tables.has(n)) tables.set(n, { name: n, file, line, locked: false, columns: s.slice(m[0].length), policies: [] }) }
      else if ((m = /^drop table (?:if exists )?([\w".]+)/i.exec(s))) tables.delete(clean(m[1]) ?? '')
      else if ((m = /^alter table (?:if exists )?(?:only )?([\w".]+) (.*)$/i.exec(s))) {
        const t = tables.get(clean(m[1]) ?? '')
        if (t && /(enable|force) row level security/i.test(m[2])) t.locked = true
        if (t && /disable row level security/i.test(m[2])) t.locked = false
        const to = /rename to ([\w"]+)/i.exec(m[2])
        if (t && to) { tables.delete(t.name); t.name = clean(to[1])!; tables.set(t.name, t) }
      } else if ((m = /^create policy ("[^"]+"|\w+) on ([\w".]+)(.*)$/i.exec(s))) {
        const t = tables.get(clean(m[2]) ?? '')
        const rest = m[3]
        const part = (re: RegExp) => { const x = re.exec(rest); return x ? inBrackets(rest, x.index + x[0].length - 1) : '' }
        t?.policies.push({ name: m[1].replace(/"/g, ''), cmd: (/\bfor (all|select|insert|update|delete)\b/i.exec(rest)?.[1] ?? 'all').toLowerCase(), roles: (/\bto ([\w", ]+?)(?= using| with|$)/i.exec(rest)?.[1] ?? 'public').toLowerCase(), using: part(/\busing\s*\(/i), check: part(/\bwith check\s*\(/i), file, line })
      } else if ((m = /^drop policy (?:if exists )?("[^"]+"|\w+) on ([\w".]+)/i.exec(s))) {
        const t = tables.get(clean(m[2]) ?? '')
        if (t) t.policies = t.policies.filter((p) => p.name !== m![1].replace(/"/g, ''))
      }
    }
  }
  return tables
}

function sqlFiles(root: string): { file: string; text: string }[] {
  const out: string[] = []
  const visit = (dir: string, depth: number) => {
    let list: fs.Dirent[]
    try { list = fs.readdirSync(path.join(root, dir), { withFileTypes: true }) } catch { return }
    for (const e of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory() && depth < 3) visit(rel, depth + 1)
      else if (/\.sql$/i.test(e.name) && !/seed|\.down\.sql$/i.test(e.name) && out.length < 500) out.push(rel)
    }
  }
  visit('supabase', 0)
  return out.sort((a, b) => Number(b.includes('/migrations/')) - Number(a.includes('/migrations/')) || (a < b ? -1 : 1)).map((file) => ({ file, text: read(root, file) }))
}

const CHECKS = 'It checks who is asking'

export function safetyCheck(root: string): SafetyReport {
  const items = new Map<string, LaunchItem>()
  const doors: Door[] = []
  const unseen: string[] = []
  const add = (level: LaunchItem['level'], title: string, why: string, file: string, line: number, note?: string, loc?: string) => {
    const item = items.get(title) ?? { level, title, why, places: [] }
    if (item.places.length < 20 && !item.places.some((p) => p.file === file && p.line === line && p.note === note)) item.places.push({ file, line, ...(note ? { note } : {}), ...(loc ? { loc } : {}) })
    items.set(title, item)
  }
  const files = sourceFiles(root)
  const allText = files.map((f) => openFile(root, f)?.sf.text ?? '').join('\n')
  let pkg: any = {}
  try { pkg = JSON.parse(read(root, 'package.json')) } catch { /* none */ }
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })

  // --- Supabase ---
  const sql = sqlFiles(root)
  const usesSupabase = deps.some((d) => d.startsWith('@supabase/')) || /from ['"]@supabase\//.test(allText)
  if (usesSupabase || sql.length) {
    const tables = tablesIn(sql)
    // Asked with the key every visitor has. The server's own key opens locked tables too.
    const asked = new Set(files.map((f) => openFile(root, f)?.sf.text ?? '').filter((t) => !/service_?role/i.test(t)).flatMap((t) => [...t.matchAll(/(\w*)\s*\.from\(\s*['"`](\w+)['"`]\s*\)/g)]).filter((m) => !/admin|service/i.test(m[1])).map((m) => m[2].toLowerCase()))
    for (const t of tables.values()) {
      if (!t.locked) {
        add('fix', 'Anyone can read and change a database table', 'This table has no "row level security", and the key that opens your Supabase database is in every visitor\'s browser. Turn it on for this table, and add a rule for who may read and change which rows.', t.file, t.line, t.name)
        doors.push({ what: `the "${t.name}" table`, who: 'Anyone can read, change and delete', file: t.file, line: t.line })
        continue
      }
      const who = new Map<string, string>()
      for (const p of t.policies) {
        if (/service_role/.test(p.roles)) continue
        const wide = ALWAYS.test(p.using) || (!p.using && ALWAYS.test(p.check))
        const people = /authenticated/.test(p.roles) ? 'every signed-in person' : 'anyone'
        const cmds = p.cmd === 'all' ? ['read', 'add', 'change', 'delete'] : [{ select: 'read', insert: 'add', update: 'change', delete: 'delete' }[p.cmd]!]
        for (const c of cmds) if (who.get(c) !== 'anyone') who.set(c, wide ? people : who.get(c) ?? 'only some people')
        if (!wide) continue
        if (/^(all|update|delete)$/.test(p.cmd)) {
          if (people === 'anyone') add('fix', 'Anyone can change or delete rows', `A rule on this table lets everybody in ("true" means "always yes"). Allow it only for the person a row belongs to, for example: auth.uid() = user_id.`, p.file, p.line, `${t.name}: ${p.name}`)
          else add('look', "Every signed-in person can change everyone's rows", 'If anyone can sign up, that is nearly everybody. Allow it only for the person a row belongs to, for example: auth.uid() = user_id.', p.file, p.line, `${t.name}: ${p.name}`)
        } else if (p.cmd === 'insert' && people === 'anyone') add('look', 'Anyone can add rows without signing in', 'Fine for a contact form. For anything else, ask people to sign in first, or a stranger can fill your database.', p.file, p.line, `${t.name}: ${p.name}`)
        else if (p.cmd === 'select' && PERSONAL.test(t.columns)) add('fix', 'Personal details can be read by others', `This table has columns like "${PERSONAL.exec(t.columns)![0]}", and a rule lets ${people} read every row. Show people only their own row.`, p.file, p.line, `${t.name}: ${p.name}`)
      }
      if (!t.policies.length && asked.has(t.name)) add('look', 'A table is locked for everyone', 'Row level security is on, but there is no rule that lets anybody in, so your app gets an empty list and no error. Add a rule for who may read and change it.', t.file, t.line, t.name)
      doors.push({ what: `the "${t.name}" table`, who: who.size ? [...new Set(who.values())].map((w) => `${w[0].toUpperCase()}${w.slice(1)} can ${[...who].filter(([, x]) => x === w).map(([c]) => c).join(', ')}`).join('. ') : 'Nobody, only your server', file: t.file, line: t.line })
    }
    if (!sql.length) unseen.push("Your database rules are not in this folder, so WhatsThis can't read them. In Supabase, open Advisors, then Security: it lists tables that are open to everyone.")
    else { const missing = [...asked].filter((a) => !tables.has(a)); if (missing.length && tables.size) unseen.push(`Your code uses ${missing.slice(0, 4).map((m) => `"${m}"`).join(', ')}, but this folder has no rules for ${missing.length === 1 ? 'it' : 'them'}. Check in Supabase under Advisors.`) }
  }

  // --- Firebase ---
  let rules = false
  for (const f of ['firestore.rules', 'storage.rules']) {
    const text = read(root, f).replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
    if (!text.trim()) continue
    rules = true
    const what = f === 'storage.rules' ? 'files people upload' : 'your database'
    for (const m of text.matchAll(/allow\s+([\w,\s]+?)\s*(?::\s*if\s+([\s\S]+?))?;/g)) {
      const writes = /write|create|update|delete/.test(m[1])
      const cond = (m[2] ?? 'true').trim()
      const line = lineAt(text, m.index)
      const wide = /match\s+\/\{\w+=\*\*\}[^{]*\{[^{}]*$/.test(text.slice(0, m.index))
      if (/^\(?\s*true\s*\)?$/.test(cond)) {
        if (writes) add('fix', 'Anyone can change or delete your data', `This Firebase rule lets everybody write to ${what}. Allow it only for the person the data belongs to.`, f, line)
        else if (wide) add('look', 'Anyone can read everything', `This Firebase rule lets everybody read all of ${what}. Open only what is meant for everyone.`, f, line)
      } else if (/request\.time\s*</.test(cond) && !/auth/.test(cond)) add('fix', 'Your database is in test mode', 'Everybody can read and change it until the date in this rule, and after that nobody can. Write real rules before you launch.', f, line)
      else if (writes && wide && /^request\.auth(\.uid)?\s*!=\s*null$/.test(cond)) add('look', "Every signed-in person can change everyone's data", 'Allow it only for the person the data belongs to, for example: request.auth.uid == userId.', f, line)
    }
  }
  const db = read(root, 'database.rules.json')
  if (db) { rules = true; for (const m of db.matchAll(/"\.(read|write)"\s*:\s*"?true"?/g)) if (m[1] === 'write') add('fix', 'Anyone can change or delete your data', 'This Firebase rule lets everybody write to your database. Allow it only for the person the data belongs to.', 'database.rules.json', lineAt(db, m.index)) }
  if (!rules && deps.includes('firebase')) unseen.push("Your Firebase rules are not in this folder, so WhatsThis can't read them. In the Firebase console, open your database, then Rules.")

  // --- your own server ---
  const guarded = guardFor(root)
  for (const r of serverRoutes(root, files)) {
    const info = openFile(root, r.file)!
    const whole = info.sf.text
    const helpers = helpersOf(root, info, r.text)
    const building = /NODE_ENV\s*!==?\s*['"]development|NODE_ENV\s*===?\s*['"]production/.test(r.text + helpers)
    const action = r.method === 'ACTION'
    const at = action ? `the server action "${r.route}"` : `${r.method === 'ANY' ? '' : r.method + ' '}${r.route}`
    const hook = /webhook/i.test(r.route)
    const known = KNOWS_WHO.test(r.text.replace(/^.*?\(/, '(')) || KNOWS_WHO.test(helpers) || (!action && guarded(r.route))
      // app.use(requireLogin) above it, in Express and the like.
      || /\.use\((?!\s*['"`])[^)]*\b(auth|\w*authenticat\w*|requireAuth|requireLogin|protect|verify\w*|passport(?!\.(initialize|session)))\w*/i.test(whole)
    const paid = PAID_AI.test(r.text) || (PAID_AI.test(whole.split('\n').filter((l) => /^import|require\(/.test(l)).join('\n')) && /\b(create|generate|stream|run|chat|send)\w*\(/.test(r.text))
    const changes = changesData(r.text), adds = addsData(r.text)
    if (hook && /stripe|razorpay|paypal|clerk|lemon|paddle|webhook/i.test(whole) && !/constructEvent|signature|verify|hmac|svix|timingSafeEqual/i.test(whole)) add('fix', 'Anyone can pretend to be your payment service', 'This address believes whatever it is sent, so a stranger could mark an order as paid. Check the signature that the service sends along.', r.file, r.line, at)
    else if (!known && !hook && !building) {
      if (changes && action) add('fix', 'Anyone may be able to change or delete data', 'WhatsThis found no login check in this code on your server. A server action can be called by anyone who opens your app, also without the button. Check who is asking first, inside that code.', r.file, r.line, at)
      else if (changes) add('fix', 'A server address changes data without asking who it is', 'WhatsThis found no login check in it. Anyone who finds this address could change or delete your data. Check who is asking first, inside that code.', r.file, r.line, at)
      else if (paid && !LIMITS.test(whole)) add('look', 'Strangers could run up your AI bill', 'This address calls a paid AI service for anyone who asks, as often as they like. Ask people to sign in, or limit how often one person can use it.', r.file, r.line, at)
      else if (adds && r.method !== 'GET' && !LIMITS.test(whole)) add('look', 'Anyone can add things without signing in', 'Fine for a contact form or a guest order. For anything else, check who is asking first.', r.file, r.line, at)
    }
    doors.push({ what: at, who: known ? CHECKS : building ? 'Only you, while you build' : hook ? 'Another service calls this' : `Anyone${changes ? ', and it changes data' : adds ? ', and it adds data' : ''}`, file: r.file, line: r.line })
    // The whole message straight into the database.
    const body = [...r.text.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:await\s+(?:req|request|c\.req)\.json\(\)|(?:req|request)\.body)\s*(?:;|\n|$)/g)].map((m) => m[1])
    if (body.some((b) => new RegExp(`\\.(insert|update|create|upsert|updateOne|insertOne|findByIdAndUpdate)\\([^)]*?(\\bdata:\\s*${b}\\b(?!\\.)|\\.\\.\\.${b}\\b(?!\\.)|[(,\\[]\\s*${b}\\s*[\\]),])`).test(r.text.replace(/\s+/g, ' ')))) add('look', 'People could set things they should not', 'Everything that is sent goes straight into your database, also fields like "isAdmin" or "price". List the fields you accept, one by one.', r.file, r.line, at)
  }

  // --- in any file ---
  const next = isNext(root)
  for (const f of files) {
    const file = openFile(root, f)
    if (!file) continue
    const { sf } = file
    const onServer = onServerSide(f, sf.text, next)
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && n.arguments[0]) {
        const name = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : n.expression.getText(sf)
        const a = n.arguments[0]
        const glued = (ts.isTemplateExpression(a) ? a.head.text : ts.isBinaryExpression(a) && a.operatorToken.kind === ts.SyntaxKind.PlusToken ? a.getText(sf).replace(/^['"`]/, '') : '')
        if (/^(query|execute|raw|unsafe|exec|run|all|get|prepare|\$queryRawUnsafe|\$executeRawUnsafe)$/.test(name) && /^\s*(select\s.+\sfrom|insert\s+into|update\s+\w+\s+set|delete\s+from)\b/is.test(ts.isTemplateExpression(a) ? a.getText(sf).slice(1) : glued) && /\b(where|values|set|like|limit|order by)\b/i.test(a.getText(sf))) add('fix', 'Typed text can become a database command', 'Values are glued into the command, so someone could type a command of their own and read or wipe your data. Pass values separately, with ? or $1.', f, lineIn(file, n))
        if (name === 'eval' && ts.isIdentifier(n.expression) && !ts.isStringLiteralLike(a)) add('look', 'Text is run as code', '"eval" runs whatever it gets. If any of it comes from people, they can run their own code.', f, lineIn(file, n))
      }
      if (!onServer && ts.isBinaryExpression(n) && /^={2,3}$/.test(n.operatorToken.getText(sf))) {
        const [x, y] = [n.left, n.right]
        const fixed = ts.isStringLiteralLike(x) ? x : ts.isStringLiteralLike(y) ? y : null
        const other = fixed === x ? y : x
        if (fixed && fixed.text.length > 2 && !/^(password|text|hidden|string|number|object|undefined)$/i.test(fixed.text) && /(^|\.)(\w*(password|passcode|passwort)|pin)$/i.test(other.getText(sf))) add('fix', 'A password is checked in the browser', 'The right answer is in the page itself, where anyone can read it. Check it on your server, or use a sign-in service.', f, lineIn(file, n))
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    if (!/(^|\/)ui\//.test(f)) for (const { el, loc, line } of elementsIn(file)) {
      const html = attrOf(el, 'dangerouslySetInnerHTML')?.initializer?.getText(sf)
      if (html && !/sanitize|purify|JSON\.stringify|escape|highlight|__html:\s*['"`][^$]*['"`]\s*\}/i.test(html) && !/sanitize|purify/i.test(sf.text) && !fixedText(html, sf.text)) add('look', 'Text is put on the page as code', 'If any of it was typed by people, they could run their own code in your visitors\' browsers. Clean it first (DOMPurify does that), or show it as normal text.', f, line, undefined, loc)
    }
  }
  // What anyone can do comes first.
  const open = (d: Door) => (/changes data/.test(d.who) ? 0 : /adds data/.test(d.who) ? 1 : /^(Anyone|Every)/.test(d.who) ? 2 : d.who === CHECKS ? 4 : 3)
  doors.sort((a, b) => open(a) - open(b))
  const rank = { fix: 0, look: 1, tidy: 2 }
  return { items: withoutHidden(root, [...items.values()].sort((a, b) => rank[a.level] - rank[b.level])), doors, unseen }
}

/** __html: THEME_SCRIPT, a text that is written in the same file and has nothing filled in. */
const fixedText = (html: string, text: string) => { if (/__html:\s*`(?:[^`$]|\$(?!\{)|\$\{[A-Z_]+(\.\w+)*\})*`/.test(html)) return true; const name = /__html:\s*(\w+)\s*[,}]/.exec(html)?.[1]; return !!name && new RegExp(`const ${name}\\s*(?::\\s*string\\s*)?=\\s*(\`(?:[^\`$]|\\$(?!\\{)|\\$\\{[A-Z_]+\\})*\`|'[^']*'|"[^"]*")`).test(text) }

export function safetyHeadline(r: SafetyReport): string {
  const n = (l: string) => r.items.filter((i) => i.level === l).length
  if (n('fix')) return `${n('fix')} open door${n('fix') === 1 ? '' : 's'} to close first`
  if (n('look')) return `${n('look')} thing${n('look') === 1 ? '' : 's'} to look at`
  return 'No open doors found'
}

export const SAFETY_LIMIT = "It reads the code in this folder and tries nothing on your server, so it can miss things. For an app with payments or people's private data, ask someone who knows security as well."

export function safetyText(r: SafetyReport): string {
  return [safetyHeadline(r) + '.',
    ...r.items.flatMap((i) => ['', `${i.level === 'fix' ? '✗' : '!'} ${i.title}`, `  ${i.why}`, ...i.places.slice(0, 5).map((p) => `  - ${p.file}, line ${p.line}${p.note ? ` (${p.note})` : ''}`), ...(i.places.length > 5 ? [`  - and ${i.places.length - 5} more`] : [])]),
    ...(r.doors.length ? ['', 'Who can use what:', ...r.doors.filter((d) => d.who !== CHECKS).slice(0, 40).map((d) => `  - ${d.what}: ${d.who}`), ...((n) => (n > 6 ? [`  - ${n} more: they check who is asking`] : r.doors.filter((d) => d.who === CHECKS).map((d) => `  - ${d.what}: ${d.who}`)))(r.doors.filter((d) => d.who === CHECKS).length)] : []),
    ...(r.unseen.length ? ['', ...r.unseen] : []), '', SAFETY_LIMIT].join('\n')
}
