import { describe, it, expect } from 'vitest'
import { createServer, build } from 'vite'
import { fileURLToPath } from 'node:url'
import whatsThis from '../src/vite'

const root = fileURLToPath(new URL('../example', import.meta.url))

describe('Vite plugin', () => {
  it('only runs on the dev server', () => {
    expect(whatsThis().apply).toBe('serve')
    expect(whatsThis().enforce).toBe('pre')
  })

  it('tags the example app when served', async () => {
    const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] } })
    try {
      const out = await server.transformRequest('/src/App.tsx')
      expect(out?.code).toContain('"data-wt-loc": "src/App.tsx:19:5"')
      expect(out?.code).toContain('"data-wt-loc": "src/App.tsx:29:7"')
    } finally {
      await server.close()
    }
  }, 30_000)

  it('leaves production builds untouched', async () => {
    const result: any = await build({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', build: { write: false } })
    const js = result.output.filter((o: any) => o.type === 'chunk').map((o: any) => o.code).join('')
    expect(js).toContain('Checkout')
    expect(js).not.toContain('data-wt-loc')
  }, 60_000)
})
