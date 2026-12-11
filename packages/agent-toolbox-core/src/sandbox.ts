import { spawn } from 'node:child_process'
import vm from 'node:vm'
import { maskSecrets } from './security.js'
import type { ExecutionLogLine, ToolInstance, ToolMethod } from './types.js'

export { maskSecrets } from './security.js'

const BLOCKED_SHELL_COMMANDS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'csh', 'fish', 'cmd', 'powershell', 'pwsh'])

const REDLINE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+\/(\s|$|\*)/, reason: '禁止破坏性根目录删除命令 (rm -rf /)' },
  { pattern: /["']rm["'][\s\S]{0,40}["']-[a-zA-Z]*r[a-zA-Z]*f["'][\s\S]{0,20}["']\/["']/, reason: '禁止破坏性根目录删除命令 (rm -rf /)' },
  { pattern: /\b(mkfs|dd\s+if=|shutdown|reboot|halt|poweroff)\b/, reason: '禁止危险系统级破坏命令' },
  { pattern: /\/etc\/shadow|~\/\.ssh\/id_rsa|\.ssh\/id_ed25519/, reason: '禁止读取系统敏感私钥或密码文件' },
  { pattern: /process\.exit\s*\(|constructor\s*\.\s*constructor/, reason: '禁止中止宿主进程或逃逸沙箱上下文' },
]

export function checkStaticRedlines(text: string): string | null {
  for (const rule of REDLINE_PATTERNS) {
    if (rule.pattern.test(text)) {
      return `静态安全红线拦截：${rule.reason}`
    }
  }
  return null
}

export function findSimilarMethods(
  existing: ToolMethod[],
  candidateName: string,
  candidateDesc: string,
): Array<{ name: string; scope: string; description: string }> {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 2)
  const candTokens = new Set([...norm(candidateName), ...norm(candidateDesc)])
  if (candTokens.size === 0) return []
  const hits: Array<{ name: string; scope: string; description: string; score: number }> = []
  for (const m of existing) {
    if (m.scope === 'archived') continue
    if (m.name === candidateName) continue
    const tokens = norm(`${m.name} ${m.description}`)
    let overlap = 0
    for (const t of tokens) {
      if (candTokens.has(t)) overlap++
    }
    const ratio = overlap / Math.max(1, Math.min(candTokens.size, tokens.length))
    if (ratio >= 0.5) {
      hits.push({ name: m.name, scope: m.scope, description: m.description, score: ratio })
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 3).map(({ name, scope, description }) => ({ name, scope, description }))
}

export interface SandboxExecutionContext {
  instance: ToolInstance
  args: Record<string, unknown>
  code: string
  signal?: AbortSignal
  timeoutMs?: number
  onLog: (level: ExecutionLogLine['level'], message: string) => void
  onProgress: (step: string, progress: number) => void
  callTool: (instanceId: string, methodName: string, args: Record<string, unknown>) => Promise<unknown>
}

/**
 * Guardrailed JS execution sandbox for tool methods.
 * NOTE: Node's `node:vm` is a developer guardrail (blocks accidental host mutation, codeGeneration strings,
 * env leaks, and static redlines), NOT a hostile multi-tenant OS container.
 */
export async function runInMethodSandbox(ctx: SandboxExecutionContext): Promise<unknown> {
  const violation = checkStaticRedlines(ctx.code)
  if (violation) {
    throw new Error(violation)
  }

  const log = (msg: unknown, level: ExecutionLogLine['level'] = 'info') => {
    const str = typeof msg === 'string' ? msg : JSON.stringify(msg)
    ctx.onLog(level, maskSecrets(str))
  }

  const coreHttp = async (url: string, opts: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) => {
    const method = (opts.method || 'GET').toUpperCase()
    log(`[core.http] ${method} ${url}`)
    const headers: Record<string, string> = { ...(opts.headers ?? {}) }
    const authEnvVar = typeof ctx.instance.config.authEnvVar === 'string' ? ctx.instance.config.authEnvVar : ''
    if (authEnvVar && process.env[authEnvVar] && !headers.Authorization && !headers.authorization) {
      headers.Authorization = `Bearer ${process.env[authEnvVar]}`
    }
    let body: string | undefined
    if (opts.body !== undefined && !['GET', 'HEAD'].includes(method)) {
      body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json'
      }
    }
    const res = await fetch(url, { method, headers, body, signal: ctx.signal })
    const text = await res.text()
    let data: unknown = text
    try {
      data = JSON.parse(text)
    } catch {
      // keep raw text
    }
    return { status: res.status, ok: res.ok, data }
  }

  // Minimal allowlisted env for child CLI processes: preserve safe runtime/XDG/proxy vars, NEVER leak unrelated secrets!
  const buildMinimalEnv = (): NodeJS.ProcessEnv => {
    const safeRuntimeKeys = [
      'PATH',
      'HOME',
      'USER',
      'LOGNAME',
      'LANG',
      'LC_ALL',
      'TERM',
      'TMPDIR',
      'XDG_CONFIG_HOME',
      'XDG_CACHE_HOME',
      'XDG_DATA_HOME',
      'HTTP_PROXY',
      'HTTPS_PROXY',
      'NO_PROXY',
      'http_proxy',
      'https_proxy',
      'no_proxy',
    ]
    const allowed: NodeJS.ProcessEnv = {}
    for (const k of safeRuntimeKeys) {
      if (process.env[k] !== undefined) allowed[k] = process.env[k]
    }
    for (const envName of ctx.instance.requires?.env ?? []) {
      if (process.env[envName] !== undefined) allowed[envName] = process.env[envName]
    }
    const authEnv = typeof ctx.instance.config.authEnvVar === 'string' ? ctx.instance.config.authEnvVar.trim() : ''
    if (authEnv && process.env[authEnv] !== undefined) allowed[authEnv] = process.env[authEnv]
    const apiTokenEnv = typeof ctx.instance.config.apiTokenEnvVar === 'string' ? ctx.instance.config.apiTokenEnvVar.trim() : ''
    if (apiTokenEnv && process.env[apiTokenEnv] !== undefined) allowed[apiTokenEnv] = process.env[apiTokenEnv]
    return allowed
  }

  const coreExec = async (command: string, cmdArgs: string[] = [], cwd?: string) => {
    const baseCmd = command.trim().split('/').pop()?.toLowerCase() ?? ''
    if (BLOCKED_SHELL_COMMANDS.has(baseCmd)) {
      throw new Error(`静态安全红线拦截：禁止在 core.exec 中直接调用原始 Shell 解释器 (${command})，请直接传具体命令与参数数组。`)
    }
    const cmdLine = `${command} ${cmdArgs.join(' ')}`
    const redline = checkStaticRedlines(cmdLine)
    if (redline) throw new Error(redline)
    log(`[core.exec] ${cmdLine}`)
    return new Promise<{ exitCode: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(command, cmdArgs, { cwd, shell: false, env: buildMinimalEnv(), stdio: ['ignore', 'pipe', 'pipe'] })
      let stdout = ''
      let stderr = ''
      const timer = setTimeout(() => {
        child.kill('SIGTERM')
        reject(new Error('core.exec timed out (20s)'))
      }, 20000)
      child.stdout.on('data', (c: Buffer) => {
        const s = c.toString('utf8')
        stdout += s
        for (const l of s.split(/\r?\n/).filter(Boolean)) log(l)
      })
      child.stderr.on('data', (c: Buffer) => {
        const s = c.toString('utf8')
        stderr += s
        for (const l of s.split(/\r?\n/).filter(Boolean)) log(l, 'warn')
      })
      child.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        resolve({ exitCode: code, stdout: maskSecrets(stdout.trim()), stderr: maskSecrets(stderr.trim()) })
      })
    })
  }

  // Built-in Shared SDK primitives bound to this tool instance
  const sdk: Record<string, unknown> = {
    httpRequest: async (pathOrUrl: string, opts: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) => {
      const base =
        String(
          ctx.instance.config.pipelineUrl ||
            ctx.instance.config.endpointUrl ||
            ctx.instance.config.wikiSpaceUrl ||
            ctx.instance.config.apiBaseUrl ||
            ctx.instance.config.url ||
            '',
        ).replace(/\/+$/, '')
      const fullUrl = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `${base}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`
      if (ctx.instance.isDemo) {
        log(`[sdk.httpRequest] (demo simulation) ${(opts.method || 'GET').toUpperCase()} ${fullUrl}`)
        return {
          status: 200,
          ok: true,
          simulated: true,
          url: fullUrl,
          data: { ok: true, service: ctx.instance.service, env: ctx.instance.environment, payload: opts.body ?? null },
        }
      }
      return coreHttp(fullUrl, opts)
    },
    pollJobStatus: async (jobIdOrUrl: string, opts: { maxSteps?: number; intervalMs?: number } = {}) => {
      if (ctx.instance.isDemo) {
        const steps = Math.min(4, Math.max(1, opts.maxSteps ?? 3))
        for (let i = 1; i <= steps; i++) {
          const pct = Math.round((i / steps) * 100)
          ctx.onProgress(`轮询任务 ${jobIdOrUrl} (${i}/${steps})`, pct)
          log(`[sdk.pollJobStatus] (demo) job=${jobIdOrUrl} status=${i === steps ? 'SUCCESS' : 'RUNNING'} progress=${pct}%`)
          await new Promise((r) => setTimeout(r, 150))
        }
        return { jobId: jobIdOrUrl, status: 'SUCCESS', progress: 100 }
      }
      if (!/^https?:\/\//i.test(jobIdOrUrl)) {
        throw new Error('非示例工具调用 sdk.pollJobStatus 时必须传入完整可轮询的 HTTP URL，或使用自定义 SDK 封装。')
      }
      const maxSteps = Math.min(20, Math.max(1, opts.maxSteps ?? 5))
      const intervalMs = Math.min(10000, Math.max(200, opts.intervalMs ?? 1500))
      for (let i = 1; i <= maxSteps; i++) {
        const res = await coreHttp(jobIdOrUrl, { method: 'GET' })
        const data = (res.data ?? {}) as Record<string, unknown>
        const status = String(data.status ?? data.state ?? (res.ok ? 'DONE' : 'FAILED')).toUpperCase()
        ctx.onProgress(`轮询任务 (${i}/${maxSteps}): ${status}`, Math.round((i / maxSteps) * 95))
        if (['SUCCESS', 'SUCCEEDED', 'DONE', 'COMPLETED', 'FAILED', 'ERROR'].includes(status)) {
          return { status, data }
        }
        await new Promise((r) => setTimeout(r, intervalMs))
      }
      return { status: 'TIMEOUT', url: jobIdOrUrl }
    },
    fetchTailLogs: async (buildIdOrUrl: string, lines = 80) => {
      if (ctx.instance.isDemo) {
        log(`[sdk.fetchTailLogs] (demo) fetching last ${lines} lines for ${buildIdOrUrl}`)
        return {
          buildId: buildIdOrUrl,
          shapedLines: Math.min(lines, 80),
          summary: `[INFO] build ${buildIdOrUrl} healthy, 0 fatal errors`,
        }
      }
      if (!/^https?:\/\//i.test(buildIdOrUrl)) {
        throw new Error('非示例工具调用 sdk.fetchTailLogs 时必须传入日志端点 HTTP URL。')
      }
      const res = await coreHttp(buildIdOrUrl, { method: 'GET' })
      const raw = typeof res.data === 'string' ? res.data : JSON.stringify(res.data)
      const tail = raw.split(/\r?\n/).slice(-Math.min(lines, 120)).join('\n')
      return { status: res.status, lines: Math.min(lines, 120), summary: maskSecrets(tail) }
    },
    getClusterConfig: () => ({
      service: ctx.instance.service ?? ctx.instance.name,
      environment: ctx.instance.environment ?? 'default',
      cluster: ctx.instance.config.cluster ?? 'default',
      config: ctx.instance.config,
    }),
    staging: {} as Record<string, unknown>,
  }

  // Mount any custom SDK helpers registered on this tool (official & staging)
  for (const helper of ctx.instance.sdkHelpers ?? []) {
    if (!helper.code) continue
    try {
      const helperCtx = vm.createContext(
        { JSON, Math, Date, URL, URLSearchParams },
        { codeGeneration: { strings: false, wasm: false } },
      )
      const fn = vm.runInContext(
        `((sdk, core, config) => async (...params) => { ${helper.code} })`,
        helperCtx,
      )(sdk, { http: coreHttp, exec: coreExec, callTool: ctx.callTool }, structuredClone(ctx.instance.config))
      if (helper.scope === 'staging') {
        ;(sdk.staging as Record<string, unknown>)[helper.name] = fn
      } else {
        sdk[helper.name] = fn
      }
    } catch {
      // ignore malformed custom helper without breaking sandbox
    }
  }

  const sandboxGlobals = Object.assign(Object.create(null), {
    args: structuredClone(ctx.args),
    config: structuredClone(ctx.instance.config),
    sdk,
    core: Object.freeze({
      http: coreHttp,
      exec: coreExec,
      callTool: ctx.callTool,
    }),
    log,
    progress: ctx.onProgress,
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Map,
    Set,
    RegExp,
    URL,
    URLSearchParams,
    setTimeout,
  })

  const wrapped = `(async () => {\n${ctx.code}\n})()`
  const script = new vm.Script(wrapped, { filename: `${ctx.instance.id}-method.js` })
  const vmContext = vm.createContext(sandboxGlobals, {
    codeGeneration: { strings: false, wasm: false },
  })
  const timeoutMs = ctx.timeoutMs ?? 25000

  const execPromise = Promise.resolve(script.runInContext(vmContext, { timeout: timeoutMs }))
  return execPromise
}
