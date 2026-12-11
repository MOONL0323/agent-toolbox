export function getByPath(root: unknown, dottedPath: string): unknown {
  if (!dottedPath) return root
  const segments = dottedPath.replace(/^\$\.?/, '').split('.').filter(Boolean)
  let current: unknown = root
  for (const segment of segments) {
    if (current === null || current === undefined) return undefined
    if (Array.isArray(current)) {
      const idx = Number(segment)
      if (!Number.isInteger(idx)) return undefined
      current = current[idx]
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[segment]
    } else {
      return undefined
    }
  }
  return current
}

/**
 * Interpolates `{{path.to.value}}` placeholders from a scope object and
 * `${ENV_NAME}` placeholders from environment variables (without leaking missing secrets).
 */
export function renderTemplateString(
  template: string,
  scope: Record<string, unknown>,
  env: Record<string, string | undefined> = process.env,
): string {
  const withScope = template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, path: string) => {
    const value = getByPath(scope, path)
    if (value === undefined || value === null) return ''
    if (typeof value === 'object') return JSON.stringify(value)
    return String(value)
  })
  return withScope.replace(/\$\{([A-Z0-9_]+)\}/g, (_match, envName: string) => {
    return env[envName] ?? ''
  })
}

export function renderTemplateValue(
  value: unknown,
  scope: Record<string, unknown>,
  env: Record<string, string | undefined> = process.env,
): unknown {
  if (typeof value === 'string') {
    return renderTemplateString(value, scope, env)
  }
  if (Array.isArray(value)) {
    return value.map((item) => renderTemplateValue(item, scope, env))
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = renderTemplateValue(v, scope, env)
    }
    return out
  }
  return value
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === undefined || raw === null || raw === '') return fallback
  if (typeof raw !== 'string') return raw as T
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** Truncates oversized outputs so self-hosted LLMs keep clean KV-cache headroom. */
export function shapeOutputForAgent(value: unknown, maxChars = 4000): unknown {
  if (typeof value === 'string') {
    if (value.length <= maxChars) return value
    const omitted = value.length - maxChars
    return `${value.slice(0, maxChars)}\n... [truncated ${omitted} chars for context protection]`
  }
  const serialized = JSON.stringify(value)
  if (serialized === undefined || serialized.length <= maxChars) return value
  return {
    truncated: true,
    preview: `${serialized.slice(0, maxChars)}...`,
    totalChars: serialized.length,
    note: 'Output was trimmed by agent-toolbox to protect model context window.',
  }
}
