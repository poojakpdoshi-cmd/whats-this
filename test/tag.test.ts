import { describe, it, expect } from 'vitest'
import { tagJsx, parseLoc, isJsxFile } from '../src/tag'

const root = '/proj'
const tag = (code: string, id = '/proj/src/App.tsx') => tagJsx(code, id, { root })

describe('tagJsx', () => {
  it('tags host elements with file, line and column', () => {
    const code = ['export const A = () => (', '  <div>', '    <button>Go</button>', '  </div>', ')'].join('\n')
    const out = tag(code)!
    expect(out.count).toBe(2)
    expect(out.code).toContain('<div data-wt-loc="src/App.tsx:2:3">')
    expect(out.code).toContain('<button data-wt-loc="src/App.tsx:3:5">Go</button>')
  })

  it('tags components so clicks land where you used them, but leaves React building blocks alone', () => {
    const code = 'const A = () => <><Button /><motion.div /><span data-wt-loc="x:1:1" /><b /><Ctx.Provider value={1}><Suspense><Fragment /></Suspense></Ctx.Provider></>'
    const out = tag(code)!
    expect(out.count).toBe(3)
    expect(out.code).toContain('<Button data-wt-loc="src/App.tsx:1:19" />')
    expect(out.code).toContain('<motion.div data-wt-loc="src/App.tsx:1:29" />')
    expect(out.code).toContain('<span data-wt-loc="x:1:1" />')
    expect(out.code).toContain('<b data-wt-loc="src/App.tsx:1:71" />')
    expect(out.code).toContain('<Ctx.Provider value={1}><Suspense><Fragment /></Suspense></Ctx.Provider>')
    expect(tagJsx(code, '/proj/src/App.tsx', { root, components: false })!.count).toBe(1)
  })

  it('puts the tag before spread props, so a component passing props down keeps the outer place', () => {
    const out = tag('const B = (props) => <button className="x" {...props} />')!
    expect(out.code).toContain('<button data-wt-loc="src/App.tsx:1:22" className="x" {...props} />')
  })

  it('parses TypeScript in .tsx files', () => {
    const code = 'type P = { n: number }\nexport function A<T>({ n }: P) { return <p>{n as number}</p> }'
    expect(tag(code)!.code).toContain('<p data-wt-loc="src/App.tsx:2:41">')
  })

  it('handles .jsx files, self-closing tags and attributes', () => {
    const code = 'export const A = () => <input type="text" onChange={() => {}} />'
    expect(tag(code, '/proj/src/A.jsx')!.code).toContain('<input data-wt-loc="src/A.jsx:1:24" type="text"')
  })

  it('skips node_modules, non-JSX files, files with no JSX and broken files', () => {
    expect(tag('<div />', '/proj/node_modules/x/A.jsx')).toBeNull()
    expect(tag('const a = 1 < 2', '/proj/src/a.ts')).toBeNull()
    expect(tag('const a = 1 < 2')).toBeNull()
    expect(tag('const A = () => <div>')).toBeNull()
  })

  it('ignores the query part of Vite ids', () => {
    expect(isJsxFile('/proj/src/App.tsx?v=123')).toBe(true)
    expect(tag('const A = () => <i />', '/proj/src/App.tsx?v=1')!.code).toContain('src/App.tsx:1:17')
  })

  it('returns a source map', () => {
    const out = tag('const A = () => <i />')!
    expect(out.map.sources).toEqual(['/proj/src/App.tsx'])
    expect(out.map.mappings.length).toBeGreaterThan(0)
  })
})

describe('parseLoc', () => {
  it('reads a location back', () => {
    expect(parseLoc('src/components/Pay Button.tsx:42:7')).toEqual({ file: 'src/components/Pay Button.tsx', line: 42, column: 7 })
    expect(parseLoc('nope')).toBeNull()
  })
})
