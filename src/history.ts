/**
 * Undo for code edits, without git. WhatsThis keeps the last versions of your source files in
 * node_modules/.cache/whats-this/history, notices when an edit changes them, and can put the
 * last edit back. It never runs git, and never touches .env files, installed packages or lock files.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

export interface EditFile { file: string; before: string | null; after: string | null }
export interface Edit { id: number; at: number; last: number; files: EditFile[]; closed?: boolean }
export interface EditInfo { id: number; at: number; files: { file: string; change: 'changed' | 'added' | 'removed' }[]; rev: string }
interface Known { hash: string; size: number; mtimeMs: number }
interface State { files: Record<string, Known>; edits: Edit[]; undone: Edit[]; head: string; next: number }

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'target', '__pycache__'])
const SOURCE = /\.([cm]?[jt]sx?|css|scss|sass|less|html|json|mdx?|svg|vue|svelte|astro|sql|graphql|prisma|toml|ya?ml)$/i
// Undoing these without reinstalling would leave your project half changed.
const NOT_OURS = /^(package(-lock)?\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|bun\.lock|next-env\.d\.ts)$/
const MAX_FILE = 1_000_000
const MAX_FILES = 5000
const KEEP = 30
/** AI tools change files one after another. Changes this close together count as one edit. */
const SAME_EDIT_MS = 20_000

export type UndoResult = { ok: true; edit: EditInfo } | { ok: false; reason: string }

export class History {
  private state: State
  private dir: string
  private timer: NodeJS.Timeout | null = null
  tooBig = false

  constructor(private root: string, private now: () => number = Date.now) {
    this.dir = path.join(root, 'node_modules', '.cache', 'whats-this', 'history')
    this.state = this.load() ?? { files: {}, edits: [], undone: [], head: '', next: 1 }
    const fresh = !Object.keys(this.state.files).length
    if (fresh) { this.state.files = this.walk({}); this.state.head = this.gitHead(); this.save() } else {
      // What changed while the app was off is an edit of its own.
      this.close()
      this.scan()
    }
  }

  /** Looks for edits every second or so while the dev server runs. */
  watch(everyMs = 1200): this {
    this.timer ??= setInterval(() => { try { this.scan() } catch { /* a file was busy: look again next time */ } }, everyMs)
    this.timer.unref()
    return this
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null }

  private blob(hash: string) { return path.join(this.dir, hash) }
  private index() { return path.join(this.dir, 'index.json') }

  private load(): State | null {
    try {
      const s = JSON.parse(fs.readFileSync(this.index(), 'utf8'))
      return s && s.files && Array.isArray(s.edits) && Array.isArray(s.undone) ? s : null
    } catch { return null }
  }

  private save(): void {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = this.index() + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(this.state))
    fs.renameSync(tmp, this.index())
  }

  /** Everything in the project that is your code. New content is copied aside as it is seen. */
  private walk(known: Record<string, Known>): Record<string, Known> {
    const out: Record<string, Known> = {}
    let count = 0
    const visit = (dir: string) => {
      let entries: fs.Dirent[]
      try { entries = fs.readdirSync(path.join(this.root, dir), { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        const rel = dir ? `${dir}/${e.name}` : e.name
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) visit(rel); continue }
        // Links are skipped: writing through one could change a file outside your project.
        if (!e.isFile() || e.name.startsWith('.') || !SOURCE.test(e.name) || NOT_OURS.test(e.name)) continue
        if (++count > MAX_FILES) { this.tooBig = true; return }
        const abs = path.join(this.root, rel)
        try {
          const st = fs.statSync(abs)
          if (st.size > MAX_FILE) continue
          const old = known[rel]
          if (old && old.size === st.size && old.mtimeMs === st.mtimeMs) { out[rel] = old; continue }
          const data = fs.readFileSync(abs)
          const hash = createHash('sha1').update(data).digest('hex')
          if (!fs.existsSync(this.blob(hash))) { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.blob(hash), data) }
          out[rel] = { hash, size: st.size, mtimeMs: st.mtimeMs }
        } catch { if (known[rel] && fs.existsSync(abs)) out[rel] = known[rel] }
      }
    }
    visit('')
    return out
  }

  /** Which commit and branch git is on, read from its files. Git itself is never run. */
  private gitHead(): string {
    for (let dir = this.root; ; dir = path.dirname(dir)) {
      const git = path.join(dir, '.git')
      if (fs.existsSync(git)) {
        try {
          const real = fs.statSync(git).isFile() ? path.resolve(dir, fs.readFileSync(git, 'utf8').replace('gitdir:', '').trim()) : git
          const head = fs.readFileSync(path.join(real, 'HEAD'), 'utf8').trim()
          const ref = /^ref: (.+)$/.exec(head)?.[1]
          if (!ref) return head
          const common = fs.existsSync(path.join(real, 'commondir')) ? path.resolve(real, fs.readFileSync(path.join(real, 'commondir'), 'utf8').trim()) : real
          const file = path.join(common, ref)
          const packed = path.join(common, 'packed-refs')
          const commit = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : fs.existsSync(packed) ? fs.readFileSync(packed, 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`))?.split(' ')[0] : ''
          return `${ref} ${commit ?? ''}`
        } catch { return '' }
      }
      if (path.dirname(dir) === dir) return ''
    }
  }

  /** Notices what changed since the last look. */
  scan(): void {
    if (this.tooBig) return
    const files = this.walk(this.state.files)
    if (this.tooBig) return
    const changes: EditFile[] = []
    let touched = false
    for (const file of new Set([...Object.keys(this.state.files), ...Object.keys(files)])) {
      const before = this.state.files[file]?.hash ?? null
      const after = files[file]?.hash ?? null
      if (before !== after) changes.push({ file, before, after })
      else if (this.state.files[file] !== files[file]) touched = true
    }
    const head = this.gitHead()
    const switched = head !== this.state.head
    if (!changes.length && !switched && !touched) return
    this.state.files = files
    this.state.head = head
    if (changes.length) {
      if (switched) {
        // Switching branch or pulling is not an edit. Undoing across it would mix two versions of your project.
        this.state.edits = []
        this.state.undone = []
      } else this.add(changes)
    }
    this.save()
    if (changes.length) this.prune()
  }

  private add(changes: EditFile[]): void {
    const now = this.now()
    const last = this.state.edits.at(-1)
    this.state.undone = []
    if (last && !last.closed && now - last.last < SAME_EDIT_MS) {
      for (const c of changes) {
        const same = last.files.find((f) => f.file === c.file)
        if (same) same.after = c.after
        else last.files.push(c)
      }
      last.files = last.files.filter((f) => f.before !== f.after)
      last.last = now
      if (!last.files.length) this.state.edits.pop()
      return
    }
    this.state.edits.push({ id: this.state.next++, at: now, last: now, files: changes })
    this.state.edits = this.state.edits.slice(-KEEP)
  }

  /** The next change starts a new edit, even if it comes right away. */
  private close(): void { const last = this.state.edits.at(-1); if (last) last.closed = true }

  /** Marks this moment. Edits after it have a higher number than the one returned. */
  mark(): number { this.scan(); this.close(); this.save(); return this.state.next - 1 }

  since(mark: number): EditInfo[] { return this.state.edits.filter((e) => e.id > mark).map(info).reverse() }
  lastUndone(): EditInfo | null { const e = this.state.undone.at(-1); return e ? info(e) : null }
  last(): EditInfo | null { const e = this.state.edits.at(-1); return e ? info(e) : null }

  /** Puts files back to how they were before the last edit. `rev` is what the person saw on screen. */
  undo(rev?: string): UndoResult {
    this.scan()
    const edit = this.state.edits.at(-1)
    if (!edit) return { ok: false, reason: 'There is no edit to take back.' }
    if (rev && info(edit).rev !== rev) return { ok: false, reason: 'Your code changed again just now. Have a look, then try once more.' }
    const problem = this.put(edit.files.map((f) => ({ file: f.file, from: f.after, to: f.before })))
    if (problem) return { ok: false, reason: problem }
    this.state.edits.pop()
    this.state.undone.push(edit)
    this.close()
    this.save()
    return { ok: true, edit: info(edit) }
  }

  /** The kept edits, newest first, each with what it changed. */
  timeline(): { info: EditInfo; changes: { file: string; before: string; after: string }[] }[] {
    this.scan()
    return this.state.edits.map((e) => ({ info: info(e), changes: e.files.map((f) => ({ file: f.file, before: this.read(f.before), after: this.read(f.after) })) })).reverse()
  }

  /** Back to how it was before this edit: that one and every edit after it, all or none. */
  goBack(rev: string): UndoResult {
    this.scan()
    const from = this.state.edits.findIndex((e) => info(e).rev === rev)
    if (from < 0) return { ok: false, reason: 'Your code changed again just now. Have a look, then try once more.' }
    const gone = this.state.edits.slice(from)
    const net = new Map<string, EditFile>()
    for (const e of gone) for (const f of e.files) { const n = net.get(f.file); if (n) n.after = f.after; else net.set(f.file, { ...f }) }
    const problem = this.put([...net.values()].filter((f) => f.before !== f.after).map((f) => ({ file: f.file, from: f.after, to: f.before })))
    if (problem) return { ok: false, reason: problem }
    this.state.edits = this.state.edits.slice(0, from)
    // "Put the edit back" brings them back one at a time, oldest first.
    this.state.undone.push(...[...gone].reverse())
    this.close()
    this.save()
    return { ok: true, edit: info(gone[0]) }
  }

  /** Changed your mind: puts the edit you took back in again. */
  redo(): UndoResult {
    this.scan()
    const edit = this.state.undone.at(-1)
    if (!edit) return { ok: false, reason: 'There is nothing to put back, or your code changed since.' }
    const problem = this.put(edit.files.map((f) => ({ file: f.file, from: f.before, to: f.after })))
    if (problem) return { ok: false, reason: problem }
    this.state.undone.pop()
    this.state.edits.push({ ...edit, closed: true })
    this.save()
    return { ok: true, edit: info(edit) }
  }

  /** All files or none. Checks everything first, and puts files back if a write fails half way. */
  private put(moves: { file: string; from: string | null; to: string | null }[]): string | null {
    for (const m of moves) {
      if ((this.state.files[m.file]?.hash ?? null) !== m.from) return `${m.file} is not how this edit left it, so nothing was changed.`
      if (m.to && !fs.existsSync(this.blob(m.to))) return `The old version of ${m.file} is no longer saved, so nothing was changed.`
      if (m.from === null && fs.existsSync(path.join(this.root, m.file))) return `${m.file} is in the way, so nothing was changed.`
    }
    const write = (file: string, hash: string | null) => {
      const abs = path.join(this.root, file)
      if (hash === null) return fs.rmSync(abs, { force: true })
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.writeFileSync(abs, fs.readFileSync(this.blob(hash)))
    }
    const done: typeof moves = []
    try {
      for (const m of moves) { done.push(m); write(m.file, m.to) }
    } catch {
      for (const m of done) try { write(m.file, m.from) } catch { /* still saved in the cache folder */ }
      this.state.files = this.walk(this.state.files)
      return "A file couldn't be written, so nothing was changed."
    }
    this.state.files = this.walk(this.state.files)
    return null
  }

  /** Saved text of one side of an edit, for showing what changed. */
  read(hash: string | null): string { try { return hash ? fs.readFileSync(this.blob(hash), 'utf8') : '' } catch { return '' } }

  /** Is this one of the files Undo can put back? */
  knows(file: string): boolean { this.scan(); return !this.tooBig && Object.hasOwn(this.state.files, file) }

  /** The last edit, whole. */
  lastChanges(): { file: string; before: string; after: string }[] {
    return (this.state.edits.at(-1)?.files ?? []).map((f) => ({ file: f.file, before: this.read(f.before), after: this.read(f.after) }))
  }

  /** Per file, how it was at the mark and how it is now. */
  changesSince(mark: number): { file: string; before: string; after: string }[] {
    const net = new Map<string, EditFile>()
    for (const e of this.state.edits) {
      if (e.id <= mark) continue
      for (const f of e.files) { const n = net.get(f.file); if (n) n.after = f.after; else net.set(f.file, { ...f }) }
    }
    return [...net.values()].filter((f) => f.before !== f.after).map((f) => ({ file: f.file, before: this.read(f.before), after: this.read(f.after) }))
  }

  private prune(): void {
    const used = new Set(Object.values(this.state.files).map((f) => f.hash))
    for (const e of [...this.state.edits, ...this.state.undone]) for (const f of e.files) { if (f.before) used.add(f.before); if (f.after) used.add(f.after) }
    for (const name of fs.readdirSync(this.dir)) if (/^[0-9a-f]{40}$/.test(name) && !used.has(name)) fs.rmSync(path.join(this.dir, name), { force: true })
  }
}

function info(e: Edit): EditInfo {
  return {
    id: e.id, at: e.last, rev: createHash('sha1').update(JSON.stringify([e.id, e.files])).digest('hex').slice(0, 12),
    files: e.files.map((f) => ({ file: f.file, change: f.before === null ? 'added' : f.after === null ? 'removed' : 'changed' })),
  }
}

/** The last edit as the running dev server saved it. Only reads, so it is safe from another program. */
export function readLastEdit(root: string): { file: string; before: string; after: string }[] | null {
  const dir = path.join(root, 'node_modules', '.cache', 'whats-this', 'history')
  const blob = (hash: string | null) => { try { return hash && /^[0-9a-f]{40}$/.test(hash) ? fs.readFileSync(path.join(dir, hash), 'utf8') : '' } catch { return '' } }
  try {
    const { edits } = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')) as State
    return (edits.at(-1)?.files ?? []).map((f) => ({ file: f.file, before: blob(f.before), after: blob(f.after) }))
  } catch { return null }
}

const running = new Map<string, History>()
/** One history per project, however often the dev server restarts itself. */
export function historyFor(root: string): History {
  let h = running.get(root)
  if (!h) running.set(root, (h = new History(root)))
  return h
}

// ---------- what changed, line by line ----------

/** A small diff: "-" lines were there before, "+" lines are there now, with a little around them. */
export function lineDiff(before: string, after: string, around = 1): string {
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length, endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const x = a.slice(start, endA), y = b.slice(start, endB)
  const ops: { sign: ' ' | '-' | '+'; text: string; line: number }[] = []
  if (x.length * y.length > 2_000_000) {
    x.forEach((t, i) => ops.push({ sign: '-', text: t, line: start + i + 1 })); y.forEach((t, i) => ops.push({ sign: '+', text: t, line: start + i + 1 }))
  } else {
    const len = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1))
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) len[i][j] = x[i] === y[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
    let i = 0, j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { ops.push({ sign: ' ', text: x[i], line: start + j + 1 }); i++; j++ }
      else if (i < x.length && (j >= y.length || len[i + 1][j] >= len[i][j + 1])) ops.push({ sign: '-', text: x[i++], line: start + j + 1 })
      else ops.push({ sign: '+', text: y[j], line: start + ++j })
    }
  }
  const all = [
    ...a.slice(Math.max(0, start - around), start).map((text, k) => ({ sign: ' ' as const, text, line: Math.max(0, start - around) + k + 1 })),
    ...ops,
    ...b.slice(endB, endB + around).map((text, k) => ({ sign: ' ' as const, text, line: endB + k + 1 })),
  ]
  const keep = all.map((_, i) => all.slice(Math.max(0, i - around), i + around + 1).some((o) => o.sign !== ' '))
  const out: string[] = []
  all.forEach((o, i) => {
    if (!keep[i]) return
    if (!keep[i - 1]) out.push(`@@ line ${o.line}`)
    out.push(o.sign + o.text)
  })
  return out.join('\n')
}
