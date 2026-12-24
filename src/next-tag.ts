/** What WhatsThis adds to each file of a Next.js app in dev: the tags, and the overlay's script. */
import path from 'node:path'
import { tagJsx } from './tag.js'

/**
 * Where the overlay and its endpoints live on your dev server. It sits under
 * /_next/static because most middleware (login checks, languages) skips that
 * path, and because Next.js already blocks other websites from reaching it.
 */
export const NEXT_BASE = '/_next/static/__whatsthis'
export const CLIENT_SCRIPT = `${NEXT_BASE}/client.js`

export interface NextTagOptions {
  root: string
  components?: boolean
}

const ON_PAGE = `
;if (typeof window !== 'undefined' && !document.querySelector('script[src="${CLIENT_SCRIPT}"]')) {
  document.head.appendChild(Object.assign(document.createElement('script'), { type: 'module', src: '${CLIENT_SCRIPT}' }))
}
`

export function tagNextFile(code: string, file: string, options: NextTagOptions): { code: string; map?: any } | null {
  const rel = path.relative(options.root, file).split(path.sep).join('/')
  const tagged = tagJsx(code, file, { root: options.root, components: options.components, js: true, bodyScript: CLIENT_SCRIPT })
  // The Pages Router may have no file with a <body>, so its pages load the overlay themselves.
  const isPage = /^(src\/)?pages\/(?!api\/|_document\.)/.test(rel) && !rel.endsWith('.d.ts')
  if (!isPage) return tagged
  return { code: (tagged?.code ?? code) + ON_PAGE, map: tagged?.map }
}
