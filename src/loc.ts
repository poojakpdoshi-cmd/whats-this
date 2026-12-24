export interface SourceLocation {
  file: string
  line: number
  column: number
}

/** Turns "src/App.tsx:12:5" back into its parts. Returns null when it isn't one. */
export function parseLoc(value: string): SourceLocation | null {
  const m = /^(.+):(\d+):(\d+)$/.exec(value)
  if (!m) return null
  return { file: m[1], line: Number(m[2]), column: Number(m[3]) }
}

/** "ProductCard.tsx". Next.js apps have many files called page.tsx, so those keep their folder: "app/cart/page.tsx". */
export function shortFile(file: string): string {
  const name = file.split('/').pop()!
  return /^(page|layout|route|template|default|loading|error|not-found)\.[jt]sx?$/.test(name) ? file : name
}
