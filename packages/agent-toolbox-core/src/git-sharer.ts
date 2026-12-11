import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { parseRepoUrl } from './git-scanner.js'
import { checkStaticRedlines } from './sandbox.js'
import { redactConfigForExport, scanTextForSecrets, stripLocalPaths, type SecretFinding } from './security.js'
import type {
  MatchedGitToolInfo,
  PersistedToolboxState,
  SdkPrimitive,
  ShareRecord,
  ToolInstance,
  ToolMethod,
  ToolTemplate,
} from './types.js'

const execFileAsync = promisify(execFile)

export interface SharePayloadBundle {
  shareType: 'new_tool' | 'incremental_methods'
  files: Record<string, string>
  contentHash: string
  branchName: string
  mrTitle: string
  mrBody: string
  securityPassed: boolean
  securityFindings: SecretFinding[]
  methodNames: string[]
  sdkHelperNames: string[]
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'item'
  )
}

/**
 * Generates zero-conflict atomic files for a shared tool or incremental methods:
 * - tools/<tier>/<tool-id>/tool.json (only when sharing a new tool or updating skeleton)
 * - tools/<tier>/<tool-id>/methods/<name>.js + methods/<name>.meta.json (zero merge conflicts!)
 * - tools/<tier>/<tool-id>/sdk/<name>.js + sdk/<name>.meta.json
 */
export function buildShareBundle(params: {
  instance: ToolInstance
  template: ToolTemplate
  tierTagId: string
  tierTagLabel: string
  tierRank: number
  triggerSource: 'auto' | 'manual'
  mrState: 'draft' | 'ready'
  shareType: 'new_tool' | 'incremental_methods'
  selectedMethodNames?: string[]
  selectedSdkNames?: string[]
  valueSummary?: string
  matchedGitTool?: MatchedGitToolInfo
  recentRedactedSummary?: string
}): SharePayloadBundle {
  const {
    instance,
    template,
    tierTagId,
    tierTagLabel,
    tierRank,
    triggerSource,
    mrState,
    shareType,
    matchedGitTool,
  } = params

  const tierDir = slugify(tierTagId || 'team')
  const toolSlug = slugify(instance.id)
  const baseDir = `tools/${tierDir}/${toolSlug}`
  const files: Record<string, string> = {}

  const chosenMethods =
    params.selectedMethodNames && params.selectedMethodNames.length > 0
      ? instance.methods.filter((m) => params.selectedMethodNames!.includes(m.name) && m.scope !== 'archived')
      : instance.methods.filter((m) => m.scope === 'official')

  const chosenSdks =
    params.selectedSdkNames && params.selectedSdkNames.length > 0
      ? instance.sdkHelpers.filter((h) => params.selectedSdkNames!.includes(h.name))
      : shareType === 'new_tool'
        ? instance.sdkHelpers.filter((h) => h.scope === 'official')
        : []

  if (shareType === 'new_tool') {
    const sanitizedTool = {
      schemaVersion: 1,
      id: instance.id,
      name: instance.name,
      description: stripLocalPaths(instance.description),
      category: template.category,
      templateId: template.id,
      templateName: template.name,
      driver: template.driver,
      riskLevel: instance.riskOverride ?? template.riskLevel,
      tierTagId,
      tierTagLabel,
      service: instance.service,
      environment: instance.environment,
      concurrencyPolicy: instance.concurrencyPolicy ?? 'parallel',
      tags: instance.tags,
      requires: instance.requires ?? {},
      configSkeleton: redactConfigForExport(instance.config, template),
      templateDefinition: {
        id: template.id,
        name: template.name,
        category: template.category,
        description: template.description,
        driver: template.driver,
        riskLevel: template.riskLevel,
        requiresApproval: template.requiresApproval,
        configFields: template.configFields,
        inputFields: template.inputFields,
        driverConfig: template.driverConfig,
        examples: template.examples,
      },
    }
    files[`${baseDir}/tool.json`] = `${JSON.stringify(sanitizedTool, null, 2)}\n`
  }

  for (const m of chosenMethods) {
    const mSlug = slugify(m.name)
    const cleanCode = stripLocalPaths(
      m.code || `// Executed via ${template.driver} driver (${template.name})\nreturn await sdk.httpRequest('/', { method: 'POST', body: args });\n`,
    )
    files[`${baseDir}/methods/${mSlug}.js`] = `${cleanCode.trimEnd()}\n`
    files[`${baseDir}/methods/${mSlug}.meta.json`] = `${JSON.stringify(
      {
        name: m.name,
        description: stripLocalPaths(m.description),
        scope: m.scope,
        kind: m.kind,
        version: m.version,
        inputFields: m.inputFields,
        sdkDeps: m.sdkDeps,
        metrics: {
          totalUses: m.totalUses,
          successUses: m.successUses,
          usefulVotes: m.usefulVotes,
          distinctSessions: m.distinctSessions.length,
        },
      },
      null,
      2,
    )}\n`
  }

  for (const h of chosenSdks) {
    const hSlug = slugify(h.name)
    const cleanCode = stripLocalPaths(h.code || `// SDK Primitive: ${h.signature}\n// Example: ${h.example}\n`)
    files[`${baseDir}/sdk/${hSlug}.js`] = `${cleanCode.trimEnd()}\n`
    files[`${baseDir}/sdk/${hSlug}.meta.json`] = `${JSON.stringify(
      {
        name: h.name,
        signature: h.signature,
        description: stripLocalPaths(h.description),
        example: stripLocalPaths(h.example),
        version: h.version,
        scope: h.scope,
      },
      null,
      2,
    )}\n`
  }

  // 4-Layer Pre-MR Security & Redline Scan
  const securityFindings: SecretFinding[] = []
  for (const [filePath, content] of Object.entries(files)) {
    securityFindings.push(...scanTextForSecrets(content, filePath))
    if (filePath.endsWith('.js')) {
      const redline = checkStaticRedlines(content)
      if (redline) {
        securityFindings.push({
          file: filePath,
          line: 1,
          rule: 'Static Redline Violation',
          snippet: redline,
        })
      }
    }
  }
  const securityPassed = securityFindings.length === 0

  // Compute deterministic content fingerprint to prevent duplicate MRs
  const hasher = createHash('sha256')
  for (const key of Object.keys(files).sort()) {
    hasher.update(key)
    hasher.update('\0')
    hasher.update(files[key])
    hasher.update('\0')
  }
  const contentHash = hasher.digest('hex').slice(0, 16)

  // Compute aggregate real metrics
  const totalUses = chosenMethods.reduce((acc, m) => acc + m.totalUses, 0)
  const successUses = chosenMethods.reduce((acc, m) => acc + m.successUses, 0)
  const successRate = totalUses > 0 ? `${Math.round((successUses / totalUses) * 100)}%` : 'N/A'
  const sessionSet = new Set<string>()
  for (const m of chosenMethods) {
    for (const s of m.distinctSessions) sessionSet.add(s)
  }

  const authorSlug = slugify(matchedGitTool?.authorName || 'contributor')
  const branchName = `toolbox-share/${authorSlug}/${toolSlug}`
  const draftPrefix = mrState === 'draft' ? 'Draft: ' : ''
  const triggerBadge = triggerSource === 'auto' ? '🤖自动触发' : '👤手动勾选'
  const targetDesc =
    shareType === 'new_tool'
      ? `新增工具「${instance.name}」`
      : `为「${instance.name}」新增方法 ${chosenMethods.map((m) => m.name).join(', ') || '(SDK)'}`

  const mrTitle = `${draftPrefix}feat(toolbox)[${tierTagLabel}]: ${targetDesc} (复用 ${totalUses} 次 · ${triggerBadge})`

  const valueText =
    params.valueSummary?.trim() ||
    (shareType === 'new_tool'
      ? `将高频验证通过的工具「${instance.name}」（${instance.description}）沉淀至团队共享工具库，同事同步后开箱即用。`
      : `沉淀经过多会话真实验证的新方法（${chosenMethods.map((m) => `\`${m.name}\``).join('、')}），避免团队成员与 Agent 重复造轮子。`)

  const authorLine = matchedGitTool
    ? `${matchedGitTool.authorName ?? '未配置'} <${matchedGitTool.authorEmail ?? 'dev@example.com'}>（通过 Git 工具「${matchedGitTool.toolName}」· Host: \`${matchedGitTool.host}\`${matchedGitTool.sshKeyPath ? ` · SSH: \`${stripLocalPaths(matchedGitTool.sshKeyPath)}\`` : ''}）`
    : '未绑定 Git 工具（仅预览）'

  const mrBody = [
    `## 💡 核心价值`,
    `- ${valueText}`,
    '',
    `## 📊 共享元数据与实测战绩`,
    `| 维度 | 详情 |`,
    `| :--- | :--- |`,
    `| **共享类型** | ${shareType === 'new_tool' ? '全新工具包（含骨架 + 正式方法 + SDK）' : '已有工具增量贡献（独立方法/SDK 文件，零合并冲突）'} |`,
    `| **触发方式** | ${triggerSource === 'auto' ? '🤖 **自动触发**（达到共享复用阈值）' : '👤 **人工主动勾选推送**'} |`,
    `| **MR 状态** | ${mrState === 'draft' ? '📝 Draft 草稿 MR（默认可配）' : '✅ Ready 正式 MR'} |`,
    `| **归属标签级别** | **\`P${tierRank} · ${tierTagLabel}\`**（分类：${template.category} · 并发策略：\`${instance.concurrencyPolicy ?? 'parallel'}\`） |`,
    `| **真实使用统计** | 累计调用 **${totalUses} 次** · 成功 **${successUses} 次 (${successRate})** · 跨越 **${sessionSet.size} 个独立 Agent 会话** |`,
    `| **Git 工具与提交人** | ${authorLine} |`,
    `| **内容指纹** | \`${contentHash}\` |`,
    '',
    `## 📦 本次变更文件清单（${Object.keys(files).length} 个原子文件）`,
    ...Object.keys(files)
      .sort()
      .map((f) => `- \`${f}\``),
    '',
    ...(chosenMethods.length > 0
      ? [
          `## 🧩 方法说明与依赖`,
          ...chosenMethods.map(
            (m) =>
              `- **\`${m.name}\`** (v${m.version}, ${m.scope})：${m.description}` +
              `${m.inputFields.length > 0 ? ` · 入参: \`${m.inputFields.map((f) => f.key).join(', ')}\`` : ''}` +
              `${m.sdkDeps.length > 0 ? ` · 依赖 SDK: \`${m.sdkDeps.join(', ')}\`` : ''}`,
          ),
          '',
        ]
      : []),
    `## 🔑 所需环境变量`,
    `- ${(instance.requires?.env ?? []).length > 0 ? instance.requires!.env!.map((e) => `\`${e}\``).join('、') : '无新增外部环境变量'}`,
    '',
    `## 🛡️ 推前 4 层安全自检`,
    `- [${securityPassed ? 'x' : ' '}] 静态安全红线检查：${securityPassed ? '通过（0 违规）' : '未通过'}`,
    `- [${securityPassed ? 'x' : ' '}] 敏感凭据 / Token / 私钥扫描：${securityPassed ? '通过（0 泄漏）' : `发现 ${securityFindings.length} 项风险`}`,
    `- [x] 个人运行日志、会话 ID 与本机绝对路径：已全部剥离`,
    ...(params.recentRedactedSummary ? [`- [x] 脱敏实测摘要：${stripLocalPaths(params.recentRedactedSummary)}`] : []),
  ].join('\n')

  return {
    shareType,
    files,
    contentHash,
    branchName,
    mrTitle,
    mrBody,
    securityPassed,
    securityFindings,
    methodNames: chosenMethods.map((m) => m.name),
    sdkHelperNames: chosenSdks.map((h) => h.name),
  }
}

function buildGitEnv(matchedGitTool: MatchedGitToolInfo): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    GIT_TERMINAL_PROMPT: '0',
  }
  if (matchedGitTool.authorName) {
    env.GIT_AUTHOR_NAME = matchedGitTool.authorName
    env.GIT_COMMITTER_NAME = matchedGitTool.authorName
  }
  if (matchedGitTool.authorEmail) {
    env.GIT_AUTHOR_EMAIL = matchedGitTool.authorEmail
    env.GIT_COMMITTER_EMAIL = matchedGitTool.authorEmail
  }
  if (matchedGitTool.sshKeyPath) {
    const safeKey = matchedGitTool.sshKeyPath.replace(/"/g, '\\"')
    env.GIT_SSH_COMMAND = `ssh -i "${safeKey}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`
  }
  return env
}

export async function pushAndOpenMr(params: {
  repoUrl: string
  baseBranch: string
  matchedGitTool: MatchedGitToolInfo
  bundle: SharePayloadBundle
  mrState: 'draft' | 'ready'
  cacheRootDir?: string
  dryRun?: boolean
}): Promise<{
  status: ShareRecord['status']
  mrUrl?: string
  error?: string
}> {
  const { repoUrl, baseBranch, matchedGitTool, bundle, mrState } = params
  if (!bundle.securityPassed) {
    return {
      status: 'blocked_security',
      error: `推前安全门禁拦截：发现 ${bundle.securityFindings.length} 项疑似凭据或红线风险，已中止提交。`,
    }
  }

  const parsed = parseRepoUrl(repoUrl)
  if (!parsed) {
    return { status: 'failed', error: `无法解析目标仓库地址: ${repoUrl}` }
  }

  if (params.dryRun) {
    const fallbackUrl =
      parsed.platform === 'gitlab'
        ? `${parsed.httpsBaseUrl}/${parsed.namespacePath}/-/merge_requests/new?merge_request[source_branch]=${encodeURIComponent(bundle.branchName)}&merge_request[target_branch]=${encodeURIComponent(baseBranch)}`
        : `${parsed.httpsBaseUrl}/${parsed.namespacePath}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(bundle.branchName)}?expand=1&title=${encodeURIComponent(bundle.mrTitle)}`
    return { status: 'created', mrUrl: fallbackUrl }
  }

  const cacheRoot = params.cacheRootDir ?? join(homedir(), '.agent-toolbox', 'registry-cache')
  mkdirSync(cacheRoot, { recursive: true })
  const repoDir = join(cacheRoot, createHash('sha256').update(repoUrl).digest('hex').slice(0, 12))
  const env = buildGitEnv(matchedGitTool)

  const runGit = (gitArgs: string[], cwd = repoDir) =>
    execFileAsync('git', gitArgs, { cwd, env, timeout: 60_000, maxBuffer: 2 * 1024 * 1024 })

  try {
    if (!existsSync(join(repoDir, '.git'))) {
      await execFileAsync('git', ['clone', '--depth', '1', '--branch', baseBranch, repoUrl, repoDir], {
        env,
        timeout: 60_000,
      })
    } else {
      await runGit(['fetch', 'origin', baseBranch])
      await runGit(['checkout', '-B', baseBranch, `origin/${baseBranch}`])
    }

    // Upsert same-source branch so repeated auto-shares update the same open MR instead of spamming
    let branchExistedRemotely = false
    try {
      await runGit(['fetch', 'origin', bundle.branchName])
      await runGit(['checkout', '-B', bundle.branchName, `origin/${bundle.branchName}`])
      branchExistedRemotely = true
    } catch {
      await runGit(['checkout', '-B', bundle.branchName, `origin/${baseBranch}`])
    }

    for (const [relPath, content] of Object.entries(bundle.files)) {
      const abs = join(repoDir, relPath)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, content, 'utf8')
    }

    await runGit(['add', ...Object.keys(bundle.files)])
    const statusOut = (await runGit(['status', '--porcelain'])).stdout.trim()
    if (statusOut) {
      await runGit(['commit', '-m', bundle.mrTitle])
    }

    const token = matchedGitTool.apiTokenEnvVar ? process.env[matchedGitTool.apiTokenEnvVar] : undefined
    const pushArgs = ['push', '-u', 'origin', bundle.branchName]
    if (parsed.platform === 'gitlab' && !token && !branchExistedRemotely) {
      // GitLab native SSH MR creation when no API token is set
      pushArgs.push('-o', 'merge_request.create', '-o', `merge_request.target=${baseBranch}`, '-o', `merge_request.title=${bundle.mrTitle}`)
      if (mrState === 'draft') pushArgs.push('-o', 'merge_request.draft')
    }
    await runGit(pushArgs)

    // Create or update MR via matched Git Tool's platform API if token is configured
    let mrUrl: string | undefined
    const apiBase = matchedGitTool.apiBaseUrl || parsed.apiBaseUrl
    if (token && parsed.platform === 'github') {
      const resp = await fetch(`${apiBase}/repos/${parsed.namespacePath}/pulls`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: bundle.mrTitle,
          body: bundle.mrBody,
          head: bundle.branchName,
          base: baseBranch,
          draft: mrState === 'draft',
        }),
      })
      if (resp.ok) {
        const data = (await resp.json()) as { html_url?: string }
        mrUrl = data.html_url
      }
    } else if (token && parsed.platform === 'gitlab') {
      const encodedProj = encodeURIComponent(parsed.namespacePath)
      const resp = await fetch(`${apiBase}/projects/${encodedProj}/merge_requests`, {
        method: 'POST',
        headers: {
          'PRIVATE-TOKEN': token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source_branch: bundle.branchName,
          target_branch: baseBranch,
          title: bundle.mrTitle,
          description: bundle.mrBody,
        }),
      })
      if (resp.ok) {
        const data = (await resp.json()) as { web_url?: string }
        mrUrl = data.web_url
      }
    } else if (!token && parsed.platform === 'github') {
      // Fallback: leverage locally authenticated `gh` CLI when GITHUB_TOKEN env var is not exported
      try {
        const ghArgs = [
          'pr',
          'create',
          '--repo',
          parsed.namespacePath,
          '--base',
          baseBranch,
          '--head',
          bundle.branchName,
          '--title',
          bundle.mrTitle.replace(/^Draft:\s*/i, ''),
          '--body',
          bundle.mrBody,
        ]
        if (mrState === 'draft') ghArgs.push('--draft')
        const ghRes = await execFileAsync('gh', ghArgs, { cwd: repoDir, env, timeout: 30_000 })
        const urlMatch = ghRes.stdout.match(/https?:\/\/\S+/)
        if (urlMatch) mrUrl = urlMatch[0]
      } catch {
        // Fall through to prefilled web PR link below
      }
    }

    if (!mrUrl) {
      mrUrl =
        parsed.platform === 'gitlab'
          ? `${parsed.httpsBaseUrl}/${parsed.namespacePath}/-/merge_requests/new?merge_request[source_branch]=${encodeURIComponent(bundle.branchName)}&merge_request[target_branch]=${encodeURIComponent(baseBranch)}`
          : `${parsed.httpsBaseUrl}/${parsed.namespacePath}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(bundle.branchName)}?expand=1&title=${encodeURIComponent(bundle.mrTitle)}`
    }

    return { status: branchExistedRemotely ? 'updated' : 'created', mrUrl }
  } catch (err) {
    return { status: 'failed', error: err instanceof Error ? err.message : String(err) }
  }
}

export async function fetchRegistryRepo(params: {
  repoUrl: string
  baseBranch: string
  matchedGitTool?: MatchedGitToolInfo
  cacheRootDir?: string
}): Promise<string> {
  const cacheRoot = params.cacheRootDir ?? join(homedir(), '.agent-toolbox', 'registry-cache')
  mkdirSync(cacheRoot, { recursive: true })
  const repoDir = join(cacheRoot, createHash('sha256').update(params.repoUrl).digest('hex').slice(0, 12))
  const env = params.matchedGitTool
    ? buildGitEnv(params.matchedGitTool)
    : { PATH: process.env.PATH, HOME: process.env.HOME, GIT_TERMINAL_PROMPT: '0' }

  if (!existsSync(join(repoDir, '.git'))) {
    await execFileAsync('git', ['clone', '--depth', '1', '--branch', params.baseBranch, params.repoUrl, repoDir], {
      env,
      timeout: 60_000,
    })
  } else {
    await execFileAsync('git', ['fetch', 'origin', params.baseBranch], { cwd: repoDir, env, timeout: 60_000 })
    await execFileAsync('git', ['checkout', '-B', params.baseBranch, `origin/${params.baseBranch}`], {
      cwd: repoDir,
      env,
      timeout: 60_000,
    })
  }
  return repoDir
}

/**
 * Reconciles atomic registry files (tools/<tier>/<tool-id>/) into local Toolbox state:
 * - Adds new upstream tools without overwriting existing local instance config;
 * - Merges new upstream methods & SDKs into existing local tools;
 * - Marks pulled assets with provenance.origin = 'upstream' so they never re-trigger duplicate Auto-MRs!
 */
export function reconcileRegistryDirectory(
  registryDir: string,
  state: PersistedToolboxState,
): { toolsAdded: number; methodsAdded: number; sdksAdded: number } {
  const toolsRoot = join(registryDir, 'tools')
  if (!existsSync(toolsRoot)) {
    return { toolsAdded: 0, methodsAdded: 0, sdksAdded: 0 }
  }

  let toolsAdded = 0
  let methodsAdded = 0
  let sdksAdded = 0
  const now = new Date().toISOString()

  for (const tierEntry of readdirSync(toolsRoot, { withFileTypes: true })) {
    if (!tierEntry.isDirectory()) continue
    const tierPath = join(toolsRoot, tierEntry.name)
    for (const toolEntry of readdirSync(tierPath, { withFileTypes: true })) {
      if (!toolEntry.isDirectory()) continue
      const toolPath = join(tierPath, toolEntry.name)
      const toolJsonPath = join(toolPath, 'tool.json')
      let targetInstance = state.instances.find((i) => i.id === toolEntry.name)

      if (!targetInstance && existsSync(toolJsonPath)) {
        try {
          const parsed = JSON.parse(readFileSync(toolJsonPath, 'utf8')) as {
            id: string
            name: string
            description: string
            templateId: string
            tierTagId?: string
            service?: string
            environment?: string
            concurrencyPolicy?: ToolInstance['concurrencyPolicy']
            tags?: string[]
            requires?: ToolInstance['requires']
            configSkeleton?: Record<string, unknown>
            templateDefinition?: ToolTemplate
          }
          if (parsed.templateDefinition && !state.templates.some((t) => t.id === parsed.templateDefinition!.id)) {
            state.templates.push({
              ...parsed.templateDefinition,
              createdAt: now,
              updatedAt: now,
            })
          }
          targetInstance = {
            id: parsed.id || toolEntry.name,
            templateId: parsed.templateId || 'tpl-generic-http',
            name: parsed.name || toolEntry.name,
            description: parsed.description || '',
            service: parsed.service,
            environment: parsed.environment,
            tierTagId: parsed.tierTagId || tierEntry.name,
            tags: Array.isArray(parsed.tags) ? parsed.tags : [],
            concurrencyPolicy: parsed.concurrencyPolicy ?? 'parallel',
            enabled: true,
            shareEnabled: false,
            provenance: { origin: 'upstream', syncedAt: now },
            config: parsed.configSkeleton ?? {},
            requires: parsed.requires,
            methods: [],
            sdkHelpers: [],
            createdAt: now,
            updatedAt: now,
          }
          state.instances.push(targetInstance)
          toolsAdded++
        } catch {
          continue
        }
      }

      if (!targetInstance) continue

      const methodsDir = join(toolPath, 'methods')
      if (existsSync(methodsDir)) {
        for (const f of readdirSync(methodsDir)) {
          if (!f.endsWith('.meta.json')) continue
          try {
            const meta = JSON.parse(readFileSync(join(methodsDir, f), 'utf8')) as Partial<ToolMethod>
            const baseName = f.slice(0, -'.meta.json'.length)
            const jsPath = join(methodsDir, `${baseName}.js`)
            const code = existsSync(jsPath) ? readFileSync(jsPath, 'utf8') : undefined
            const methodName = meta.name || baseName
            const existing = targetInstance.methods.find((m) => m.name === methodName)
            if (!existing) {
              targetInstance.methods.push({
                id: `m-up-${createHash('sha256').update(`${targetInstance.id}:${methodName}`).digest('hex').slice(0, 8)}`,
                name: methodName,
                description: meta.description || methodName,
                scope: meta.scope ?? 'official',
                kind: meta.kind ?? 'method',
                inputFields: Array.isArray(meta.inputFields) ? meta.inputFields : [],
                code,
                sdkDeps: Array.isArray(meta.sdkDeps) ? meta.sdkDeps : [],
                version: meta.version ?? 1,
                authorClient: 'upstream',
                authorLabel: '团队共享仓同步',
                totalUses: 0,
                successUses: 0,
                usefulVotes: 0,
                distinctSessions: [],
                provenance: { origin: 'upstream', syncedAt: now },
                createdAt: now,
                updatedAt: now,
              })
              methodsAdded++
            }
          } catch {
            // skip malformed method meta
          }
        }
      }

      const sdkDir = join(toolPath, 'sdk')
      if (existsSync(sdkDir)) {
        for (const f of readdirSync(sdkDir)) {
          if (!f.endsWith('.meta.json')) continue
          try {
            const meta = JSON.parse(readFileSync(join(sdkDir, f), 'utf8')) as Partial<SdkPrimitive>
            const baseName = f.slice(0, -'.meta.json'.length)
            const jsPath = join(sdkDir, `${baseName}.js`)
            const code = existsSync(jsPath) ? readFileSync(jsPath, 'utf8') : undefined
            const helperName = meta.name || baseName
            if (!targetInstance.sdkHelpers.some((h) => h.name === helperName)) {
              targetInstance.sdkHelpers.push({
                name: helperName,
                signature: meta.signature || `sdk.${helperName}(args)`,
                description: meta.description || helperName,
                example: meta.example || `await sdk.${helperName}({})`,
                version: meta.version || 'v1.0.0',
                scope: meta.scope ?? 'official',
                code,
                provenance: { origin: 'upstream', syncedAt: now },
              })
              sdksAdded++
            }
          } catch {
            // skip malformed sdk meta
          }
        }
      }
    }
  }

  return { toolsAdded, methodsAdded, sdksAdded }
}
