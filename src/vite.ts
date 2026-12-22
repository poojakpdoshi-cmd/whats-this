import type { Plugin } from 'vite'
import { tagJsx, DEFAULT_ATTRIBUTE } from './tag.js'

export interface WhatsThisOptions {
  /** Attribute name written on each element. Default: data-wt-loc */
  attribute?: string
}

/**
 * WhatsThis Vite plugin. Dev server only: production builds are untouched.
 *
 *   import whatsThis from 'whats-this/vite'
 *   export default { plugins: [whatsThis(), react()] }
 */
export default function whatsThis(options: WhatsThisOptions = {}): Plugin {
  let root = process.cwd()
  return {
    name: 'whats-this',
    enforce: 'pre',
    apply: 'serve',
    configResolved(config) {
      root = config.root
    },
    transform(code, id) {
      const result = tagJsx(code, id, { root, attribute: options.attribute ?? DEFAULT_ATTRIBUTE })
      if (!result) return null
      return { code: result.code, map: result.map }
    },
  }
}

export { whatsThis, tagJsx }
export { parseLoc, DEFAULT_ATTRIBUTE } from './tag.js'
export type { SourceLocation } from './tag.js'
