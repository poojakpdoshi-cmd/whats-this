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

/** Surely a key, not just a name with "token" in it. For warnings: hiding too much is fine, crying wolf is not. */
export function hasKey(code: string, sure = false): boolean {
  if (PATTERNS.some(([re]) => { re.lastIndex = 0; const m = re.exec(code); re.lastIndex = 0; return !!m && !/x{6}|\.\.\.|example/i.test(m[0]) })) return true
  if (!sure) for (const m of code.matchAll(ASSIGN)) {
    const [, lead, , v] = m
    if (/\$\{|\s|^https?:|^[./]|^(your|my|test|example|changeme|placeholder)/i.test(v) || !/\d/.test(v) || !/[a-z]/i.test(v)) continue
    // "auth_token_v2" and "bulletproof-token" are names, not keys. "hunter2" as a password is one.
    if (/^[a-z]+([_.:-][a-z]+)*([_.:-]?v?\d{1,2})?$/i.test(v) && !(/^pass/i.test(lead) && v.length >= 6)) continue
    if (v.length >= (/^pass/i.test(lead) ? 6 : 12)) return true
  }
  return false
}

export function looksSecret(code: string): boolean {
  return redactSecrets(code).hidden > 0
}
