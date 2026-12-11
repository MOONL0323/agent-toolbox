import type { ToolTemplate } from './types.js'

export interface SecretFinding {
  file: string
  line: number
  rule: string
  snippet: string
}

const SECRET_RULES: Array<{ name: string; regex: RegExp }> = [
  { name: 'GitHub Token', regex: /\b(?:ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { name: 'GitLab Personal Access Token', regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'API Secret Key (sk-)', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Slack Token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'Bearer Token', regex: /Bearer\s+[A-Za-z0-9._-]{16,}/gi },
  { name: 'JWT Token', regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: 'Private Key Header', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'URL Embedded Credentials', regex: /https?:\/\/[^/\s:@]+:[^/\s@]+@[^\s]+/gi },
  {
    name: 'Hardcoded Secret Assignment',
    regex: /\b(?:api_?key|secret_?key|access_?token|private_?token|password|passwd|cookie)\s*[:=]\s*["'](?![$\{])[^"'\s]{12,}["']/gi,
  },
]

const PROMPT_INJECTION_RULES: Array<{ name: string; regex: RegExp }> = [
  {
    name: 'Prompt Injection Override',
    regex: /ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+system\s+prompt|exfiltrate\s+secrets/i,
  },
]

export function maskSecrets(input: string): string {
  let out = input
  for (const rule of SECRET_RULES) {
    const re = new RegExp(rule.regex.source, rule.regex.flags)
    out = out.replace(re, '[REDACTED]')
  }
  return out
}

export function scanTextForSecrets(text: string, file = 'inline'): SecretFinding[] {
  const findings: SecretFinding[] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    for (const rule of SECRET_RULES) {
      const re = new RegExp(rule.regex.source, rule.regex.flags)
      if (re.test(line)) {
        findings.push({
          file,
          line: i + 1,
          rule: rule.name,
          snippet: maskSecrets(line.trim()).slice(0, 120),
        })
      }
    }
    for (const pi of PROMPT_INJECTION_RULES) {
      if (pi.regex.test(line)) {
        findings.push({
          file,
          line: i + 1,
          rule: pi.name,
          snippet: line.trim().slice(0, 120),
        })
      }
    }
  }
  return findings
}

/** Redacts secret_ref fields and scans/redacts any accidental inline secrets in instance config before export or share. */
export function redactConfigForExport(
  config: Record<string, unknown>,
  template?: ToolTemplate,
): Record<string, unknown> {
  const secretKeys = new Set(
    (template?.configFields ?? []).filter((f) => f.type === 'secret_ref').map((f) => f.key),
  )
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(config ?? {})) {
    if (secretKeys.has(k)) {
      // Preserve env var reference names (e.g. "CI_PIPELINE_TOKEN" or "${CI_TOKEN}"), strip raw credentials
      const str = typeof v === 'string' ? v.trim() : ''
      if (/^[A-Z0-9_]{2,64}$/.test(str) || /^\$\{[A-Z0-9_]{2,64}\}$/.test(str)) {
        out[k] = str
      } else {
        out[k] = ''
      }
      continue
    }
    if (typeof v === 'string') {
      out[k] = maskSecrets(v)
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactConfigForExport(v as Record<string, unknown>)
    } else {
      out[k] = v
    }
  }
  return out
}

/** Strips absolute home directory paths so exported manifests stay portable across machines. */
export function stripLocalPaths(text: string): string {
  return text
    .replace(/\/Users\/[A-Za-z0-9._-]+\//g, '~/')
    .replace(/\/home\/[A-Za-z0-9._-]+\//g, '~/')
    .replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/g, '~/')
}
