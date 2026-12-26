import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { History, lineDiff } from '../src/history'

let root: string
let clock = 0
const file = (f: string) => path.join(root, f)
const put = (f: string, text: string | Buffer) => { fs.mkdirSync(path.dirname(file(f)), { recursive: true }); fs.writeFileSync(file(f), text) }
const get = (f: string) => fs.readFileSync(file(f), 'utf8')
const later = (ms = 60_000) => { clock += ms }
const start = () => new History(root, () => clock)

beforeEach(() => {
  root = fs.mkdtempSync('/tmp/wt-history-')
  clock = 1_000_000
  put('src/App.tsx', 'one\n'); put('src/cart.ts', 'cart\r\n'); put('.env.local', 'KEY=1\n'); put('package.json', '{}')
  put('node_modules/x/index.js', 'lib')
})

describe('Undo', () => {
  it('goes back over several edits at once, and brings them in again one at a time', () => {
    const h = start()
    put('src/App.tsx', 'two\n'); h.scan(); later()
    put('src/App.tsx', 'three\n'); put('src/new.ts', 'new'); h.scan(); later()
    put('src/App.tsx', 'four\n'); h.scan(); later()
    const t = h.timeline()
    expect(t.map((e) => e.changes.length)).toEqual([1, 2, 1])
    expect(t[0].changes[0]).toEqual({ file: 'src/App.tsx', before: 'three\n', after: 'four\n' })
    expect(h.goBack('nope').ok).toBe(false)
    expect(h.goBack(t[1].info.rev).ok).toBe(true)
    expect(get('src/App.tsx')).toBe('two\n')
    expect(fs.existsSync(file('src/new.ts'))).toBe(false)
    expect(h.timeline()).toHaveLength(1)
    expect(h.redo().ok).toBe(true)
    expect(get('src/App.tsx')).toBe('three\n'); expect(get('src/new.ts')).toBe('new')
    expect(h.redo().ok).toBe(true)
    expect(get('src/App.tsx')).toBe('four\n')
  })

  it('takes back only the last edit, over several files, and can put it back', () => {
    const h = start()
    const mark = h.mark()
    put('src/App.tsx', 'good change\n'); h.scan(); later()
    put('src/App.tsx', 'good change\nbad\n'); h.scan(); later(3000)
    put('src/new.ts', 'added'); fs.rmSync(file('src/cart.ts')); h.scan()
    expect(h.since(mark)).toHaveLength(2)
    expect(h.since(mark)[0].files.map((f) => `${f.change} ${f.file}`).sort()).toEqual(['added src/new.ts', 'changed src/App.tsx', 'removed src/cart.ts'])
    expect(h.undo()).toMatchObject({ ok: true })
    expect(get('src/App.tsx')).toBe('good change\n') // the earlier edit stays
    expect(get('src/cart.ts')).toBe('cart\r\n') // byte for byte
    expect(fs.existsSync(file('src/new.ts'))).toBe(false)
    expect(h.redo()).toMatchObject({ ok: true })
    expect(get('src/App.tsx')).toBe('good change\nbad\n')
    expect(get('src/new.ts')).toBe('added')
    expect(fs.existsSync(file('src/cart.ts'))).toBe(false)
    h.undo(); h.undo()
    expect(get('src/App.tsx')).toBe('one\n')
    expect(h.undo()).toEqual({ ok: false, reason: 'There is no edit to take back.' })
  })

  it('refuses when the code changed after you looked', () => {
    const h = start()
    put('src/App.tsx', 'two\n'); h.scan()
    const seen = h.last()!.rev
    put('src/App.tsx', 'two, and your own words\n')
    expect(h.undo(seen)).toMatchObject({ ok: false, reason: expect.stringContaining('changed again') })
    expect(get('src/App.tsx')).toBe('two, and your own words\n')
  })

  it('never touches keys, packages or git, and forgets edits when you switch branch', () => {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root, stdio: 'pipe' }).toString()
    put('.gitignore', 'node_modules\n'); git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'a')
    const h = start()
    put('.env.local', 'KEY=2\n'); put('package.json', '{"a":1}'); put('node_modules/x/index.js', 'lib2'); h.scan()
    expect(h.last()).toBeNull()
    put('src/App.tsx', 'two\n'); h.scan()
    git('commit', '-qam', 'b'); h.scan() // saving to git is not an edit
    const log = git('log', '--format=%H')
    expect(h.undo()).toMatchObject({ ok: true })
    expect(get('src/App.tsx')).toBe('one\n')
    expect(git('log', '--format=%H')).toBe(log)
    expect(git('status', '--porcelain')).toContain('M src/App.tsx') // shows as an ordinary change
    git('checkout', '-q', '.'); h.scan(); later()
    git('checkout', '-q', '-b', 'other', 'HEAD~1'); h.scan()
    expect(h.last()).toBeNull()
  })

  it('remembers across restarts, including edits made while the app was off', () => {
    const h = start()
    put('src/App.tsx', 'two\n'); h.scan()
    put('src/App.tsx', 'three\n')
    const again = start()
    expect(again.undo()).toMatchObject({ ok: true })
    expect(get('src/App.tsx')).toBe('two\n')
    expect(again.undo()).toMatchObject({ ok: true })
    expect(get('src/App.tsx')).toBe('one\n')
  })

  it('does not follow links out of the project', () => {
    const outside = fs.mkdtempSync('/tmp/wt-outside-')
    fs.writeFileSync(`${outside}/mine.ts`, 'mine')
    fs.symlinkSync(outside, file('src/linked')); fs.symlinkSync(`${outside}/mine.ts`, file('src/mine.ts'))
    const h = start()
    fs.writeFileSync(`${outside}/mine.ts`, 'mine 2'); h.scan()
    expect(h.last()).toBeNull()
  })

  it('changes nothing when one file cannot be put back', () => {
    const h = start()
    put('src/App.tsx', 'two\n'); put('src/cart.ts', 'two\n'); h.scan()
    const dir = path.join(root, 'node_modules/.cache/whats-this/history')
    for (const f of fs.readdirSync(dir)) if (f !== 'index.json' && fs.readFileSync(path.join(dir, f), 'utf8') === 'cart\r\n') fs.rmSync(path.join(dir, f))
    expect(h.undo()).toMatchObject({ ok: false })
    expect([get('src/App.tsx'), get('src/cart.ts')]).toEqual(['two\n', 'two\n'])
  })
})

describe('lineDiff', () => {
  it('shows only the lines that changed', () => {
    expect(lineDiff('a\nb\nc\nd\ne\nf', 'a\nb\nC\nd\ne\nf\ng')).toBe('@@ line 2\n b\n-c\n+C\n d\n@@ line 6\n f\n+g')
    expect(lineDiff('', 'x')).toBe('@@ line 1\n-\n+x')
  })
})
