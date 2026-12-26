/** Notices errors while you use your app, and works out which line of your own code each one started on. */

export interface RawFrame { fn: string; url: string; line: number; column: number }
export interface SentFrame { fn: string; file: string; line: number; column: number; exact?: boolean }
export interface Problem { message: string; frames: RawFrame[]; fixed?: SentFrame[]; at: number; crash: boolean; count: number }

const NOT_YOURS = /node_modules|\/@vite\/|\/@react-refresh|\/@whats-this\/|whats-this\/(src|dist)|__whatsthis|react-dom|\/@id\/|^node:|next\/dist|\[turbopack\]|chrome-extension:/

/** Chrome writes "at pay (http://...:12:5)", Firefox and Safari write "pay@http://...:12:5". */
export function parseStack(stack: string): RawFrame[] {
  const out: RawFrame[] = []
  for (const l of stack.split('\n')) {
    const m = /^\s*at (?:async )?(?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(l) ?? /^(.*?)@(.+?):(\d+):(\d+)$/.exec(l.trim())
    if (!m || NOT_YOURS.test(m[2]) || NOT_YOURS.test(m[1] ?? '')) continue
    out.push({ fn: (m[1] ?? '').replace(/^(async|new|Object\.|Module\.)\s*/, '').replace(/ \[as .*$/, ''), url: m[2], line: Number(m[3]), column: Number(m[4]) })
  }
  return out.slice(0, 12)
}

// ---------- source maps ----------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
/** Which line of the original file a place in the served file came from. */
export function originalPlace(map: any, line: number, column: number): { source: string; line: number; column: number } | null {
  if (Array.isArray(map?.sections)) {
    const s = [...map.sections].reverse().find((x: any) => x.offset.line < line - 1 || (x.offset.line === line - 1 && x.offset.column <= column - 1))
    return s ? originalPlace(s.map, line - s.offset.line, line - 1 === s.offset.line ? column - s.offset.column : column) : null
  }
  if (typeof map?.mappings !== 'string') return null
  let src = 0, oLine = 0, oCol = 0
  let best: { source: string; line: number; column: number } | null = null
  const rows = map.mappings.split(';')
  for (let l = 0; l < rows.length && l < line; l++) {
    let col = 0
    for (const seg of rows[l] ? rows[l].split(',') : []) {
      const n: number[] = []
      let value = 0, shift = 0
      for (const ch of seg) { const d = B64.indexOf(ch); value += (d & 31) << shift; if (d & 32) shift += 5; else { n.push(value & 1 ? -(value >> 1) : value >> 1); value = shift = 0 } }
      col += n[0]
      if (n.length < 4) continue
      src += n[1]; oLine += n[2]; oCol += n[3]
      if (l === line - 1 && (col <= column - 1 || !best)) best = { source: (map.sourceRoot ?? '') + map.sources[src], line: oLine + 1, column: oCol + 1 }
    }
  }
  return best
}

async function mapFor(url: string): Promise<any> {
  const code = await (await fetch(url, { cache: 'force-cache' })).text()
  const ref = [...code.matchAll(/\/\/[#@] sourceMappingURL=(\S+)/g)].at(-1)?.[1]
  if (!ref) return null
  const data = /^data:[^,]*base64,(.*)$/.exec(ref)
  if (data) return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data[1]), (c) => c.charCodeAt(0))))
  return (await fetch(new URL(ref, url))).json()
}

/** Places in your own files, as well as they can be known. Your dev server is the only one asked. */
export async function yourFrames(frames: RawFrame[]): Promise<SentFrame[]> {
  const maps = new Map<string, Promise<any>>()
  const out = await Promise.all(frames.slice(0, 5).map(async (f): Promise<SentFrame> => {
    let file = f.url
    try {
      const u = new URL(f.url, location.href)
      if (u.origin !== location.origin || !/^https?:$/.test(u.protocol)) return { fn: f.fn, file: u.protocol.startsWith('webpack') ? f.url : '', line: 0, column: 0 }
      file = u.pathname
      if (!maps.has(f.url)) maps.set(f.url, mapFor(f.url).catch(() => null))
      const map = await maps.get(f.url)
      const p = map && originalPlace(map, f.line, f.column)
      // Vite serves each file at its own address. Bundled files name the source in the map instead.
      if (p) return { fn: f.fn, file: /\.[jt]sx?$/.test(file) && !/\/_next\//.test(file) && file.split('/').pop() === p.source.split('/').pop() ? file : p.source, line: p.line, column: p.column, exact: true }
    } catch { /* go by the name */ }
    return { fn: f.fn, file: /\/_next\//.test(file) ? '' : file, line: 0, column: 0 }
  }))
  return out.filter((f) => !/node_modules|next\/dist/.test(f.file))
}

// ---------- noticing ----------

const NOISE = /^\[(vite|hmr)\]|Download the React DevTools|ResizeObserver loop|^The above error occurred|WhatsThis/i

export function watchCrashes(onChange: () => void): { list: Problem[]; add(message: string, stack: string, crash: boolean, fixed?: SentFrame[]): void; clear(): void; stop(): void } {
  const list: Problem[] = []
  const add = (message: string, stack: string, crash: boolean, fixed?: SentFrame[]) => {
    message = message.replace(/^(Uncaught|Warning:)\s+/, '').trim().slice(0, 1500)
    if (!message || NOISE.test(message)) return
    const first = message.split('\n')[0].replace(/^(\w*Error): /, '')
    const same = list.find((p) => p.message.split('\n')[0].replace(/^(\w*Error): /, '') === first)
    if (same) { same.count++; same.crash ||= crash; if (!same.frames.length) same.frames = parseStack(stack); same.at = Date.now() } else list.unshift({ message, frames: parseStack(stack), ...(fixed ? { fixed } : {}), at: Date.now(), crash, count: 1 })
    list.length = Math.min(list.length, 10)
    onChange()
  }
  const onError = (e: ErrorEvent) => { if (e.message) add(e.message, e.error?.stack ?? (e.filename ? `at ${e.filename}:${e.lineno}:${e.colno}` : ''), true) }
  const onReject = (e: PromiseRejectionEvent) => add(e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : String(e.reason ?? 'A promise failed'), e.reason?.stack ?? '', true)
  const real = console.error
  const mine = function (this: unknown, ...args: unknown[]) {
    try {
      const err = args.find((a): a is Error => a instanceof Error)
      // React writes "Warning: %s", then the words.
      let text = String(args[0] instanceof Error ? `${args[0].name}: ${args[0].message}` : args[0] ?? '')
      let i = 1
      text = text.replace(/%[sodifOc]/g, (t) => { const a = args[i++]; return t === '%c' ? '' : a instanceof Error ? a.message : typeof a === 'string' || typeof a === 'number' ? String(a) : '' })
      const said = args.map((a) => (typeof a === 'string' ? a : '')).find((a) => /^\s*at \w|\n\s+at /.test(a)) ?? ''
      if (err || /error|warning|fail|key|hydrat|invalid|cannot|uncontrolled/i.test(text)) {
        // React says this when a part could not be drawn: a real crash, though no error event follows in every framework.
        const drew = !!err && args.some((a) => typeof a === 'string' && /error occurred in/.test(a))
        add(err ? `${err.name}: ${err.message}` : text.split('\n').slice(0, 3).join('\n'), err?.stack ?? said, drew)
      }
    } catch { /* never get in the way of the message itself */ }
    return real.apply(console, args)
  }
  console.error = mine
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onReject)
  // Errors from before WhatsThis was ready.
  for (const e of ((window as any).__whatsthisEarly ?? []) as { message: string; stack: string }[]) add(e.message, e.stack, true)
  ;(window as any).__whatsthisEarly = undefined
  return {
    list, add,
    clear() { list.length = 0; onChange() },
    stop() { if (console.error === mine) console.error = real;  window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onReject) },
  }
}

/**
 * Runs before your app does, so a crash on the very first line is noticed too.
 * Chrome keeps quiet about an answer that can't be read ("<!doctype" where data should be), one of the
 * most common mistakes. The same error made here is an ordinary one, and knows the line that asked.
 */
export const EARLY_SCRIPT = `window.__whatsthisEarly=[];(function(){function n(m,s){var l=window.__whatsthisEarly;if(l&&l.length<5)l.push({message:String(m),stack:s||''})}addEventListener('error',function(e){if(e.message)n(e.message,e.error&&e.error.stack)});addEventListener('unhandledrejection',function(e){var r=e.reason;n(r&&r.message||r,r&&r.stack)});var P=window.Response&&Response.prototype,j=P&&P.json;if(j)P.json=function(){var a=new Error().stack||'';return j.call(this).catch(function(e){if(!(e instanceof SyntaxError))throw e;var x=new SyntaxError(e.message);try{x.stack='SyntaxError: '+e.message+'\\n'+a.split('\\n').slice(1).join('\\n')}catch(y){}throw x})}})()`
