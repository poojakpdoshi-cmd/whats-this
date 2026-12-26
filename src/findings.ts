/** What a page check found. Used by the phone check, the easy-to-use check and "What if?". */
export interface PageFinding {
  level: 'bad' | 'look' | 'good'
  /** 'a button that says "Pay"' */
  what: string
  lines: string[]
  loc?: string
  form?: string
  kind?: string
  label?: string
  components?: string[]
  /** What to ask an AI for. */
  problem: string
}
