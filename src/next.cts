/**
 * WhatsThis for Next.js. Dev server only: `next build` and `next start` get your config back unchanged.
 *
 *   import withWhatsThis from 'whats-this/next'
 *   export default withWhatsThis(nextConfig)
 *
 * This small file is CommonJS so it loads from next.config.js, .mjs and .ts alike.
 */
type ExplainOptions = import('./explain.js', { with: { 'resolution-mode': 'import' } }).ExplainOptions

declare namespace withWhatsThis {
  export interface WhatsThisNextOptions {
    /** Show the one-time "hold Alt and click" hint. Default: true */
    hint?: boolean
    /** Also tag components like <Button>, so clicks land on the line where you used them. Default: true */
    components?: boolean
    /** How explanations are made: your key, a local model, or none. Default: auto. */
    explain?: ExplainOptions
    /** Your project's main folder. Default: the folder you start Next.js in. */
    root?: string
    /** Keep old versions of your code on this computer, for Undo. Default: true */
    undo?: boolean
    /** Break check: paths that only read although they use POST, like ['/api/search']. */
    checkAllow?: string[]
  }
}

function withWhatsThis(config: unknown = {}, options: withWhatsThis.WhatsThisNextOptions = {}) {
  return async (phase: string, context: unknown): Promise<any> => {
    const own = await (typeof config === 'function' ? config(phase, context) : config)
    // Same value as PHASE_DEVELOPMENT_SERVER in next/constants.
    if (phase !== 'phase-development-server') return own
    const file = './next-config.js'
    const { devConfig } = await import(file)
    return devConfig(own ?? {}, options)
  }
}

export = withWhatsThis
