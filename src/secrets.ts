/** Hides things that look like secrets before any code leaves the dev server. */

const PATTERNS: [RegExp, string][] = [
  [/sk-ant-[A-Za-z0-9_-]{10,}/g, '[hidden key]'],
  [/sk-(proj-)?[A-Za-z0-9_-]{16,}/g, '[hidden key]'],
  [/AKIA[0-9A-Z]{16}/g, '[hidden key]'],
  [/gh[pousr]_[A-Za-z0-9]{20,}/g, '[hidden key]'],
  [/xox[abpr]-[A-Za-z0-9-]{10,}/g, '[hidden key]'],
  [/AIza[0-9A-Za-z_-]{30,}/g, '[hidden key]'],
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '[hidden token]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[hidden private key]'],
]

// password = "hunter2", apiKey: 'abc', SECRET_TOKEN = `x`
const ASSIGN = /((?:pass(?:word)?|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth)[A-Za-z0-9_]*["']?\s*[:=]\s*)(["'`])([^"'`\n]{4,})\2/gi

export function redactSecrets(code: string): { code: string; hidden: number } {
  let hidden = 0
  let out = code
  for (const [re, label] of PATTERNS) out = out.replace(re, () => { hidden++; return label })
  out = out.replace(ASSIGN, (_m, lead, q, value) => {
    if (/\[hidden/.test(value)) return `${lead}${q}${value}${q}`
    hidden++
    return `${lead}${q}[hidden]${q}`
  })
  return { code: out, hidden }
}

export function looksSecret(code: string): boolean {
  return redactSecrets(code).hidden > 0
}
