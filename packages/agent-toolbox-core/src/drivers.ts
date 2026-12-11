import { spawn } from 'node:child_process'
import { getByPath, renderTemplateString, renderTemplateValue, safeJsonParse } from './template-eval.js'
import type {
  ExecutionLogLine,
  ExecutionStage,
  ToolInstance,
  ToolTemplate,
  WorkflowStepConfig,
} from './types.js'

export interface DriverExecutionContext {
  template: ToolTemplate
  instance: ToolInstance
  args: Record<string, unknown>
  signal?: AbortSignal
  onProgress: (step: string, progress: number) => void
  onStages: (stages: ExecutionStage[]) => void
  onLog: (level: ExecutionLogLine['level'], message: string) => void
  onExternalUrl: (url: string) => void
  invokeChild: (instanceId: string, args: Record<string, unknown>) => Promise<unknown>
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Execution aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('Execution aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function runMockDriver(ctx: DriverExecutionContext): Promise<unknown> {
  const cfg = ctx.template.driverConfig.type === 'mock' ? ctx.template.driverConfig.mock : { scenario: 'custom' as const }
  const scope = { config: ctx.instance.config, args: ctx.args, instance: ctx.instance }

  if (cfg.externalUrlTemplate) {
    const extUrl = renderTemplateString(cfg.externalUrlTemplate, scope)
    if (extUrl) ctx.onExternalUrl(extUrl)
  }

  if (cfg.scenario === 'pipeline') {
    const ref = String(ctx.args.ref || ctx.instance.config.defaultBranch || 'main')
    const dryRun = Boolean(ctx.args.dryRun)
    const stages = cfg.stages ?? [
      { step: '准备发布上下文', durationMs: 400, progress: 35, log: `[pipeline] Preparing deploy ref=${ref}` },
      { step: '执行发布任务', durationMs: 600, progress: 100, log: `[pipeline] Deploy completed for ${ctx.instance.service ?? ctx.instance.name}` },
    ]
    ctx.onLog('info', `触发流水线 ${ctx.instance.name} (service=${ctx.instance.service ?? 'n/a'}, env=${ctx.instance.environment ?? 'default'}, ref=${ref}, dryRun=${String(dryRun)})`)
    const stageStates: ExecutionStage[] = stages.map((s) => ({
      name: dryRun ? `[Dry-Run] ${s.step}` : s.step,
      status: 'pending',
    }))
    ctx.onStages(stageStates)
    for (let idx = 0; idx < stages.length; idx++) {
      const stage = stages[idx]
      stageStates[idx] = { ...stageStates[idx], status: 'running' }
      ctx.onStages([...stageStates])
      ctx.onProgress(stageStates[idx].name, stage.progress)
      ctx.onLog('info', renderTemplateString(stage.log, { ...scope, args: { ...ctx.args, ref } }))
      await sleep(dryRun ? Math.min(250, stage.durationMs) : stage.durationMs, ctx.signal)
      stageStates[idx] = { ...stageStates[idx], status: 'done' }
      ctx.onStages([...stageStates])
    }
    const buildId = `build-${Date.now().toString(36).slice(-5)}`
    return {
      status: 'SUCCESS',
      buildId,
      service: ctx.instance.service ?? ctx.instance.name,
      environment: ctx.instance.environment ?? 'default',
      ref,
      dryRun,
      cluster: ctx.instance.config.cluster ?? 'default',
      rollbackToken: `rb-${buildId}`,
      summary: dryRun
        ? `Dry-Run 校验通过（未变更线上流量），分支 ${ref}`
        : `服务 ${ctx.instance.service ?? ctx.instance.name} 已成功发布到 ${ctx.instance.environment ?? 'default'}（构建号 ${buildId}）`,
    }
  }

  if (cfg.scenario === 'logs') {
    const query = String(ctx.args.query ?? 'level:ERROR')
    const minutes = Number(ctx.args.minutes ?? 15)
    ctx.onStages([
      { name: '连接日志索引', status: 'running' },
      { name: '聚合异常聚类', status: 'pending' },
      { name: '裁剪上下文摘要', status: 'pending' },
    ])
    ctx.onProgress('连接日志索引并执行聚合', 35)
    ctx.onLog('info', `Querying ${String(ctx.instance.config.indexPattern ?? 'logs-*')} window=${minutes}m query="${query}"`)
    await sleep(350, ctx.signal)
    ctx.onStages([
      { name: '连接日志索引', status: 'done' },
      { name: '聚合异常聚类', status: 'done' },
      { name: '裁剪上下文摘要', status: 'running' },
    ])
    ctx.onProgress('裁剪冗余行并提取异常堆栈', 85)
    await sleep(250, ctx.signal)
    ctx.onLog('warn', 'Matched 3 error clusters (shaped to top 3 signatures to preserve context budget)')
    ctx.onStages([
      { name: '连接日志索引', status: 'done' },
      { name: '聚合异常聚类', status: 'done' },
      { name: '裁剪上下文摘要', status: 'done' },
    ])
    ctx.onProgress('检索完成', 100)
    return {
      index: ctx.instance.config.indexPattern ?? 'logs-*',
      windowMinutes: minutes,
      query,
      totalHits: 17,
      shaped: true,
      topErrors: [
        { count: 11, code: 'UPSTREAM_TIMEOUT', message: 'order-service RPC deadline exceeded (2000ms) on POST /v1/checkout', lastSeen: new Date().toISOString() },
        { count: 4, code: 'POOL_EXHAUSTED', message: 'redis connection pool saturated on shard-02', lastSeen: new Date().toISOString() },
        { count: 2, code: 'HTTP_502', message: 'bad gateway during canary pod drain', lastSeen: new Date().toISOString() },
      ],
    }
  }

  if (cfg.scenario === 'wiki') {
    const action = String(ctx.args.action ?? 'search')
    const title = String(ctx.args.title ?? '研发文档')
    ctx.onProgress(action === 'upsert' ? '写入 Wiki 页面' : '检索 Wiki 空间', 50)
    ctx.onLog('info', `Wiki [${String(ctx.instance.config.spaceKey ?? 'ENG')}] action=${action} title="${title}"`)
    await sleep(320, ctx.signal)
    ctx.onProgress('完成', 100)
    if (action === 'upsert') {
      return {
        action: 'upsert',
        pageId: `wiki-${Date.now().toString(36).slice(-5)}`,
        title,
        space: ctx.instance.config.spaceKey ?? 'BACKEND',
        url: `${String(ctx.instance.config.wikiSpaceUrl ?? 'https://wiki.example.com')}/pages/${encodeURIComponent(title)}`,
        savedChars: String(ctx.args.content ?? '').length,
      }
    }
    return {
      action: 'search',
      query: title,
      hits: [
        {
          title: `【排障手册】${title} 常见根因与回滚步骤`,
          owner: 'backend-platform',
          updatedAt: '2026-12-09',
          excerpt: '1. 先查最近 15 分钟 api-gateway 5xx 与上游超时；2. 确认预发流水线无配置漂移；3. 如需回滚使用上一次健康快照。',
        },
      ],
    }
  }

  ctx.onProgress('执行演示任务', 50)
  await sleep(250, ctx.signal)
  ctx.onProgress('完成', 100)
  return { ok: true, instance: ctx.instance.name, args: ctx.args }
}

async function runHttpDriver(ctx: DriverExecutionContext): Promise<unknown> {
  if (ctx.template.driverConfig.type !== 'http') {
    throw new Error('Template driverConfig mismatch for http driver')
  }
  const httpCfg = ctx.template.driverConfig.http
  const scope = { config: ctx.instance.config, args: ctx.args, instance: ctx.instance }

  const url = renderTemplateString(httpCfg.urlTemplate || String(ctx.instance.config.url ?? ''), scope)
  if (!url) throw new Error('HTTP driver requires a non-empty URL')

  const method = String(ctx.instance.config.method || httpCfg.method || 'GET').toUpperCase()
  const configHeaders = safeJsonParse<Record<string, string>>(ctx.instance.config.headersJson, {})
  const mergedHeaders: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...(httpCfg.headers ?? {}), ...configHeaders })) {
    mergedHeaders[k] = renderTemplateString(String(v), scope)
  }

  if (httpCfg.externalUrlTemplate) {
    const ext = renderTemplateString(httpCfg.externalUrlTemplate, scope)
    if (ext) ctx.onExternalUrl(ext)
  } else if (typeof ctx.instance.config.externalUrl === 'string' && ctx.instance.config.externalUrl) {
    ctx.onExternalUrl(renderTemplateString(ctx.instance.config.externalUrl, scope))
  }

  let body: string | undefined
  if (!['GET', 'HEAD'].includes(method)) {
    const rawBodyTpl = String(ctx.instance.config.bodyTemplate || httpCfg.bodyTemplate || '')
    if (rawBodyTpl.trim()) {
      body = renderTemplateString(rawBodyTpl, scope)
    } else if (ctx.args.payload !== undefined) {
      body = typeof ctx.args.payload === 'string' ? ctx.args.payload : JSON.stringify(ctx.args.payload)
    }
    if (body && !Object.keys(mergedHeaders).some((k) => k.toLowerCase() === 'content-type')) {
      mergedHeaders['Content-Type'] = 'application/json'
    }
  }

  ctx.onProgress(`请求 ${method} ${url}`, 25)
  ctx.onLog('info', `HTTP ${method} ${url}`)

  const timeoutMs = httpCfg.timeoutMs ?? 15000
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  ctx.signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let initialData: unknown
  try {
    const res = await fetch(url, { method, headers: mergedHeaders, body, signal: controller.signal })
    const text = await res.text()
    ctx.onLog(res.ok ? 'info' : 'error', `HTTP ${res.status} ${res.statusText} (${text.length} bytes)`)
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`)
    }
    initialData = safeJsonParse(text, text)
  } finally {
    clearTimeout(timer)
    ctx.signal?.removeEventListener('abort', onAbort)
  }

  if (httpCfg.poll) {
    const poll = httpCfg.poll
    const maxAttempts = poll.maxAttempts ?? 30
    const intervalMs = poll.intervalMs ?? 2000
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const pollScope = { ...scope, initial: initialData }
      const pollUrl = renderTemplateString(poll.urlTemplate, pollScope)
      ctx.onLog('info', `Polling status (${attempt}/${maxAttempts}): ${pollUrl}`)
      const pollRes = await fetch(pollUrl, { method: poll.method ?? 'GET', headers: mergedHeaders, signal: ctx.signal })
      const pollText = await pollRes.text()
      const pollData = safeJsonParse(pollText, pollText)
      const statusVal = String(getByPath(pollData, poll.statusPath) ?? '')
      const progressVal = poll.progressPath ? Number(getByPath(pollData, poll.progressPath) ?? 50) : Math.min(95, 30 + attempt * 5)
      const stepVal = poll.stepPath ? String(getByPath(pollData, poll.stepPath) ?? statusVal) : `轮询状态: ${statusVal}`
      ctx.onProgress(stepVal, Number.isFinite(progressVal) ? progressVal : 50)
      if (poll.logPath) {
        const logMsg = getByPath(pollData, poll.logPath)
        if (logMsg) ctx.onLog('info', String(logMsg))
      }
      if (poll.doneValues.includes(statusVal)) {
        ctx.onProgress('异步任务完成', 100)
        return pollData
      }
      if (poll.failValues.includes(statusVal)) {
        throw new Error(`Remote async job failed with status=${statusVal}`)
      }
      await sleep(intervalMs, ctx.signal)
    }
    throw new Error('HTTP async polling timed out')
  }

  ctx.onProgress('请求完成', 100)
  return httpCfg.responsePath ? getByPath(initialData, httpCfg.responsePath) : initialData
}

async function runCliDriver(ctx: DriverExecutionContext): Promise<unknown> {
  if (ctx.template.driverConfig.type !== 'cli') {
    throw new Error('Template driverConfig mismatch for cli driver')
  }
  const cliCfg = ctx.template.driverConfig.cli
  const scope = { config: ctx.instance.config, args: ctx.args, instance: ctx.instance }
  const command = renderTemplateString(String(ctx.instance.config.command || cliCfg.command), scope).trim()
  if (!command) throw new Error('CLI driver requires a command')

  const rawArgs = ctx.instance.config.argsTemplate !== undefined
    ? safeJsonParse<string[]>(ctx.instance.config.argsTemplate, cliCfg.argsTemplate)
    : cliCfg.argsTemplate
  const renderedArgs = (Array.isArray(rawArgs) ? rawArgs : []).map((a) => renderTemplateString(String(a), scope))
  const cwd = renderTemplateString(String(ctx.instance.config.cwd || cliCfg.cwdTemplate || ''), scope).trim() || undefined

  ctx.onProgress(`执行命令: ${command}`, 20)
  ctx.onLog('info', `Spawning: ${command} ${renderedArgs.join(' ')}`)

  return new Promise((resolve, reject) => {
    const child = spawn(command, renderedArgs, {
      cwd,
      shell: false,
      env: process.env,
    })

    let stdout = ''
    let stderr = ''
    const timeoutMs = cliCfg.timeoutMs ?? 30000
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error(`CLI command timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    const onAbort = () => {
      clearTimeout(timer)
      child.kill('SIGTERM')
      reject(new Error('CLI execution aborted'))
    }
    ctx.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      stdout += text
      for (const line of text.split(/\r?\n/).filter(Boolean)) {
        ctx.onLog('info', line)
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      stderr += text
      for (const line of text.split(/\r?\n/).filter(Boolean)) {
        ctx.onLog('warn', line)
      }
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      ctx.signal?.removeEventListener('abort', onAbort)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      ctx.signal?.removeEventListener('abort', onAbort)
      if (code === 0) {
        ctx.onProgress('命令执行成功', 100)
        resolve({ exitCode: code, stdout: stdout.trim(), stderr: stderr.trim() })
      } else {
        reject(new Error(`CLI exited with code ${String(code)}: ${stderr.trim() || stdout.trim()}`))
      }
    })
  })
}

async function runWorkflowDriver(ctx: DriverExecutionContext): Promise<unknown> {
  const configuredSteps = safeJsonParse<WorkflowStepConfig[]>(ctx.instance.config.stepsJson, [])
  const fallbackSteps = ctx.template.driverConfig.type === 'workflow' ? ctx.template.driverConfig.workflow.steps : []
  const steps = configuredSteps.length > 0 ? configuredSteps : fallbackSteps
  if (steps.length === 0) {
    throw new Error('Workflow instance has no steps configured')
  }

  const stepResults: Array<{ id: string; label: string; instanceId: string; output: unknown }> = []
  const stageStates: ExecutionStage[] = steps.map((s) => ({ name: s.label, status: 'pending' }))
  ctx.onStages([...stageStates])
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    stageStates[i] = { ...stageStates[i], status: 'running' }
    ctx.onStages([...stageStates])
    const pct = Math.round(((i + 0.2) / steps.length) * 100)
    ctx.onProgress(`${step.label} (${i + 1}/${steps.length})`, pct)
    ctx.onLog('info', `[workflow] Step ${i + 1}/${steps.length}: ${step.label} -> ${step.instanceId}`)
    const scope = {
      config: ctx.instance.config,
      args: ctx.args,
      steps: stepResults,
    }
    const resolvedArgs = (renderTemplateValue(step.argsTemplate ?? {}, scope) ?? {}) as Record<string, unknown>
    const output = await ctx.invokeChild(step.instanceId, resolvedArgs)
    stepResults.push({ id: step.id, label: step.label, instanceId: step.instanceId, output })
    stageStates[i] = { ...stageStates[i], status: 'done' }
    ctx.onStages([...stageStates])
    ctx.onProgress(`已完成: ${step.label}`, Math.round(((i + 1) / steps.length) * 100))
  }

  return {
    workflow: ctx.instance.name,
    completedSteps: stepResults.length,
    steps: stepResults,
  }
}

async function runMcpDriver(ctx: DriverExecutionContext): Promise<unknown> {
  if (ctx.template.driverConfig.type !== 'mcp') {
    throw new Error('Template driverConfig mismatch for mcp driver')
  }
  const mcpCfg = ctx.template.driverConfig.mcp
  const scope = { config: ctx.instance.config, args: ctx.args, instance: ctx.instance }
  const endpoint = renderTemplateString(mcpCfg.endpointTemplate || String(ctx.instance.config.endpoint ?? ''), scope)
  const toolName = renderTemplateString(mcpCfg.toolNameTemplate || String(ctx.instance.config.toolName ?? ''), scope)
  if (!endpoint || !toolName) {
    throw new Error('MCP driver requires endpoint and toolName')
  }
  if (mcpCfg.transport !== 'streamable-http') {
    throw new Error('Only streamable-http remote MCP proxy is directly invocable by the generic driver; mount stdio servers via host mcpManager.')
  }
  ctx.onProgress(`调用远程 MCP 工具 ${toolName}`, 35)
  ctx.onLog('info', `MCP tools/call ${toolName} -> ${endpoint}`)
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name: toolName, arguments: ctx.args },
    }),
    signal: ctx.signal,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${text.slice(0, 300)}`)
  ctx.onProgress('MCP 调用完成', 100)
  return safeJsonParse(text, text)
}

export async function executeWithDriver(ctx: DriverExecutionContext): Promise<unknown> {
  switch (ctx.template.driver) {
    case 'mock':
      return runMockDriver(ctx)
    case 'http':
      return runHttpDriver(ctx)
    case 'cli':
      return runCliDriver(ctx)
    case 'workflow':
      return runWorkflowDriver(ctx)
    case 'mcp':
      return runMcpDriver(ctx)
    default:
      throw new Error(`Unsupported driver: ${String(ctx.template.driver)}`)
  }
}
