import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { userInfo } from 'node:os'
import { createDemoTemplatePack, createInitialState } from './demo-pack.js'
import { executeWithDriver } from './drivers.js'
import {
  matchGitToolsForRepo,
  scanLocalGitIdentities,
  scanLocalSshConfigs,
} from './git-scanner.js'
import {
  buildShareBundle,
  fetchRegistryRepo,
  pushAndOpenMr,
  reconcileRegistryDirectory,
  type SharePayloadBundle,
} from './git-sharer.js'
import {
  checkStaticRedlines,
  findSimilarMethods,
  maskSecrets,
  runInMethodSandbox,
} from './sandbox.js'
import { redactConfigForExport } from './security.js'
import { ToolboxStore } from './store.js'
import {
  DEFAULT_PROMOTION_POLICY,
  DEFAULT_TIER_TAGS,
  SYSTEM_GIT_SHARER_INSTANCE_ID,
  SYSTEM_PACK_BUILDER_INSTANCE_ID,
  SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID,
  TIER_PRIORITY_PRESETS,
} from './system-tools.js'
import { safeJsonParse, shapeOutputForAgent } from './template-eval.js'
import type {
  ActiveWorkflowSessionState,
  AgentAttribution,
  ApprovalDecision,
  DoctorCheckItem,
  ExecutionRecord,
  FieldSchema,
  GitIdentityCandidate,
  HostToolPolicy,
  MatchedGitToolInfo,
  MethodKind,
  PersistedToolboxState,
  ProjectedMetaTool,
  PromotionPolicy,
  RiskLevel,
  SdkPrimitive,
  SharePolicy,
  ShareRecord,
  ShareTargetConfig,
  SshConfigEntry,
  TemplatePack,
  TierTagConfig,
  ToolInstance,
  ToolMethod,
  ToolTemplate,
  ToolboxEvent,
  ToolboxProfile,
  ToolboxSnapshot,
  ToolboxWorkflow,
  WorkflowChainStep,
  WorkflowMode,
} from './types.js'

const RISK_RANK: Record<RiskLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
}

export interface ToolboxEngineOptions {
  storageFilePath?: string
  persist?: boolean
}

export interface InvokeOptions {
  instanceId: string
  methodName?: string
  args?: Record<string, unknown>
  attribution?: Partial<AgentAttribution>
  signal?: AbortSignal
  bypassApproval?: boolean
  bypassWorkflowGate?: boolean
  /** Internal ad-hoc execution payload when running via toolbox_run_adhoc. */
  adhoc?: {
    runtime: 'js' | 'cli' | 'http'
    codeOrCmd: string
    reason: string
  }
}

export interface CreateMethodInput {
  instanceId: string
  name: string
  description: string
  code: string
  kind?: MethodKind
  inputFields?: FieldSchema[]
  sdkDeps?: string[]
  signature?: string
  example?: string
  allowOverwriteOfficial?: boolean
  attribution?: Partial<AgentAttribution>
}

export interface ShareRequestInput {
  instanceId: string
  shareType?: 'new_tool' | 'incremental_methods'
  triggerSource?: 'auto' | 'manual'
  mrState?: 'draft' | 'ready'
  methodNames?: string[]
  sdkHelperNames?: string[]
  targetId?: string
  gitToolId?: string
  valueSummary?: string
  dryRun?: boolean
}

interface PendingApproval {
  resolve: (decision: ApprovalDecision) => void
  reject: (error: Error) => void
}

export class ToolboxEngine {
  private state: PersistedToolboxState
  private readonly store: ToolboxStore | null
  private readonly emitter = new EventEmitter()
  private readonly pendingApprovals = new Map<string, PendingApproval>()
  private readonly runningControllers = new Map<string, AbortController>()
  /** Tracks consecutive failures per (sessionId::toolId::methodName) for automatic circuit breaking. */
  private readonly consecutiveFailures = new Map<string, number>()

  constructor(options: ToolboxEngineOptions = {}) {
    this.store = options.persist === false ? null : new ToolboxStore(options.storageFilePath)
    this.state = this.store ? this.store.load() : createInitialState()
    let dirty = false
    for (const run of this.state.runs) {
      if (run.status === 'running' || run.status === 'queued' || run.status === 'awaiting_approval') {
        run.status = 'cancelled'
        run.currentStep = '宿主重启中断'
        run.endedAt = new Date().toISOString()
        dirty = true
      }
    }
    if (dirty) this.persist()
  }

  private syncFromDiskIfChanged(): void {
    if (!this.store || !this.store.hasExternalChanges()) return
    const disk = this.store.load()
    // Preserve active in-memory runs belonging to this process while adopting external state updates
    const activeLocalIds = new Set(this.runningControllers.keys())
    const activeLocalRuns = this.state.runs.filter((r) => activeLocalIds.has(r.runId))
    const mergedRuns = [
      ...activeLocalRuns,
      ...disk.runs.filter((r) => !activeLocalIds.has(r.runId)),
    ].slice(0, 120)
    this.state = { ...disk, runs: mergedRuns }
  }

  private persist(): void {
    this.store?.save(this.state)
  }

  private emit(event: ToolboxEvent): void {
    this.emitter.emit('event', event)
  }

  subscribe(listener: (event: ToolboxEvent) => void): () => void {
    this.emitter.on('event', listener)
    return () => {
      this.emitter.off('event', listener)
    }
  }

  getActiveProfile(): ToolboxProfile {
    const found = this.state.profiles.find((p) => p.id === this.state.activeProfileId)
    return found ?? this.state.profiles[0]
  }

  getPromotionPolicy(instance?: ToolInstance): PromotionPolicy {
    return {
      ...DEFAULT_PROMOTION_POLICY,
      ...(this.state.defaultPromotionPolicy ?? {}),
      ...(instance?.promotionPolicy ?? {}),
    }
  }

  getSnapshot(): ToolboxSnapshot {
    this.syncFromDiskIfChanged()
    const activeProfile = this.getActiveProfile()
    const activeGlobalWorkflow = this.state.activeGlobalWorkflowId
      ? (this.state.workflows.find((w) => w.id === this.state.activeGlobalWorkflowId) ?? null)
      : null
    const pendingApprovalsCount = this.state.runs.filter((r) => r.status === 'awaiting_approval').length
    const activeRunsCount = this.state.runs.filter((r) => r.status === 'running' || r.status === 'queued').length
    const pendingShareCount = (this.state.shareRecords ?? []).filter((r) => r.status === 'queued').length
    return {
      ...structuredClone(this.state),
      storagePath: this.store?.filePath ?? '(in-memory)',
      activeProfile: structuredClone(activeProfile),
      activeGlobalWorkflow: activeGlobalWorkflow ? structuredClone(activeGlobalWorkflow) : null,
      dynamicCatalogPrompt: this.buildDynamicCatalogPrompt(),
      pendingApprovalsCount,
      activeRunsCount,
      pendingShareCount,
      exposedMetaTools: this.getProjectedMetaTools(),
    }
  }

  private notifySnapshot(): void {
    this.persist()
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() })
  }

  // ---- Templates CRUD ----

  upsertTemplate(input: Omit<ToolTemplate, 'createdAt' | 'updatedAt'> & { createdAt?: string }): ToolTemplate {
    const now = new Date().toISOString()
    const existing = this.state.templates.find((t) => t.id === input.id)
    const record: ToolTemplate = {
      ...input,
      id: input.id || `tpl-${randomUUID().slice(0, 8)}`,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    }
    if (existing) {
      this.state.templates = this.state.templates.map((t) => (t.id === record.id ? record : t))
    } else {
      this.state.templates = [...this.state.templates, record]
    }
    this.notifySnapshot()
    return structuredClone(record)
  }

  deleteTemplate(templateId: string): boolean {
    const target = this.state.templates.find((t) => t.id === templateId)
    if (!target || target.isSystem) return false
    this.state.templates = this.state.templates.filter((t) => t.id !== templateId)
    this.state.instances = this.state.instances.filter((i) => i.templateId !== templateId || i.isSystem)
    this.notifySnapshot()
    return true
  }

  // ---- Instances CRUD ----

  upsertInstance(
    input: Omit<ToolInstance, 'createdAt' | 'updatedAt' | 'methods' | 'sdkHelpers'> & {
      createdAt?: string
      methods?: ToolMethod[]
      sdkHelpers?: SdkPrimitive[]
    },
  ): ToolInstance {
    const template = this.state.templates.find((t) => t.id === input.templateId)
    if (!template) {
      throw new Error(`Unknown templateId: ${input.templateId}`)
    }
    const now = new Date().toISOString()
    const existing = this.state.instances.find((i) => i.id === input.id)
    const record: ToolInstance = {
      ...input,
      id: input.id || `inst-${randomUUID().slice(0, 8)}`,
      tierTagId: input.tierTagId ?? existing?.tierTagId ?? (input.isSystem ? 'system' : 'team'),
      concurrencyPolicy: input.concurrencyPolicy ?? existing?.concurrencyPolicy ?? 'parallel',
      tags: Array.isArray(input.tags) ? input.tags : [],
      methods: input.methods ?? existing?.methods ?? [],
      sdkHelpers: input.sdkHelpers ?? existing?.sdkHelpers ?? [],
      isSystem: existing?.isSystem ?? input.isSystem,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    }
    if (existing) {
      this.state.instances = this.state.instances.map((i) => (i.id === record.id ? record : i))
    } else {
      this.state.instances = [...this.state.instances, record]
    }
    this.notifySnapshot()
    return structuredClone(record)
  }

  toggleInstance(instanceId: string, enabled: boolean): ToolInstance {
    const target = this.state.instances.find((i) => i.id === instanceId)
    if (!target) throw new Error(`Unknown instanceId: ${instanceId}`)
    target.enabled = enabled
    target.updatedAt = new Date().toISOString()
    this.notifySnapshot()
    return structuredClone(target)
  }

  deleteInstance(instanceId: string): boolean {
    const target = this.state.instances.find((i) => i.id === instanceId)
    if (!target || target.isSystem) return false
    this.state.instances = this.state.instances.filter((i) => i.id !== instanceId)
    this.notifySnapshot()
    return true
  }

  // ---- Self-Evolving Methods, Shared SDK & Auto-Promotion ----

  createMethod(input: CreateMethodInput): {
    method: ToolMethod
    similarMethods: Array<{ name: string; scope: string; description: string }>
    updatedExisting: boolean
  } {
    const instance = this.state.instances.find((i) => i.id === input.instanceId)
    if (!instance) throw new Error(`Unknown tool_id: ${input.instanceId}`)
    const violation = checkStaticRedlines(input.code)
    if (violation) throw new Error(violation)

    const now = new Date().toISOString()
    const kind: MethodKind = input.kind ?? 'method'
    const similarMethods = findSimilarMethods(instance.methods, input.name, input.description)

    if (kind === 'sdk_helper') {
      const existingHelper = instance.sdkHelpers.find((h) => h.name === input.name)
      const helper: SdkPrimitive = {
        name: input.name,
        signature: input.signature || `sdk.staging.${input.name}(...args)`,
        description: input.description,
        example: input.example || `await sdk.staging.${input.name}(args)`,
        version: existingHelper ? `v1.0.${Number(existingHelper.version.split('.')[2] ?? 0) + 1}` : 'v0.1.0',
        scope: existingHelper?.scope === 'official' ? 'official' : 'staging',
        code: input.code,
        usedByMethods: existingHelper?.usedByMethods ?? [],
        distinctSessions: existingHelper?.distinctSessions ?? [],
      }
      if (existingHelper) {
        instance.sdkHelpers = instance.sdkHelpers.map((h) => (h.name === helper.name ? helper : h))
      } else {
        instance.sdkHelpers.push(helper)
      }
    }

    const existing = instance.methods.find((m) => m.name === input.name)
    if (existing && existing.scope === 'official' && !input.allowOverwriteOfficial) {
      throw new Error(
        `安全拦截：方法「${input.name}」为正式方法，禁止通过 Agent 临时区接口直接覆写；请使用新名称创建临时方法，或由人工在界面中编辑正式方法。`,
      )
    }
    let record: ToolMethod
    if (existing) {
      // Patch method in place (version++) and clear circuit breaker for this method!
      record = {
        ...existing,
        description: input.description || existing.description,
        code: input.code,
        inputFields: input.inputFields ?? existing.inputFields,
        sdkDeps: input.sdkDeps ?? existing.sdkDeps,
        version: existing.version + 1,
        provenance: { origin: 'local' },
        updatedAt: now,
      }
      instance.methods = instance.methods.map((m) => (m.id === existing.id ? record : m))
    } else {
      const attr = input.attribution
      const authorLabel = attr?.subagentName
        ? `${attr.agentClient ?? 'agent'} · 子Agent(${attr.subagentName})`
        : attr?.agentClient
          ? `${attr.agentClient} · 主会话`
          : 'Agent 自动沉淀'
      record = {
        id: `m-${randomUUID().slice(0, 8)}`,
        name: input.name,
        description: input.description,
        scope: 'staging',
        kind,
        inputFields: input.inputFields ?? [],
        code: input.code,
        sdkDeps: input.sdkDeps ?? [],
        version: 1,
        authorClient: attr?.agentClient ?? 'agent',
        authorLabel,
        totalUses: 0,
        successUses: 0,
        usefulVotes: 0,
        distinctSessions: [],
        provenance: { origin: 'local' },
        createdAt: now,
        updatedAt: now,
      }
      instance.methods = [...instance.methods, record]
    }

    // Reset circuit breaker for any session that failed on this method prior to patching
    const suffix = `::${instance.id}::${record.name}`
    for (const key of this.consecutiveFailures.keys()) {
      if (key.endsWith(suffix)) this.consecutiveFailures.delete(key)
    }

    instance.updatedAt = now
    this.notifySnapshot()
    return { method: structuredClone(record), similarMethods, updatedExisting: Boolean(existing) }
  }

  // ---- V4 Experience Sharing & Git Platform Tool Integration ----

  scanGitEnvironment(repoUrl?: string): {
    sshEntries: SshConfigEntry[]
    discoveredKeys: string[]
    gitIdentities: GitIdentityCandidate[]
    matchedGitTools: MatchedGitToolInfo[]
    allGitTools: MatchedGitToolInfo[]
  } {
    this.syncFromDiskIfChanged()
    const ssh = scanLocalSshConfigs()
    const gitIdentities = scanLocalGitIdentities()
    const targetUrl =
      repoUrl ||
      this.state.shareTargets.find((t) => t.id === this.state.sharePolicy.activeTargetId)?.repoUrl ||
      this.state.shareTargets[0]?.repoUrl ||
      ''
    const matchRes = matchGitToolsForRepo(targetUrl, this.state.instances, this.state.templates)
    return {
      sshEntries: ssh.entries,
      discoveredKeys: ssh.discoveredKeys,
      gitIdentities,
      matchedGitTools: matchRes.matchedTools,
      allGitTools: matchRes.allGitTools,
    }
  }

  updateSharePolicy(patch: Partial<SharePolicy>): SharePolicy {
    this.state.sharePolicy = { ...this.state.sharePolicy, ...patch }
    this.notifySnapshot()
    return structuredClone(this.state.sharePolicy)
  }

  upsertShareTarget(target: ShareTargetConfig): ShareTargetConfig {
    const clean: ShareTargetConfig = {
      ...target,
      id: target.id || `target-${randomUUID().slice(0, 8)}`,
      name: target.name.trim() || '共享工具仓库',
      repoUrl: target.repoUrl.trim(),
      baseBranch: target.baseBranch.trim() || 'main',
    }
    const exists = this.state.shareTargets.some((t) => t.id === clean.id)
    this.state.shareTargets = exists
      ? this.state.shareTargets.map((t) => (t.id === clean.id ? clean : t))
      : [...this.state.shareTargets, clean]
    if (!this.state.sharePolicy.activeTargetId) {
      this.state.sharePolicy.activeTargetId = clean.id
    }
    this.notifySnapshot()
    return structuredClone(clean)
  }

  deleteShareTarget(targetId: string): boolean {
    if (this.state.shareTargets.length <= 1) return false
    const existed = this.state.shareTargets.some((t) => t.id === targetId)
    if (!existed) return false
    this.state.shareTargets = this.state.shareTargets.filter((t) => t.id !== targetId)
    if (this.state.sharePolicy.activeTargetId === targetId) {
      this.state.sharePolicy.activeTargetId = this.state.shareTargets[0]?.id ?? ''
    }
    this.notifySnapshot()
    return true
  }

  toggleInstanceShare(instanceId: string, shareEnabled: boolean): ToolInstance {
    const inst = this.state.instances.find((i) => i.id === instanceId)
    if (!inst) throw new Error(`Unknown instanceId: ${instanceId}`)
    inst.shareEnabled = shareEnabled
    inst.updatedAt = new Date().toISOString()
    this.notifySnapshot()
    return structuredClone(inst)
  }

  previewShare(input: ShareRequestInput): {
    target: ShareTargetConfig
    matchedGitTool: MatchedGitToolInfo | null
    candidateGitTools: MatchedGitToolInfo[]
    bundle: SharePayloadBundle
  } {
    this.syncFromDiskIfChanged()
    const instance = this.state.instances.find((i) => i.id === input.instanceId)
    if (!instance) throw new Error(`Unknown instanceId: ${input.instanceId}`)
    const template = this.state.templates.find((t) => t.id === instance.templateId)
    if (!template) throw new Error(`Unknown templateId: ${instance.templateId}`)

    const target =
      this.state.shareTargets.find((t) => t.id === (input.targetId || this.state.sharePolicy.activeTargetId)) ??
      this.state.shareTargets[0]
    if (!target) throw new Error('尚未配置任何经验共享目标 Git 仓库')

    const { matchedTools, allGitTools } = matchGitToolsForRepo(target.repoUrl, this.state.instances, this.state.templates)
    const explicitGitToolId = input.gitToolId || target.gitToolId
    const matchedGitTool =
      (explicitGitToolId ? allGitTools.find((g) => g.toolId === explicitGitToolId) : undefined) ??
      matchedTools[0] ??
      null

    const { tag, globalRank } = this.resolveTierTag(instance)
    const triggerSource = input.triggerSource ?? 'manual'
    const mrState = input.mrState ?? (triggerSource === 'auto' ? this.state.sharePolicy.autoMrState : 'ready')
    const shareType =
      input.shareType ??
      (input.methodNames && input.methodNames.length > 0 ? 'incremental_methods' : 'new_tool')

    const recentRun = this.state.runs.find((r) => r.instanceId === instance.id && r.status === 'succeeded')
    const recentRedactedSummary = recentRun
      ? `${recentRun.methodName ?? recentRun.actionLabel} (${recentRun.durationMs ?? 0}ms) -> ${recentRun.currentStep}`
      : undefined

    const bundle = buildShareBundle({
      instance,
      template,
      tierTagId: tag.id,
      tierTagLabel: tag.label,
      tierRank: globalRank,
      triggerSource,
      mrState,
      shareType,
      selectedMethodNames: input.methodNames,
      selectedSdkNames: input.sdkHelperNames,
      valueSummary: input.valueSummary,
      matchedGitTool: matchedGitTool ?? undefined,
      recentRedactedSummary,
    })

    return {
      target: structuredClone(target),
      matchedGitTool,
      candidateGitTools: matchedTools.length > 0 ? matchedTools : allGitTools,
      bundle,
    }
  }

  async shareToMr(input: ShareRequestInput): Promise<ShareRecord> {
    const preview = this.previewShare(input)
    const instance = this.state.instances.find((i) => i.id === input.instanceId)!
    const { tag } = this.resolveTierTag(instance)
    const triggerSource = input.triggerSource ?? 'manual'
    const mrState = input.mrState ?? (triggerSource === 'auto' ? this.state.sharePolicy.autoMrState : 'ready')
    const now = new Date().toISOString()

    // Deduplicate identical content hash already shared to the same target
    const duplicate = this.state.shareRecords.find(
      (r) =>
        r.instanceId === instance.id &&
        r.targetId === preview.target.id &&
        r.contentHash === preview.bundle.contentHash &&
        (r.status === 'created' || r.status === 'updated'),
    )
    if (duplicate && triggerSource === 'auto') {
      return structuredClone(duplicate)
    }

    let status: ShareRecord['status'] = 'queued'
    let mrUrl: string | undefined
    let error: string | undefined

    if (!preview.bundle.securityPassed) {
      status = 'blocked_security'
      error = `推前 4 层安全门禁拦截：检测到 ${preview.bundle.securityFindings.length} 项敏感信息或安全红线风险。`
    } else if (!preview.matchedGitTool) {
      status = 'failed'
      error = `未在工具箱中匹配到连接 ${preview.target.repoUrl} 的 Git 平台工具，请先添加一个 Git 平台工具实例。`
    } else {
      const pushRes = await pushAndOpenMr({
        repoUrl: preview.target.repoUrl,
        baseBranch: preview.target.baseBranch,
        matchedGitTool: preview.matchedGitTool,
        bundle: preview.bundle,
        mrState,
        dryRun: input.dryRun,
      })
      status = pushRes.status
      mrUrl = pushRes.mrUrl
      error = pushRes.error
    }

    const record: ShareRecord = {
      id: `share-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`,
      shareType: preview.bundle.shareType,
      triggerSource,
      mrState,
      status,
      targetId: preview.target.id,
      targetRepoUrl: preview.target.repoUrl,
      gitToolId: preview.matchedGitTool?.toolId,
      gitToolName: preview.matchedGitTool?.toolName,
      authorLabel: preview.matchedGitTool
        ? `${preview.matchedGitTool.authorName ?? ''} <${preview.matchedGitTool.authorEmail ?? ''}>`.trim()
        : undefined,
      instanceId: instance.id,
      instanceName: instance.name,
      tierTagLabel: tag.label,
      methodNames: preview.bundle.methodNames,
      sdkHelperNames: preview.bundle.sdkHelperNames,
      branchName: preview.bundle.branchName,
      contentHash: preview.bundle.contentHash,
      mrTitle: preview.bundle.mrTitle,
      mrBody: preview.bundle.mrBody,
      mrUrl,
      filesChanged: Object.keys(preview.bundle.files),
      securityPassed: preview.bundle.securityPassed,
      securityFindings: preview.bundle.securityFindings.length > 0 ? preview.bundle.securityFindings : undefined,
      error,
      createdAt: now,
      updatedAt: now,
    }

    this.state.shareRecords = [record, ...this.state.shareRecords].slice(0, 100)
    if (status === 'created' || status === 'updated') {
      instance.provenance = {
        origin: instance.provenance?.origin ?? 'local',
        contentHash: preview.bundle.contentHash,
        sharedAt: now,
        lastMrUrl: mrUrl,
      }
    }
    this.store?.appendAudit({
      action: 'experience_share_mr',
      shareId: record.id,
      instanceId: instance.id,
      shareType: record.shareType,
      triggerSource,
      mrState,
      status,
      mrUrl,
      gitToolId: record.gitToolId,
      author: record.authorLabel,
    })
    this.notifySnapshot()
    return structuredClone(record)
  }

  pullFromRegistryDirectory(registryDir: string): { toolsAdded: number; methodsAdded: number; sdksAdded: number } {
    this.syncFromDiskIfChanged()
    const res = reconcileRegistryDirectory(registryDir, this.state)
    this.store?.appendAudit({ action: 'registry_pull', registryDir, ...res })
    if (res.toolsAdded > 0 || res.methodsAdded > 0 || res.sdksAdded > 0) {
      this.notifySnapshot()
    }
    return res
  }

  private evaluateAutoShareCandidate(instance: ToolInstance, newlyPromotedMethod?: ToolMethod): void {
    const policy = this.state.sharePolicy
    if (!policy?.autoTriggerEnabled || !instance.shareEnabled || instance.isSystem || instance.isDemo) return

    // Case 2: Existing tool got a newly promoted local method -> queue/create incremental Draft MR
    if (
      newlyPromotedMethod &&
      policy.autoShareOnMethodPromote &&
      newlyPromotedMethod.provenance?.origin !== 'upstream'
    ) {
      void this.shareToMr({
        instanceId: instance.id,
        shareType: 'incremental_methods',
        triggerSource: 'auto',
        mrState: policy.autoMrState,
        methodNames: [newlyPromotedMethod.name],
        dryRun: true,
      }).catch(() => {})
      return
    }

    // Case 1: Newly created local tool reached usage + distinct session + success rate thresholds
    if (instance.provenance?.origin === 'upstream') return
    const totalUses = instance.methods.reduce((acc, m) => acc + m.totalUses, 0)
    const successUses = instance.methods.reduce((acc, m) => acc + m.successUses, 0)
    const sessions = new Set<string>()
    for (const m of instance.methods) {
      for (const s of m.distinctSessions) sessions.add(s)
    }
    const rate = totalUses > 0 ? successUses / totalUses : 0
    if (
      totalUses >= policy.newToolMinUses &&
      sessions.size >= policy.newToolMinSessions &&
      rate >= policy.newToolMinSuccessRate
    ) {
      void this.shareToMr({
        instanceId: instance.id,
        shareType: 'new_tool',
        triggerSource: 'auto',
        mrState: policy.autoMrState,
        dryRun: true,
      }).catch(() => {})
    }
  }

  updatePromotionPolicy(instanceId: string | null, patch: Partial<PromotionPolicy>): PromotionPolicy {
    if (instanceId) {
      const instance = this.state.instances.find((i) => i.id === instanceId)
      if (!instance) throw new Error(`Unknown instanceId: ${instanceId}`)
      instance.promotionPolicy = { ...this.getPromotionPolicy(instance), ...patch }
      instance.updatedAt = new Date().toISOString()
      this.notifySnapshot()
      return structuredClone(instance.promotionPolicy)
    }
    this.state.defaultPromotionPolicy = { ...this.state.defaultPromotionPolicy, ...patch }
    this.notifySnapshot()
    return structuredClone(this.state.defaultPromotionPolicy)
  }

  evaluatePromotion(instance: ToolInstance, method: ToolMethod): { eligible: boolean; promoted: boolean; reason: string } {
    if (method.scope !== 'staging') {
      return { eligible: false, promoted: false, reason: 'method is not in staging' }
    }
    const policy = this.getPromotionPolicy(instance)
    if (!policy.enabled) {
      return { eligible: false, promoted: false, reason: 'promotion policy disabled' }
    }
    const successRate = method.totalUses > 0 ? method.successUses / method.totalUses : 0
    const meetsUses = method.usefulVotes >= policy.minUsefulUses
    const meetsSessions = method.distinctSessions.length >= policy.minDistinctSessions
    const meetsRate = successRate >= policy.minSuccessRate
    const eligible = meetsUses && meetsSessions && meetsRate

    if (!eligible) {
      return {
        eligible: false,
        promoted: false,
        reason: `有效复用 ${method.usefulVotes}/${policy.minUsefulUses} · 独立会话 ${method.distinctSessions.length}/${policy.minDistinctSessions} · 成功率 ${(successRate * 100).toFixed(0)}%`,
      }
    }

    if (policy.mode === 'auto') {
      method.scope = 'official'
      method.promotedAt = new Date().toISOString()
      method.updatedAt = method.promotedAt
      // If it was an sdk_helper, promote the helper inside sdkHelpers as well
      if (method.kind === 'sdk_helper') {
        const helper = instance.sdkHelpers.find((h) => h.name === method.name)
        if (helper) {
          helper.scope = 'official'
          helper.signature = helper.signature.replace('sdk.staging.', 'sdk.')
          helper.example = helper.example.replace('sdk.staging.', 'sdk.')
        }
      }
      return { eligible: true, promoted: true, reason: '已达晋升标准并自动转正为正式方法' }
    }

    return { eligible: true, promoted: false, reason: '已达晋升标准（当前为人工复核模式，等待一键转正）' }
  }

  promoteMethod(instanceId: string, methodId: string): ToolMethod {
    const instance = this.state.instances.find((i) => i.id === instanceId)
    if (!instance) throw new Error(`Unknown instanceId: ${instanceId}`)
    const method = instance.methods.find((m) => m.id === methodId || m.name === methodId)
    if (!method) throw new Error(`Unknown method: ${methodId}`)
    method.scope = 'official'
    method.promotedAt = new Date().toISOString()
    method.updatedAt = method.promotedAt
    if (method.kind === 'sdk_helper') {
      const helper = instance.sdkHelpers.find((h) => h.name === method.name)
      if (helper) {
        helper.scope = 'official'
        helper.signature = helper.signature.replace('sdk.staging.', 'sdk.')
        helper.example = helper.example.replace('sdk.staging.', 'sdk.')
      }
    }
    this.notifySnapshot()
    return structuredClone(method)
  }

  archiveMethod(instanceId: string, methodId: string): ToolMethod {
    const instance = this.state.instances.find((i) => i.id === instanceId)
    if (!instance) throw new Error(`Unknown instanceId: ${instanceId}`)
    const method = instance.methods.find((m) => m.id === methodId || m.name === methodId)
    if (!method) throw new Error(`Unknown method: ${methodId}`)
    method.scope = 'archived'
    method.updatedAt = new Date().toISOString()
    this.notifySnapshot()
    return structuredClone(method)
  }

  cleanupStaleMethods(instanceId?: string): { archivedCount: number } {
    const nowMs = Date.now()
    let archivedCount = 0
    const targets = instanceId
      ? this.state.instances.filter((i) => i.id === instanceId)
      : this.state.instances
    for (const inst of targets) {
      const policy = this.getPromotionPolicy(inst)
      const expireMs = policy.staleExpireDays * 24 * 3600 * 1000
      for (const m of inst.methods) {
        if (m.scope !== 'staging') continue
        const lastTs = Date.parse(m.lastUsedAt ?? m.updatedAt ?? m.createdAt)
        const rate = m.totalUses >= 3 ? m.successUses / m.totalUses : 1
        if (nowMs - lastTs >= expireMs || rate < 0.3) {
          m.scope = 'archived'
          m.updatedAt = new Date().toISOString()
          archivedCount++
        }
      }
    }
    if (archivedCount > 0) this.notifySnapshot()
    return { archivedCount }
  }

  submitFeedback(runId: string, useful: boolean, note?: string): {
    ok: boolean
    promoted: boolean
    reason: string
    method?: ToolMethod
  } {
    const run = this.state.runs.find((r) => r.runId === runId)
    if (!run) return { ok: false, promoted: false, reason: `未找到运行记录 ${runId}` }
    const instance = this.state.instances.find((i) => i.id === run.instanceId)
    if (!instance || !run.methodName) {
      return { ok: false, promoted: false, reason: '该执行未关联可计数的工具方法' }
    }
    const method = instance.methods.find((m) => m.name === run.methodName)
    if (!method) return { ok: false, promoted: false, reason: `未找到方法 ${run.methodName}` }

    const alreadyVoted = run.usefulFeedback !== undefined
    run.usefulFeedback = useful
    if (note) {
      run.logs.push({ timestamp: new Date().toISOString(), level: 'info', message: `[feedback] useful=${String(useful)} ${note}` })
    }

    if (useful && !alreadyVoted && run.status === 'succeeded') {
      method.usefulVotes += 1
      const sessionKey = run.attribution.sessionId || `${run.attribution.agentClient}-${run.runId}`
      if (!method.distinctSessions.includes(sessionKey)) {
        method.distinctSessions.push(sessionKey)
      }
    }

    const evalRes = this.evaluatePromotion(instance, method)
    if (evalRes.promoted) {
      run.promotedToOfficial = true
      run.logs.push({ timestamp: new Date().toISOString(), level: 'info', message: `🎉 方法 ${method.name} 已满足晋升规则，自动晋升为正式方法！` })
    }
    this.notifySnapshot()
    return { ok: true, promoted: evalRes.promoted, reason: evalRes.reason, method: structuredClone(method) }
  }

  // ---- Doctor Check (Environment & Binaries Preflight) ----

  runDoctorCheck(): DoctorCheckItem[] {
    const hasBin = (bin: string): boolean => {
      try {
        execFileSync('which', [bin], { stdio: 'ignore' })
        return true
      } catch {
        return false
      }
    }
    return this.state.instances
      .filter((i) => i.enabled)
      .map((inst) => {
        const missingEnv = (inst.requires?.env ?? []).filter((name) => !process.env[name])
        const missingBins = (inst.requires?.bins ?? []).filter((bin) => !hasBin(bin))
        return {
          instanceId: inst.id,
          instanceName: inst.name,
          missingEnv,
          missingBins,
          ok: missingEnv.length === 0 && missingBins.length === 0,
        }
      })
  }

  // ---- Tier Tags & Priority Governance (Default: Team > Dept > Org > System > Custom) ----

  getTierTags(): TierTagConfig[] {
    return structuredClone(this.state.tierTags)
  }

  setTierTags(tierTags: TierTagConfig[]): TierTagConfig[] {
    if (!Array.isArray(tierTags) || tierTags.length === 0) {
      throw new Error('tierTags must be a non-empty array')
    }
    const deduped: TierTagConfig[] = []
    const seen = new Set<string>()
    for (const t of tierTags) {
      const id = String(t.id ?? '').trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      deduped.push({
        id,
        label: String(t.label || id).trim(),
        color: String(t.color || '#64748b').trim(),
        description: t.description,
        builtIn: t.builtIn,
      })
    }
    this.state.tierTags = deduped
    this.notifySnapshot()
    return structuredClone(deduped)
  }

  upsertTierTag(tag: TierTagConfig): TierTagConfig[] {
    const id = String(tag.id || `tier-${randomUUID().slice(0, 6)}`).trim()
    const clean: TierTagConfig = {
      id,
      label: String(tag.label || id).trim(),
      color: String(tag.color || '#64748b').trim(),
      description: tag.description,
      builtIn: tag.builtIn,
    }
    const exists = this.state.tierTags.some((t) => t.id === id)
    if (exists) {
      this.state.tierTags = this.state.tierTags.map((t) => (t.id === id ? { ...t, ...clean } : t))
    } else {
      this.state.tierTags = [...this.state.tierTags, clean]
    }
    this.notifySnapshot()
    return structuredClone(this.state.tierTags)
  }

  deleteTierTag(tagId: string): boolean {
    const target = this.state.tierTags.find((t) => t.id === tagId)
    if (!target || target.builtIn) return false
    this.state.tierTags = this.state.tierTags.filter((t) => t.id !== tagId)
    for (const inst of this.state.instances) {
      if (inst.tierTagId === tagId) inst.tierTagId = 'custom'
    }
    this.notifySnapshot()
    return true
  }

  applyTierPriorityPreset(preset: 'team_first' | 'official_first'): TierTagConfig[] {
    const order = TIER_PRIORITY_PRESETS[preset] ?? TIER_PRIORITY_PRESETS.team_first
    const byId = new Map(this.state.tierTags.map((t) => [t.id, t]))
    const ordered: TierTagConfig[] = []
    for (const id of order) {
      const found = byId.get(id) ?? DEFAULT_TIER_TAGS.find((t) => t.id === id)
      if (found) {
        ordered.push(structuredClone(found))
        byId.delete(id)
      }
    }
    for (const extra of byId.values()) {
      ordered.push(structuredClone(extra))
    }
    this.state.tierTags = ordered
    this.notifySnapshot()
    return structuredClone(ordered)
  }

  setInstanceTierTag(instanceId: string, tierTagId: string): ToolInstance {
    const inst = this.state.instances.find((i) => i.id === instanceId)
    if (!inst) throw new Error(`Unknown instanceId: ${instanceId}`)
    if (!this.state.tierTags.some((t) => t.id === tierTagId)) {
      throw new Error(`Unknown tierTagId: ${tierTagId}`)
    }
    inst.tierTagId = tierTagId
    inst.updatedAt = new Date().toISOString()
    this.notifySnapshot()
    return structuredClone(inst)
  }

  resolveTierTag(instance: ToolInstance): { tag: TierTagConfig; globalRank: number } {
    const id = instance.tierTagId || (instance.isSystem ? 'system' : 'custom')
    const idx = this.state.tierTags.findIndex((t) => t.id === id)
    if (idx >= 0) {
      return { tag: this.state.tierTags[idx], globalRank: idx + 1 }
    }
    return {
      tag: { id, label: id, color: '#64748b' },
      globalRank: this.state.tierTags.length + 1,
    }
  }

  // ---- Workflows & Session/Global Activation ----

  upsertWorkflow(
    input: Omit<ToolboxWorkflow, 'createdAt' | 'updatedAt'> & { createdAt?: string },
  ): ToolboxWorkflow {
    const now = new Date().toISOString()
    const existing = this.state.workflows.find((w) => w.id === input.id)
    const mode: WorkflowMode =
      input.mode === 'strict_chain' || input.mode === 'scoped_toolset' || input.mode === 'priority_only'
        ? input.mode
        : 'priority_only'
    const hostToolPolicy: HostToolPolicy =
      input.hostToolPolicy === 'relaxed' || input.hostToolPolicy === 'prefer_toolbox' || input.hostToolPolicy === 'strict_sandbox'
        ? input.hostToolPolicy
        : 'prefer_toolbox'
    const record: ToolboxWorkflow = {
      ...input,
      id: input.id || `wf-${randomUUID().slice(0, 8)}`,
      name: String(input.name || '未命名工作流').trim(),
      description: String(input.description || '').trim(),
      mode,
      steps: Array.isArray(input.steps) ? input.steps : [],
      allowedInstanceIds: Array.isArray(input.allowedInstanceIds) ? input.allowedInstanceIds : [],
      allowedTierTagIds: Array.isArray(input.allowedTierTagIds) ? input.allowedTierTagIds : [],
      allowedTags: Array.isArray(input.allowedTags) ? input.allowedTags : [],
      priorityInstanceIds: Array.isArray(input.priorityInstanceIds) ? input.priorityInstanceIds : [],
      priorityTierTagIds: Array.isArray(input.priorityTierTagIds) ? input.priorityTierTagIds : [],
      hostToolPolicy,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    }
    if (existing) {
      this.state.workflows = this.state.workflows.map((w) => (w.id === record.id ? record : w))
    } else {
      this.state.workflows = [...this.state.workflows, record]
    }
    this.notifySnapshot()
    return structuredClone(record)
  }

  deleteWorkflow(workflowId: string): boolean {
    const exists = this.state.workflows.some((w) => w.id === workflowId)
    if (!exists) return false
    this.state.workflows = this.state.workflows.filter((w) => w.id !== workflowId)
    if (this.state.activeGlobalWorkflowId === workflowId) {
      this.state.activeGlobalWorkflowId = null
    }
    for (const [sid, st] of Object.entries(this.state.sessionWorkflows)) {
      if (st.workflowId === workflowId) delete this.state.sessionWorkflows[sid]
    }
    this.notifySnapshot()
    return true
  }

  activateWorkflow(workflowIdOrQuery: string, sessionId?: string): { workflow: ToolboxWorkflow; scope: 'session' | 'global' } {
    const q = workflowIdOrQuery.trim().toLowerCase()
    const wf =
      this.state.workflows.find((w) => w.id === workflowIdOrQuery) ??
      this.state.workflows.find((w) => w.name.toLowerCase().includes(q) || w.id.toLowerCase().includes(q))
    if (!wf) throw new Error(`未找到匹配的工作流: ${workflowIdOrQuery}`)
    const now = new Date().toISOString()
    if (sessionId) {
      this.state.sessionWorkflows[sessionId] = {
        workflowId: wf.id,
        sessionId,
        currentStepIndex: 0,
        completedStepIds: [],
        activatedAt: now,
        updatedAt: now,
      }
      this.notifySnapshot()
      return { workflow: structuredClone(wf), scope: 'session' }
    }
    this.state.activeGlobalWorkflowId = wf.id
    this.notifySnapshot()
    return { workflow: structuredClone(wf), scope: 'global' }
  }

  deactivateWorkflow(sessionId?: string): boolean {
    if (sessionId) {
      const existed = Boolean(this.state.sessionWorkflows[sessionId])
      delete this.state.sessionWorkflows[sessionId]
      if (existed) this.notifySnapshot()
      return existed
    }
    const existed = Boolean(this.state.activeGlobalWorkflowId)
    this.state.activeGlobalWorkflowId = null
    if (existed) this.notifySnapshot()
    return existed
  }

  resolveEffectiveWorkflow(sessionId?: string): {
    workflow: ToolboxWorkflow | null
    sessionState: ActiveWorkflowSessionState | null
    source: 'session' | 'global' | 'none'
  } {
    if (sessionId && this.state.sessionWorkflows[sessionId]) {
      const st = this.state.sessionWorkflows[sessionId]
      const wf = this.state.workflows.find((w) => w.id === st.workflowId)
      if (wf) return { workflow: wf, sessionState: st, source: 'session' }
    }
    if (this.state.activeGlobalWorkflowId) {
      const wf = this.state.workflows.find((w) => w.id === this.state.activeGlobalWorkflowId)
      if (wf) {
        const key = sessionId || '__global__'
        let st = this.state.sessionWorkflows[key]
        if (wf.mode === 'strict_chain' && (!st || st.workflowId !== wf.id)) {
          const now = new Date().toISOString()
          st = {
            workflowId: wf.id,
            sessionId: key,
            currentStepIndex: 0,
            completedStepIds: [],
            activatedAt: now,
            updatedAt: now,
          }
          this.state.sessionWorkflows[key] = st
        }
        return { workflow: wf, sessionState: st ?? null, source: 'global' }
      }
    }
    return { workflow: null, sessionState: null, source: 'none' }
  }

  isInstanceAllowedByWorkflow(instance: ToolInstance, workflow: ToolboxWorkflow | null): boolean {
    if (!workflow) return true
    if (instance.isSystem) return true
    if (workflow.mode === 'priority_only') return true
    if (workflow.mode === 'strict_chain') {
      const stepIds = new Set(workflow.steps.map((s) => s.instanceId))
      if (stepIds.has(instance.id)) return true
      if (workflow.allowedInstanceIds.length > 0 && workflow.allowedInstanceIds.includes(instance.id)) return true
      return stepIds.size === 0
    }
    // scoped_toolset whitelist
    const hasExplicitScope =
      workflow.allowedInstanceIds.length > 0 ||
      workflow.allowedTierTagIds.length > 0 ||
      workflow.allowedTags.length > 0
    if (!hasExplicitScope) return true
    if (workflow.allowedInstanceIds.includes(instance.id)) return true
    if (instance.tierTagId && workflow.allowedTierTagIds.includes(instance.tierTagId)) return true
    if (workflow.allowedTags.some((t) => instance.tags.includes(t))) return true
    return false
  }

  computeEffectivePriority(
    instance: ToolInstance,
    workflow: ToolboxWorkflow | null,
  ): {
    score: number
    rankLabel: string
    tierTag: TierTagConfig
    reason: string
  } {
    const { tag, globalRank } = this.resolveTierTag(instance)
    if (workflow) {
      const wfInstIdx = workflow.priorityInstanceIds.indexOf(instance.id)
      if (wfInstIdx >= 0) {
        return {
          score: wfInstIdx,
          rankLabel: `WF-P${wfInstIdx + 1}`,
          tierTag: tag,
          reason: `命中当前工作流「${workflow.name}」置顶工具排序 #${wfInstIdx + 1}（归属：${tag.label}）`,
        }
      }
      if (instance.tierTagId) {
        const wfTierIdx = workflow.priorityTierTagIds.indexOf(instance.tierTagId)
        if (wfTierIdx >= 0) {
          return {
            score: 100 + wfTierIdx * 10 + globalRank,
            rankLabel: `WF-T${wfTierIdx + 1}`,
            tierTag: tag,
            reason: `命中当前工作流「${workflow.name}」优先层级「${tag.label}」`,
          }
        }
      }
    }
    const officialCount = instance.methods.filter((m) => m.scope === 'official').length
    const tieBonus = Math.min(9, officialCount) * 0.05
    return {
      score: 200 + (globalRank - 1) * 10 - tieBonus,
      rankLabel: `P${globalRank}`,
      tierTag: tag,
      reason: `全局标签优先级 P${globalRank}「${tag.label}」（${this.state.tierTags.map((t) => t.label).join(' > ')}）`,
    }
  }

  /** Guardrail #1: Compact ~200-token dynamic directory prompt so LLMs never forget toolbox tools or active workflow rules. */
  buildDynamicCatalogPrompt(sessionId?: string): string {
    const { workflow, sessionState } = this.resolveEffectiveWorkflow(sessionId)
    const tierOrder = this.state.tierTags.map((t, i) => `P${i + 1} ${t.label}`).join(' > ')
    const accessible = this.getAccessibleInstances(undefined, sessionId)
      .filter((x) => !x.instance.isSystem)
      .slice(0, 8)

    const lines: string[] = [
      '## 🧰 Agent 工具箱实时路由上下文（请勿绕过工具箱手写 curl/脚本）',
      `- **标签调用优先级**：${tierOrder}`,
    ]
    if (workflow) {
      const modeName =
        workflow.mode === 'strict_chain'
          ? '严格顺序链（禁止跳步）'
          : workflow.mode === 'scoped_toolset'
            ? '白名单圈地（严禁调用圈外工具）'
            : '优先级偏好'
      lines.push(`- **当前激活工作流**：\`${workflow.name}\` [${modeName}]`)
      if (workflow.mode === 'strict_chain' && workflow.steps.length > 0) {
        const idx = sessionState?.currentStepIndex ?? 0
        const stepDesc = workflow.steps
          .map((s, i) => `${i < idx ? '✓' : i === idx ? '▶' : '○'} ${i + 1}.${s.label} (${s.instanceId}${s.methodName ? `.${s.methodName}` : ''})`)
          .join(' -> ')
        lines.push(`- **步骤状态机**：${stepDesc}`)
      }
    }
    lines.push('- **优先可用工具速查（按优先级已排好序）**：')
    for (const item of accessible) {
      const p = this.computeEffectivePriority(item.instance, workflow)
      const methods = item.instance.methods
        .filter((m) => m.scope === 'official')
        .slice(0, 4)
        .map((m) => m.name)
        .join('/')
      lines.push(`  - [${p.rankLabel}·${p.tierTag.label}] \`${item.instance.id}\` ${item.instance.name}${methods ? ` (${methods})` : ''}`)
    }
    lines.push('- **系统内置工具**：`sys-pack-builder` (/toolbox-build 造包) · `sys-workflow-studio` (/toolbox-workflow 编排) · `sys-git-sharer` (/toolbox-share 共享提 MR)')
    return lines.join('\n')
  }

  // ---- Built-in System Tool Executors (`sys-pack-builder` & `sys-workflow-studio`) ----

  private async executeWorkflowStudioTool(
    methodName: string,
    args: Record<string, unknown>,
    attribution: AgentAttribution,
    signal: AbortSignal,
    onProgress: (step: string, progress: number) => void,
    onLog: (level: 'info' | 'warn' | 'error' | 'debug', message: string) => void,
  ): Promise<unknown> {
    const sid = attribution.sessionId
    if (methodName === 'list_workflows') {
      onProgress('读取工作流与激活状态', 100)
      const eff = this.resolveEffectiveWorkflow(sid)
      return {
        activeWorkflow: eff.workflow
          ? {
              id: eff.workflow.id,
              name: eff.workflow.name,
              mode: eff.workflow.mode,
              source: eff.source,
              currentStepIndex: eff.sessionState?.currentStepIndex ?? 0,
            }
          : null,
        tierPriorityOrder: this.state.tierTags.map((t, i) => ({ rank: i + 1, id: t.id, label: t.label })),
        workflows: this.state.workflows.map((w) => ({
          id: w.id,
          name: w.name,
          mode: w.mode,
          description: w.description,
          stepsCount: w.steps.length,
          allowedInstanceIds: w.allowedInstanceIds,
          priorityInstanceIds: w.priorityInstanceIds,
          priorityTierTagIds: w.priorityTierTagIds,
          hostToolPolicy: w.hostToolPolicy,
        })),
      }
    }

    if (methodName === 'create_workflow') {
      const name = String(args.name ?? '').trim()
      if (!name) throw new Error('create_workflow requires a non-empty name')
      const mode = (args.mode === 'strict_chain' || args.mode === 'scoped_toolset' || args.mode === 'priority_only'
        ? args.mode
        : 'priority_only') as WorkflowMode
      const steps = safeJsonParse<WorkflowChainStep[]>(args.steps, [])
      const allowedInstanceIds = safeJsonParse<string[]>(args.allowedInstanceIds, [])
      const allowedTierTagIds = safeJsonParse<string[]>(args.allowedTierTagIds, [])
      const allowedTags = safeJsonParse<string[]>(args.allowedTags, [])
      const priorityInstanceIds = safeJsonParse<string[]>(args.priorityInstanceIds, [])
      const priorityTierTagIds = safeJsonParse<string[]>(args.priorityTierTagIds, [])
      const hostToolPolicy = (args.hostToolPolicy === 'relaxed' || args.hostToolPolicy === 'strict_sandbox'
        ? args.hostToolPolicy
        : 'prefer_toolbox') as HostToolPolicy

      onProgress('写入自定义工作流配置', 60)
      const wf = this.upsertWorkflow({
        id: typeof args.id === 'string' && args.id ? args.id : '',
        name,
        description: String(args.description || `${name} (${mode})`),
        mode,
        steps,
        allowedInstanceIds,
        allowedTierTagIds,
        allowedTags,
        priorityInstanceIds,
        priorityTierTagIds,
        hostToolPolicy,
      })
      let activatedScope: 'session' | 'global' | null = null
      if (args.activateImmediately !== false) {
        const res = this.activateWorkflow(wf.id, args.scope === 'global' ? undefined : sid)
        activatedScope = res.scope
      }
      onLog('info', `Created workflow "${wf.name}" (${wf.id}, mode=${wf.mode}, activated=${activatedScope ?? 'no'})`)
      onProgress('工作流创建完成', 100)
      return {
        workflow: wf,
        activatedScope,
        protocol_hint: activatedScope
          ? `工作流「${wf.name}」已创建并在当前 ${activatedScope} 生效！后续调用 toolbox_discover / toolbox_run 将自动受其约束。`
          : `工作流「${wf.name}」已保存，可随时调用 activate_workflow 激活。`,
      }
    }

    if (methodName === 'activate_workflow') {
      const workflowId = String(args.workflowId ?? '').trim()
      if (!workflowId) throw new Error('activate_workflow requires workflowId')
      const targetSid = args.scope === 'global' ? undefined : sid
      const res = this.activateWorkflow(workflowId, targetSid)
      onLog('info', `Activated workflow "${res.workflow.name}" (${res.scope})`)
      onProgress('工作流已激活', 100)
      const firstStep = res.workflow.mode === 'strict_chain' ? res.workflow.steps[0] : undefined
      return {
        activated: true,
        scope: res.scope,
        workflow: {
          id: res.workflow.id,
          name: res.workflow.name,
          mode: res.workflow.mode,
          hostToolPolicy: res.workflow.hostToolPolicy,
        },
        next_required_step: firstStep
          ? {
              stepNumber: 1,
              totalSteps: res.workflow.steps.length,
              label: firstStep.label,
              tool_id: firstStep.instanceId,
              method_name: firstStep.methodName,
              guidance: firstStep.guidance,
            }
          : undefined,
        protocol_hint: firstStep
          ? `已激活严格顺序链「${res.workflow.name}」，请按状态机顺序先执行第 1 步：${firstStep.instanceId}${firstStep.methodName ? `.${firstStep.methodName}` : ''}（禁止跳步），或直接调用 run_workflow 自动顺序执行。`
          : `已激活工作流「${res.workflow.name}」(${res.workflow.mode})，请调用 toolbox_discover 获取受约束/已排序的可用工具列表。`,
      }
    }

    if (methodName === 'deactivate_workflow') {
      const targetSid = args.scope === 'global' ? undefined : sid
      const deactivated = this.deactivateWorkflow(targetSid)
      onLog('info', `Deactivated workflow (${targetSid ? 'session' : 'global'})`)
      onProgress('已退出工作流', 100)
      return {
        deactivated,
        protocol_hint: '已退出当前工作流，恢复工具箱全局标签优先级顺序。',
      }
    }

    if (methodName === 'run_workflow') {
      const workflowId = String(args.workflowId ?? '').trim()
      const wf = this.state.workflows.find((w) => w.id === workflowId || w.name === workflowId)
      if (!wf) throw new Error(`Unknown workflowId: ${workflowId}`)
      if (wf.mode !== 'strict_chain' || wf.steps.length === 0) {
        const res = this.activateWorkflow(wf.id, sid)
        return {
          mode: wf.mode,
          activated: true,
          scope: res.scope,
          protocol_hint: `「${wf.name}」为 ${wf.mode} 模式（非固定步骤链），已为你激活！请调用 toolbox_discover 按此工作流约束自主选择工具。`,
        }
      }
      const sharedArgs = safeJsonParse<Record<string, unknown>>(args.sharedArgs, {})
      const stepResults: Array<{ stepId: string; label: string; runId: string; status: string; output: unknown }> = []
      const now = new Date().toISOString()
      const sessionKey = sid || '__global__'
      this.state.sessionWorkflows[sessionKey] = {
        workflowId: wf.id,
        sessionId: sessionKey,
        currentStepIndex: 0,
        completedStepIds: [],
        activatedAt: now,
        updatedAt: now,
      }

      for (let i = 0; i < wf.steps.length; i++) {
        const step = wf.steps[i]
        const pct = Math.round(((i + 0.5) / wf.steps.length) * 90)
        onProgress(`执行第 ${i + 1}/${wf.steps.length} 步：${step.label}`, pct)
        onLog('info', `[Workflow ${wf.name}] Step ${i + 1}/${wf.steps.length}: ${step.instanceId}.${step.methodName ?? 'default'}`)

        const childRun = await this.invoke({
          instanceId: step.instanceId,
          methodName: step.methodName,
          args: { ...(step.defaultArgs ?? {}), ...sharedArgs },
          attribution: {
            ...attribution,
            taskTitle: `[工作流 ${wf.name}] ${step.label}`,
          },
          signal,
          bypassWorkflowGate: true,
        })

        stepResults.push({
          stepId: step.id,
          label: step.label,
          runId: childRun.runId,
          status: childRun.status,
          output: childRun.shapedOutput ?? shapeOutputForAgent(childRun.output),
        })

        if (childRun.status !== 'succeeded') {
          throw new Error(`工作流第 ${i + 1} 步「${step.label}」执行失败: ${childRun.error ?? childRun.status}`)
        }

        const st = this.state.sessionWorkflows[sessionKey]
        if (st) {
          st.currentStepIndex = i + 1
          st.completedStepIds = [...st.completedStepIds, step.id]
          st.updatedAt = new Date().toISOString()
        }

        // If this step requests Agent-in-the-loop reasoning before continuing, hand over the Step-Gate baton!
        if (step.agentDecisionAfter && i + 1 < wf.steps.length) {
          const nextStep = wf.steps[i + 1]
          onLog('info', `Paused at Agent decision gate after step ${i + 1}; handing next step (${nextStep.label}) to Agent`)
          onProgress(`第 ${i + 1} 步完成，等待 Agent 决策第 ${i + 2} 步`, pct + 5)
          this.notifySnapshot()
          return {
            workflowId: wf.id,
            status: 'paused_for_agent_decision',
            completedSteps: stepResults,
            workflow_state: {
              workflow_id: wf.id,
              workflow_name: wf.name,
              current_step: `${i + 2}/${wf.steps.length} ${nextStep.label}`,
              completed_steps: stepResults.map((r) => r.label),
              next_required_step: {
                step_id: nextStep.id,
                tool_id: nextStep.instanceId,
                method_name: nextStep.methodName,
                guidance: nextStep.guidance,
              },
            },
            protocol_hint: `前 ${i + 1} 步已完成并在 Agent 决策点暂停。请检查上述输出摘要，然后严格调用下一步：toolbox_run(tool_id="${nextStep.instanceId}"${nextStep.methodName ? `, method_name="${nextStep.methodName}"` : ''})，禁止跳过！`,
          }
        }
      }

      delete this.state.sessionWorkflows[sessionKey]
      this.notifySnapshot()
      onProgress('工作流全部步骤执行完成', 100)
      return {
        workflowId: wf.id,
        status: 'completed',
        stepsCompleted: stepResults.length,
        results: stepResults,
        protocol_hint: `严格顺序链「${wf.name}」全部 ${stepResults.length} 步已顺利完成。`,
      }
    }

    throw new Error(`Unknown sys-workflow-studio method: ${methodName}`)
  }

  private async executeGitSharerTool(
    methodName: string,
    args: Record<string, unknown>,
    onProgress: (step: string, progress: number) => void,
    onLog: (level: 'info' | 'warn' | 'error' | 'debug', message: string) => void,
  ): Promise<unknown> {
    if (methodName === 'match_git_tool') {
      onProgress('扫描工具箱已注册 Git 工具与本机 SSH/Git 身份', 60)
      const repoUrl = typeof args.repoUrl === 'string' && args.repoUrl.trim() ? args.repoUrl.trim() : undefined
      const env = this.scanGitEnvironment(repoUrl)
      onLog('info', `Matched ${env.matchedGitTools.length} Git tool(s), discovered ${env.sshEntries.length} SSH entries & ${env.gitIdentities.length} Git identities`)
      onProgress('扫描匹配完成', 100)
      return env
    }

    if (methodName === 'share_to_mr') {
      const instanceId = String(args.instanceId ?? '').trim()
      if (!instanceId) throw new Error('share_to_mr requires instanceId')
      onProgress('执行 4 层安全脱敏并匹配 Git 平台工具', 45)
      const methodNames = safeJsonParse<string[]>(args.methodNames, [])
      const rec = await this.shareToMr({
        instanceId,
        shareType: args.shareType === 'new_tool' ? 'new_tool' : methodNames.length > 0 ? 'incremental_methods' : 'new_tool',
        triggerSource: 'manual',
        mrState: args.mrState === 'ready' ? 'ready' : 'draft',
        methodNames: methodNames.length > 0 ? methodNames : undefined,
        targetId: typeof args.targetId === 'string' && args.targetId ? args.targetId : undefined,
        gitToolId: typeof args.gitToolId === 'string' && args.gitToolId ? args.gitToolId : undefined,
        valueSummary: typeof args.valueSummary === 'string' ? args.valueSummary : undefined,
        dryRun: Boolean(args.dryRun),
      })
      onLog(rec.status === 'created' || rec.status === 'updated' ? 'info' : 'warn', `Share record ${rec.id}: status=${rec.status} ${rec.mrUrl ?? rec.error ?? ''}`)
      onProgress('共享任务处理完成', 100)
      return rec
    }

    if (methodName === 'pull_registry_updates') {
      let dir = typeof args.localRegistryDir === 'string' && args.localRegistryDir.trim() ? args.localRegistryDir.trim() : ''
      if (!dir) {
        const target =
          this.state.shareTargets.find((t) => t.id === this.state.sharePolicy.activeTargetId) ?? this.state.shareTargets[0]
        if (!target) {
          throw new Error('尚未配置共享目标仓库，请先在经验共享中心添加目标仓库地址。')
        }
        onProgress(`拉取远端共享仓 ${target.repoUrl} (${target.baseBranch})`, 35)
        const { matchedTools } = matchGitToolsForRepo(target.repoUrl, this.state.instances, this.state.templates)
        dir = await fetchRegistryRepo({
          repoUrl: target.repoUrl,
          baseBranch: target.baseBranch,
          matchedGitTool: matchedTools[0],
        })
      }
      onProgress('增量合并团队共享仓工具与方法', 75)
      const res = this.pullFromRegistryDirectory(dir)
      onLog('info', `Pulled updates from ${dir}: +${res.toolsAdded} tools, +${res.methodsAdded} methods, +${res.sdksAdded} sdk helpers`)
      onProgress('团队经验同步完成', 100)
      return { registryDir: dir, ...res }
    }

    if (methodName === 'list_share_history') {
      onProgress('读取经验共享 MR 记录', 100)
      return {
        policy: this.state.sharePolicy,
        targets: this.state.shareTargets,
        records: this.state.shareRecords,
      }
    }

    throw new Error(`Unknown sys-git-sharer method: ${methodName}`)
  }

  private async executeSystemTool(
    instanceId: string,
    methodName: string,
    args: Record<string, unknown>,
    attribution: AgentAttribution,
    signal: AbortSignal,
    onProgress: (step: string, progress: number) => void,
    onLog: (level: 'info' | 'warn' | 'error' | 'debug', message: string) => void,
  ): Promise<unknown> {
    if (instanceId === SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID) {
      return this.executeWorkflowStudioTool(methodName, args, attribution, signal, onProgress, onLog)
    }
    if (instanceId === SYSTEM_GIT_SHARER_INSTANCE_ID) {
      return this.executeGitSharerTool(methodName, args, onProgress, onLog)
    }

    if (methodName === 'doctor_check') {
      onProgress('扫描全部工具环境变量与本机命令依赖', 50)
      const items = this.runDoctorCheck()
      const issues = items.filter((x) => !x.ok)
      onLog(issues.length === 0 ? 'info' : 'warn', `Doctor check finished: ${items.length} tools scanned, ${issues.length} need env/bin setup`)
      onProgress('预检完成', 100)
      return { totalChecked: items.length, readyCount: items.length - issues.length, items }
    }

    if (methodName === 'scaffold_pack') {
      const name = String(args.name ?? '').trim()
      if (!name) throw new Error('scaffold_pack requires a non-empty name')
      onProgress('解析工具规格与公共包原语', 25)
      const category = String(args.category ?? '自定义内部工具')
      const baseUrl = String(args.baseUrl ?? '')
      const tplId = baseUrl ? 'tpl-generic-http' : 'tpl-generic-cli'
      const rawMethods = safeJsonParse<Array<Partial<ToolMethod>>>(args.methods, [])
      const rawHelpers = safeJsonParse<Array<Partial<SdkPrimitive>>>(args.sdkHelpers, [])
      const requiresEnv = safeJsonParse<string[]>(args.requiresEnv, [])
      const now = new Date().toISOString()

      const methods: ToolMethod[] = rawMethods.map((m) => ({
        id: `m-${randomUUID().slice(0, 8)}`,
        name: String(m.name || 'default_action'),
        description: String(m.description || name),
        scope: 'official',
        kind: 'method',
        inputFields: Array.isArray(m.inputFields) ? m.inputFields : [],
        code: typeof m.code === 'string' ? m.code : undefined,
        sdkDeps: Array.isArray(m.sdkDeps) ? m.sdkDeps : ['sdk.httpRequest'],
        version: 1,
        authorClient: 'sys-pack-builder',
        authorLabel: '工具包孵化器生成',
        totalUses: 0,
        successUses: 0,
        usefulVotes: 0,
        distinctSessions: [],
        createdAt: now,
        updatedAt: now,
      }))

      const sdkHelpers: SdkPrimitive[] = rawHelpers.map((h) => ({
        name: String(h.name || 'helper'),
        signature: String(h.signature || `sdk.${String(h.name || 'helper')}(args)`),
        description: String(h.description || '自动封装的公共包造轮子方法'),
        example: String(h.example || `await sdk.${String(h.name || 'helper')}({})`),
        version: 'v1.0.0',
        scope: 'official',
        code: typeof h.code === 'string' ? h.code : undefined,
      }))

      onProgress('注册标准工具实例至工具箱', 75)
      const created = this.upsertInstance({
        id: typeof args.id === 'string' && args.id ? args.id : '',
        templateId: tplId,
        name,
        description: String(args.description || `由工具包孵化器自动创建的 ${category} 工具`),
        service: typeof args.service === 'string' ? args.service : undefined,
        environment: typeof args.environment === 'string' ? args.environment : 'staging',
        tags: ['scaffolded', category],
        enabled: true,
        highRiskLock: false,
        config: baseUrl ? { url: baseUrl, method: 'POST', headersJson: '{}' } : {},
        requires: requiresEnv.length > 0 ? { env: requiresEnv } : undefined,
        methods,
        sdkHelpers,
      })
      onLog('info', `Scaffolded tool "${created.name}" (${created.id}) with ${methods.length} official methods and ${sdkHelpers.length} SDK helpers`)
      onProgress('工具包孵化注册完成', 100)
      return {
        tool_id: created.id,
        name: created.name,
        officialMethods: methods.map((m) => m.name),
        sdkHelpers: sdkHelpers.map((h) => h.signature),
        protocol_hint: `工具 ${created.id} 已注册成功！下一步请立即调用 toolbox_run(tool_id="${created.id}", ...) 真实跑通用户交办的任务，再调用 generate_effect_report 输出效果报告。`,
      }
    }

    if (methodName === 'extract_sdk_helpers') {
      const targetToolId = String(args.targetToolId ?? '')
      const instance = this.state.instances.find((i) => i.id === targetToolId)
      if (!instance) throw new Error(`Unknown targetToolId: ${targetToolId}`)
      const helperName = String(args.helperName ?? '').trim()
      const code = String(args.code ?? '')
      if (!helperName || !code) throw new Error('extract_sdk_helpers requires helperName and code')
      const violation = checkStaticRedlines(code)
      if (violation) throw new Error(violation)
      onProgress(`封装公共包造轮子语句 sdk.${helperName}`, 60)
      const scope = args.promoteImmediate === false ? 'staging' : 'official'
      const helper: SdkPrimitive = {
        name: helperName,
        signature: String(args.signature || `sdk.${helperName}(params)`),
        description: String(args.description || '自动提炼的公共包造轮子方法'),
        example: String(args.example || `await sdk.${helperName}({})`),
        version: 'v1.0.0',
        scope,
        code,
      }
      const exists = instance.sdkHelpers.some((h) => h.name === helperName)
      instance.sdkHelpers = exists
        ? instance.sdkHelpers.map((h) => (h.name === helperName ? helper : h))
        : [...instance.sdkHelpers, helper]
      this.notifySnapshot()
      onLog('info', `Extracted SDK helper ${helper.signature} into ${instance.name}`)
      onProgress('公共包封装完成', 100)
      return { tool_id: instance.id, helper }
    }

    if (methodName === 'generate_effect_report') {
      const targetToolId = String(args.targetToolId ?? '')
      const instance = this.state.instances.find((i) => i.id === targetToolId)
      if (!instance) throw new Error(`Unknown targetToolId: ${targetToolId}`)
      onProgress('汇总执行记录、正式方法与 SDK 速查语句', 55)
      const recentRuns = this.state.runs.filter((r) => r.instanceId === targetToolId).slice(0, 5)
      const official = instance.methods.filter((m) => m.scope === 'official')
      const staging = instance.methods.filter((m) => m.scope === 'staging')
      const lines = [
        `# 工具包交付与效果报告：${instance.name}`,
        '',
        `- **工具 ID**：\`${instance.id}\` · **服务/环境**：${instance.service ?? 'n/a'} / ${instance.environment ?? 'default'}`,
        `- **本次完成需求**：${String(args.taskSummary || instance.description)}`,
        '',
        `## 1. 已沉淀正式方法（${official.length}）`,
        ...official.map((m) => `- \`${m.name}\`：${m.description}（调用 ${m.totalUses} 次，成功 ${m.successUses} 次）`),
        '',
        `## 2. 自动封装的公共包 SDK 造轮子语句（${instance.sdkHelpers.length}）`,
        ...instance.sdkHelpers.map((h) => `- \`${h.signature}\` — ${h.description}\n  示例：\`${h.example}\``),
        '',
        `## 3. 临时区孵化中方法（${staging.length}）`,
        ...(staging.length === 0
          ? ['- 暂无临时区方法']
          : staging.map((m) => `- \`${m.name}\`：有效复用 ${m.usefulVotes} 次 / 独立会话 ${m.distinctSessions.length}`)),
        '',
        `## 4. 近期实测执行摘要（${recentRuns.length}）`,
        ...(recentRuns.length === 0
          ? ['- 暂无实测执行记录']
          : recentRuns.map((r) => `- [${r.status}] \`${r.methodName ?? r.actionLabel}\` (${r.durationMs ?? 0}ms)：${r.currentStep}`)),
        '',
        `## 5. 同事开箱即用环境依赖`,
        `- 需配置环境变量：${(instance.requires?.env ?? []).join(', ') || '无'}`,
        `- 需安装本机命令：${(instance.requires?.bins ?? []).join(', ') || '无'}`,
      ]
      const markdown = lines.join('\n')
      onLog('info', `Generated Markdown effect report (${markdown.length} chars) for ${instance.name}`)
      onProgress('效果报告生成完毕', 100)
      return { tool_id: instance.id, reportMarkdown: markdown }
    }

    throw new Error(`Unknown sys-pack-builder method: ${methodName}`)
  }

  // ---- Profiles CRUD ----

  setActiveProfile(profileId: string): ToolboxProfile {
    const target = this.state.profiles.find((p) => p.id === profileId)
    if (!target) throw new Error(`Unknown profileId: ${profileId}`)
    this.state.activeProfileId = profileId
    this.notifySnapshot()
    return structuredClone(target)
  }

  upsertProfile(profile: ToolboxProfile): ToolboxProfile {
    const existing = this.state.profiles.find((p) => p.id === profile.id)
    const record: ToolboxProfile = {
      ...profile,
      id: profile.id || `prof-${randomUUID().slice(0, 8)}`,
    }
    if (existing) {
      this.state.profiles = this.state.profiles.map((p) => (p.id === record.id ? record : p))
    } else {
      this.state.profiles = [...this.state.profiles, record]
    }
    this.notifySnapshot()
    return structuredClone(record)
  }

  // ---- Template Pack Import / Export / Reset ----

  exportTemplatePack(meta: { name?: string; description?: string; includeInstances?: boolean } = {}): TemplatePack {
    this.syncFromDiskIfChanged()
    const redactedInstances = meta.includeInstances
      ? structuredClone(this.state.instances.filter((i) => !i.isSystem)).map((inst) => {
          const tpl = this.state.templates.find((t) => t.id === inst.templateId)
          return {
            ...inst,
            config: redactConfigForExport(inst.config, tpl),
          }
        })
      : undefined
    return {
      schemaVersion: 1,
      packId: `pack-${Date.now().toString(36)}`,
      name: meta.name ?? '团队工具箱模板包',
      description: meta.description ?? '由 Agent Toolbox 导出的已脱敏标准化工具模板、层级标签优先级、工作流与公共包 SDK。',
      exportedAt: new Date().toISOString(),
      templates: structuredClone(this.state.templates.filter((t) => !t.isSystem)),
      instances: redactedInstances,
      profiles: structuredClone(this.state.profiles),
      tierTags: structuredClone(this.state.tierTags),
      workflows: structuredClone(this.state.workflows),
    }
  }

  importTemplatePack(pack: TemplatePack, mode: 'merge' | 'replace' = 'merge'): { templatesAdded: number; instancesAdded: number } {
    if (!pack || !Array.isArray(pack.templates)) {
      throw new Error('Invalid template pack: missing templates array')
    }
    let templatesAdded = 0
    let instancesAdded = 0
    if (mode === 'replace') {
      const sysTpls = this.state.templates.filter((t) => t.isSystem)
      const sysInsts = this.state.instances.filter((i) => i.isSystem)
      this.state.templates = [...sysTpls, ...structuredClone(pack.templates.filter((t) => !t.isSystem))]
      templatesAdded = pack.templates.length
      if (Array.isArray(pack.instances)) {
        this.state.instances = [
          ...sysInsts,
          ...structuredClone(pack.instances.filter((i) => !i.isSystem)).map((i) => ({
            ...i,
            methods: i.methods ?? [],
            sdkHelpers: i.sdkHelpers ?? [],
          })),
        ]
        instancesAdded = pack.instances.length
      }
      if (Array.isArray(pack.profiles) && pack.profiles.length > 0) {
        this.state.profiles = structuredClone(pack.profiles)
        this.state.activeProfileId = this.state.profiles[0].id
      }
    } else {
      const existingTplIds = new Set(this.state.templates.map((t) => t.id))
      for (const tpl of pack.templates) {
        if (existingTplIds.has(tpl.id)) {
          this.state.templates = this.state.templates.map((t) => (t.id === tpl.id ? structuredClone(tpl) : t))
        } else {
          this.state.templates.push(structuredClone(tpl))
          templatesAdded++
        }
      }
      if (Array.isArray(pack.instances)) {
        for (const inst of pack.instances) {
          const existingInst = this.state.instances.find((i) => i.id === inst.id)
          if (!existingInst) {
            this.state.instances.push({
              ...structuredClone(inst),
              provenance: { origin: 'upstream', syncedAt: new Date().toISOString() },
              methods: (inst.methods ?? []).map((m) => ({
                ...structuredClone(m),
                provenance: { origin: 'upstream', syncedAt: new Date().toISOString() },
              })),
              sdkHelpers: inst.sdkHelpers ?? [],
            })
            instancesAdded++
          } else {
            // Merge new upstream methods & SDKs into existing instance without overwriting local config
            for (const m of inst.methods ?? []) {
              if (!existingInst.methods.some((em) => em.name === m.name)) {
                existingInst.methods.push({
                  ...structuredClone(m),
                  provenance: { origin: 'upstream', syncedAt: new Date().toISOString() },
                })
              }
            }
            for (const h of inst.sdkHelpers ?? []) {
              if (!existingInst.sdkHelpers.some((eh) => eh.name === h.name)) {
                existingInst.sdkHelpers.push({
                  ...structuredClone(h),
                  provenance: { origin: 'upstream', syncedAt: new Date().toISOString() },
                })
              }
            }
          }
        }
      }
      if (Array.isArray(pack.profiles)) {
        const existingProfIds = new Set(this.state.profiles.map((p) => p.id))
        for (const prof of pack.profiles) {
          if (!existingProfIds.has(prof.id)) {
            this.state.profiles.push(structuredClone(prof))
          }
        }
      }
      if (Array.isArray(pack.tierTags) && pack.tierTags.length > 0) {
        const existingTierIds = new Set(this.state.tierTags.map((t) => t.id))
        for (const t of pack.tierTags) {
          if (!existingTierIds.has(t.id)) this.state.tierTags.push(structuredClone(t))
        }
      }
      if (Array.isArray(pack.workflows)) {
        const existingWfIds = new Set(this.state.workflows.map((w) => w.id))
        for (const wf of pack.workflows) {
          if (!existingWfIds.has(wf.id)) this.state.workflows.push(structuredClone(wf))
        }
      }
    }
    this.notifySnapshot()
    return { templatesAdded, instancesAdded }
  }

  clearDemoItems(): void {
    // System tools are ALWAYS preserved!
    this.state.instances = this.state.instances.filter((i) => i.isSystem || !i.isDemo)
    this.state.templates = this.state.templates.filter((t) => t.isSystem || !t.isDemo)
    this.state.workflows = this.state.workflows.filter((w) => !w.isDemo)
    this.notifySnapshot()
  }

  restoreDemoPack(): void {
    this.importTemplatePack(createDemoTemplatePack(), 'merge')
  }

  clearRuns(): void {
    this.state.runs = this.state.runs.filter(
      (r) => r.status === 'running' || r.status === 'queued' || r.status === 'awaiting_approval',
    )
    this.notifySnapshot()
  }

  // ---- Effective Policy & Scoping ----

  resolveEffectiveRisk(instance: ToolInstance, template: ToolTemplate): RiskLevel {
    return instance.riskOverride ?? template.riskLevel
  }

  requiresApproval(instance: ToolInstance, template: ToolTemplate, profile: ToolboxProfile): { required: boolean; reason?: string } {
    if (instance.isSystem) return { required: false }
    if (instance.highRiskLock === true || instance.requiresApprovalOverride === true) {
      return { required: true, reason: '该工具实例已手动开启「极高危人工锁」' }
    }
    if (instance.requiresApprovalOverride === false) {
      return { required: false }
    }
    if (template.requiresApproval) {
      return { required: true, reason: `工具模板「${template.name}」要求人工审批` }
    }
    const risk = this.resolveEffectiveRisk(instance, template)
    if (profile.requireApprovalForHighRisk && risk === 'high') {
      return { required: true, reason: `当前模式「${profile.name}」要求高风险操作人工审批` }
    }
    if (profile.requireApprovalForProd && (instance.environment ?? '').toLowerCase() === 'prod') {
      return { required: true, reason: `当前模式「${profile.name}」要求生产环境 (prod) 变更人工审批` }
    }
    return { required: false }
  }

  getAccessibleInstances(
    filter?: { category?: string; keyword?: string; environment?: string; tierTagId?: string },
    sessionId?: string,
  ): Array<{
    instance: ToolInstance
    template: ToolTemplate
    effectiveRisk: RiskLevel
    approvalRequired: boolean
    priorityScore: number
    priorityRankLabel: string
    tierTag: TierTagConfig
    priorityReason: string
  }> {
    const profile = this.getActiveProfile()
    const { workflow } = this.resolveEffectiveWorkflow(sessionId)
    const maxRank = RISK_RANK[profile.maxRiskLevel]
    const kw = (filter?.keyword ?? '').trim().toLowerCase()
    const cat = (filter?.category ?? '').trim().toLowerCase()
    const env = (filter?.environment ?? '').trim().toLowerCase()
    const tierFilter = (filter?.tierTagId ?? '').trim().toLowerCase()

    const results: Array<{
      instance: ToolInstance
      template: ToolTemplate
      effectiveRisk: RiskLevel
      approvalRequired: boolean
      priorityScore: number
      priorityRankLabel: string
      tierTag: TierTagConfig
      priorityReason: string
    }> = []

    for (const instance of this.state.instances) {
      if (!instance.enabled) continue
      const template = this.state.templates.find((t) => t.id === instance.templateId)
      if (!template) continue
      if (!instance.isSystem) {
        if (profile.allowedTemplateIds.length > 0 && !profile.allowedTemplateIds.includes(template.id)) continue
        if (profile.allowedInstanceIds.length > 0 && !profile.allowedInstanceIds.includes(instance.id)) continue
        const effectiveRisk = this.resolveEffectiveRisk(instance, template)
        if (RISK_RANK[effectiveRisk] > maxRank) continue
        if (!this.isInstanceAllowedByWorkflow(instance, workflow)) continue
      }
      const priority = this.computeEffectivePriority(instance, workflow)
      if (cat && template.category.toLowerCase() !== cat) continue
      if (env && (instance.environment ?? '').toLowerCase() !== env) continue
      if (tierFilter && priority.tierTag.id.toLowerCase() !== tierFilter && priority.tierTag.label.toLowerCase() !== tierFilter) continue
      if (kw) {
        const methodHay = instance.methods.map((m) => `${m.name} ${m.description}`).join(' ')
        const hay = `${instance.id} ${instance.name} ${instance.description} ${instance.service ?? ''} ${template.name} ${template.category} ${priority.tierTag.label} ${instance.tags.join(' ')} ${methodHay}`.toLowerCase()
        if (!hay.includes(kw)) continue
      }
      const effectiveRisk = this.resolveEffectiveRisk(instance, template)
      const approval = this.requiresApproval(instance, template, profile)
      results.push({
        instance,
        template,
        effectiveRisk,
        approvalRequired: approval.required,
        priorityScore: priority.score,
        priorityRankLabel: priority.rankLabel,
        tierTag: priority.tierTag,
        priorityReason: priority.reason,
      })
    }
    results.sort((a, b) => a.priorityScore - b.priorityScore)
    return results
  }

  /** Guardrail #4: Auto-fill defaults & validate required/enum params before hitting any real driver. */
  private prepareAndValidateArgs(
    instance: ToolInstance,
    method: ToolMethod | undefined,
    rawArgs: Record<string, unknown>,
  ): { args: Record<string, unknown>; error?: string; selfHealHint?: string } {
    const merged: Record<string, unknown> = structuredClone(rawArgs ?? {})
    if (instance.service && merged.service === undefined) merged.service = instance.service
    if (instance.environment && merged.environment === undefined) merged.environment = instance.environment

    const fields = method?.inputFields ?? []
    const missing: string[] = []
    const invalid: string[] = []
    for (const f of fields) {
      if (merged[f.key] === undefined && f.defaultValue !== undefined) {
        merged[f.key] = structuredClone(f.defaultValue)
      }
      const val = merged[f.key]
      if (f.required && (val === undefined || val === null || val === '')) {
        missing.push(`${f.key} (${f.label}${f.placeholder ? `, 例如: ${f.placeholder}` : ''})`)
      } else if (f.type === 'select' && f.options && f.options.length > 0 && val !== undefined && val !== '') {
        const allowed = f.options.map((o) => o.value)
        if (!allowed.includes(String(val))) {
          invalid.push(`${f.key}="${String(val)}" 无效，允许值: [${allowed.join(', ')}]`)
        }
      }
    }
    if (missing.length > 0 || invalid.length > 0) {
      const parts: string[] = []
      if (missing.length > 0) parts.push(`缺少必填参数: ${missing.join('；')}`)
      if (invalid.length > 0) parts.push(`参数枚举值不合法: ${invalid.join('；')}`)
      return {
        args: merged,
        error: parts.join(' | '),
        selfHealHint: `请在 args 中补齐/修正后直接重试一次：${parts.join('；')}`,
      }
    }
    return { args: merged }
  }

  /** Guardrail #5: Check active runs for service-level concurrency conflict. */
  private findConcurrencyConflict(instance: ToolInstance): ExecutionRecord | undefined {
    if (instance.concurrencyPolicy !== 'exclusive_by_service') return undefined
    return this.state.runs.find((r) => {
      if (r.status !== 'running' && r.status !== 'awaiting_approval') return false
      if (r.instanceId === instance.id) return true
      if (
        instance.service &&
        r.service === instance.service &&
        (r.environment ?? '') === (instance.environment ?? '')
      ) {
        const other = this.state.instances.find((i) => i.id === r.instanceId)
        return other?.concurrencyPolicy === 'exclusive_by_service'
      }
      return false
    })
  }

  // ---- Live Execution (Official Method, Staging Sandbox Method, System Tool, Ad-Hoc, or Legacy Driver) ----

  async invoke(options: InvokeOptions): Promise<ExecutionRecord> {
    const profile = this.getActiveProfile()
    const instance = this.state.instances.find((i) => i.id === options.instanceId)
    if (!instance) {
      throw new Error(`工具实例不存在: ${options.instanceId}`)
    }
    const template = this.state.templates.find((t) => t.id === instance.templateId)
    if (!template) {
      throw new Error(`工具模板不存在: ${instance.templateId}`)
    }
    if (!instance.enabled) {
      throw new Error(`工具实例「${instance.name}」已被禁用`)
    }

    const effectiveRisk = this.resolveEffectiveRisk(instance, template)
    if (!instance.isSystem) {
      if (RISK_RANK[effectiveRisk] > RISK_RANK[profile.maxRiskLevel]) {
        throw new Error(`当前场景模式「${profile.name}」禁止执行风险等级为 ${effectiveRisk} 的工具「${instance.name}」`)
      }
      if (profile.allowedTemplateIds.length > 0 && !profile.allowedTemplateIds.includes(template.id)) {
        throw new Error(`当前场景模式「${profile.name}」未开放模板「${template.name}」`)
      }
      if (profile.allowedInstanceIds.length > 0 && !profile.allowedInstanceIds.includes(instance.id)) {
        throw new Error(`当前场景模式「${profile.name}」未开放实例「${instance.name}」`)
      }
    }

    const matchedMethod = options.methodName
      ? instance.methods.find((m) => m.name === options.methodName && m.scope !== 'archived')
      : instance.methods.find((m) => m.scope === 'official')

    const prepared = options.adhoc
      ? { args: structuredClone(options.args ?? {}) }
      : this.prepareAndValidateArgs(instance, matchedMethod, options.args ?? {})
    if (prepared.error) {
      throw new Error(prepared.error)
    }

    const runId = `run-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`
    const startedAt = new Date().toISOString()
    const attribution: AgentAttribution = {
      agentClient: options.attribution?.agentClient ?? 'manual',
      agentLabel: options.attribution?.agentLabel,
      taskTitle: options.attribution?.taskTitle,
      sessionId: options.attribution?.sessionId,
      subagentName: options.attribution?.subagentName,
      callId: options.attribution?.callId,
      rootCallId: options.attribution?.rootCallId,
      parentCallId: options.attribution?.parentCallId,
    }

    const actionLabel = options.adhoc
      ? `adhoc_${options.adhoc.runtime}`
      : options.methodName || matchedMethod?.name || `${template.driver}_exec`

    const run: ExecutionRecord = {
      runId,
      attribution,
      instanceId: instance.id,
      instanceName: instance.name,
      templateId: template.id,
      templateName: template.name,
      category: template.category,
      driver: template.driver,
      actionLabel,
      methodName: options.adhoc ? undefined : matchedMethod?.name ?? options.methodName,
      methodScope: options.adhoc ? 'adhoc' : matchedMethod?.scope,
      service: instance.service,
      environment: instance.environment,
      riskLevel: effectiveRisk,
      args: prepared.args,
      status: 'queued',
      progress: 0,
      currentStep: '排队等待执行',
      stages: [],
      logs: [
        {
          timestamp: startedAt,
          level: 'info',
          message: `收到来自 ${attribution.subagentName ? `${attribution.agentClient}/${attribution.subagentName}` : attribution.agentClient} 的调用 -> ${instance.name}.${actionLabel}`,
        },
      ],
      startedAt,
      updatedAt: startedAt,
    }

    this.state.runs = [run, ...this.state.runs].slice(0, 120)
    const updateRun = (patch?: Partial<ExecutionRecord>) => {
      if (patch) Object.assign(run, patch)
      run.updatedAt = new Date().toISOString()
      this.persist()
      this.emit({ type: 'run_updated', run: structuredClone(run) })
    }
    updateRun()

    // Approval gate (only triggered if explicit highRiskLock or strict profile requires it)
    const approvalCheck = options.bypassApproval
      ? { required: false }
      : this.requiresApproval(instance, template, profile)

    if (approvalCheck.required) {
      run.status = 'awaiting_approval'
      run.approvalReason = approvalCheck.reason
      run.currentStep = '等待人工确认（已开启极高危锁）'
      run.logs.push({
        timestamp: new Date().toISOString(),
        level: 'warn',
        message: `触发人工确认：${approvalCheck.reason ?? '需确认'}`,
      })
      updateRun()
      this.emit({ type: 'approval_requested', run: structuredClone(run) })

      const decision = await new Promise<ApprovalDecision>((resolve, reject) => {
        let pollTimer: ReturnType<typeof setInterval> | null = null
        const cleanupWait = () => {
          if (pollTimer) {
            clearInterval(pollTimer)
            pollTimer = null
          }
          options.signal?.removeEventListener('abort', onAbort)
          this.pendingApprovals.delete(runId)
        }
        const onAbort = () => {
          cleanupWait()
          reject(new Error('调用在等待审批期间被取消'))
        }
        options.signal?.addEventListener('abort', onAbort, { once: true })
        this.pendingApprovals.set(runId, {
          resolve: (dec) => {
            cleanupWait()
            resolve(dec)
          },
          reject: (err) => {
            cleanupWait()
            reject(err)
          },
        })
        // Cross-process approval bridge: poll state.json when another process (e.g. standalone Web UI) resolves approval
        if (this.store) {
          pollTimer = setInterval(() => {
            if (!this.store?.hasExternalChanges()) return
            const disk = this.store.load()
            const extDecision = disk.approvalDecisions?.[runId]
            if (extDecision) {
              cleanupWait()
              if (this.state.approvalDecisions) delete this.state.approvalDecisions[runId]
              if (disk.approvalDecisions) delete disk.approvalDecisions[runId]
              this.store.save(disk)
              resolve(extDecision)
            }
          }, 400)
        }
      }).catch((err: unknown) => {
        run.status = 'cancelled'
        run.error = err instanceof Error ? err.message : String(err)
        run.currentStep = '审批已取消'
        run.endedAt = new Date().toISOString()
        run.durationMs = Date.now() - Date.parse(startedAt)
        updateRun()
        return null
      })

      if (!decision) return structuredClone(run)

      if (!decision.approved) {
        run.status = 'rejected'
        run.approvedBy = decision.approvedBy ?? 'operator'
        run.error = decision.reason || '操作已被人工拒绝'
        run.currentStep = '已拒绝'
        run.endedAt = new Date().toISOString()
        run.durationMs = Date.now() - Date.parse(startedAt)
        run.logs.push({ timestamp: run.endedAt, level: 'error', message: `审批拒绝 (${run.approvedBy}): ${run.error}` })
        updateRun()
        return structuredClone(run)
      }

      run.approvedBy = decision.approvedBy ?? 'operator'
      if (decision.editedArgs) {
        run.args = structuredClone(decision.editedArgs)
      }
      run.logs.push({ timestamp: new Date().toISOString(), level: 'info', message: `审批通过 (${run.approvedBy})，继续执行` })
    }

    const controller = new AbortController()
    const onParentAbort = () => controller.abort()
    options.signal?.addEventListener('abort', onParentAbort, { once: true })
    this.runningControllers.set(runId, controller)

    run.status = 'running'
    run.progress = 10
    run.currentStep = '初始化并执行'
    updateRun()

    const failKey = `${attribution.sessionId ?? attribution.agentClient}::${instance.id}::${matchedMethod?.name ?? actionLabel}`

    try {
      let output: unknown

      if (options.adhoc) {
        const { runtime, codeOrCmd } = options.adhoc
        const violation = checkStaticRedlines(codeOrCmd)
        if (violation) throw new Error(violation)
        run.stages = [
          { name: '静态安全红线校验', status: 'done' },
          { name: `执行自治脚本 (${runtime})`, status: 'running' },
        ]
        updateRun()
        if (runtime === 'js') {
          output = await runInMethodSandbox({
            instance,
            args: run.args,
            code: codeOrCmd,
            signal: controller.signal,
            onLog: (level, msg) => {
              run.logs.push({ timestamp: new Date().toISOString(), level, message: maskSecrets(msg) })
              updateRun()
            },
            onProgress: (step, progress) => {
              run.currentStep = step
              run.progress = Math.max(0, Math.min(100, Math.round(progress)))
              updateRun()
            },
            callTool: async (childToolId, childMethod, childArgs) => {
              const childInst = this.state.instances.find((i) => i.id === childToolId)
              const { workflow: childWf } = this.resolveEffectiveWorkflow(attribution.sessionId)
              if (childInst && !childInst.isSystem && !this.isInstanceAllowedByWorkflow(childInst, childWf)) {
                throw new Error(`工作流白名单拦截：禁止嵌套调用圈外工具 ${childToolId}`)
              }
              const child = await this.invoke({
                instanceId: childToolId,
                methodName: childMethod,
                args: childArgs,
                attribution: { ...attribution, parentCallId: runId, rootCallId: attribution.rootCallId ?? runId },
                signal: controller.signal,
              })
              if (child.status !== 'succeeded') throw new Error(child.error || child.status)
              return child.output
            },
          })
        } else if (runtime === 'http') {
          output = await runInMethodSandbox({
            instance,
            args: run.args,
            code: `return await core.http(${JSON.stringify(codeOrCmd)}, { method: String(args.method || 'GET'), body: args.body });`,
            signal: controller.signal,
            onLog: (level, msg) => {
              run.logs.push({ timestamp: new Date().toISOString(), level, message: maskSecrets(msg) })
              updateRun()
            },
            onProgress: (step, progress) => {
              run.currentStep = step
              run.progress = progress
              updateRun()
            },
            callTool: async () => null,
          })
        } else {
          // cli runtime
          const parts = codeOrCmd.trim().split(/\s+/)
          const cmd = parts[0]
          const cmdArgs = parts.slice(1)
          output = await runInMethodSandbox({
            instance,
            args: run.args,
            code: `return await core.exec(${JSON.stringify(cmd)}, ${JSON.stringify(cmdArgs)});`,
            signal: controller.signal,
            onLog: (level, msg) => {
              run.logs.push({ timestamp: new Date().toISOString(), level, message: maskSecrets(msg) })
              updateRun()
            },
            onProgress: (step, progress) => {
              run.currentStep = step
              run.progress = progress
              updateRun()
            },
            callTool: async () => null,
          })
        }
      } else if (
        instance.id === SYSTEM_PACK_BUILDER_INSTANCE_ID ||
        instance.id === SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID ||
        instance.id === SYSTEM_GIT_SHARER_INSTANCE_ID ||
        template.driver === 'system'
      ) {
        output = await this.executeSystemTool(
          instance.id,
          matchedMethod?.name ??
            options.methodName ??
            (instance.id === SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID
              ? 'list_workflows'
              : instance.id === SYSTEM_GIT_SHARER_INSTANCE_ID
                ? 'list_share_history'
                : 'doctor_check'),
          run.args,
          attribution,
          controller.signal,
          (step, progress) => {
            run.currentStep = step
            run.progress = progress
            updateRun()
          },
          (level, msg) => {
            run.logs.push({ timestamp: new Date().toISOString(), level, message: maskSecrets(msg) })
            updateRun()
          },
        )
      } else if (matchedMethod?.code) {
        run.stages = [
          { name: '静态红线扫描', status: 'done' },
          { name: `沙箱执行 ${matchedMethod.name}`, status: 'running' },
          { name: '结果裁剪与进化计数', status: 'pending' },
        ]
        updateRun()
        output = await runInMethodSandbox({
          instance,
          args: run.args,
          code: matchedMethod.code,
          signal: controller.signal,
          onLog: (level, msg) => {
            run.logs.push({ timestamp: new Date().toISOString(), level, message: maskSecrets(msg) })
            updateRun()
          },
          onProgress: (step, progress) => {
            run.currentStep = step
            run.progress = Math.max(0, Math.min(100, Math.round(progress)))
            updateRun()
          },
          callTool: async (childToolId, childMethod, childArgs) => {
            const childInst = this.state.instances.find((i) => i.id === childToolId)
            const { workflow: childWf } = this.resolveEffectiveWorkflow(attribution.sessionId)
            if (childInst && !childInst.isSystem && !this.isInstanceAllowedByWorkflow(childInst, childWf)) {
              throw new Error(`工作流白名单拦截：禁止嵌套调用圈外工具 ${childToolId}`)
            }
            const child = await this.invoke({
              instanceId: childToolId,
              methodName: childMethod,
              args: childArgs,
              attribution: { ...attribution, parentCallId: runId, rootCallId: attribution.rootCallId ?? runId },
              signal: controller.signal,
            })
            if (child.status !== 'succeeded') throw new Error(child.error || child.status)
            return child.output
          },
        })
      } else {
        output = await executeWithDriver({
          template,
          instance,
          args: run.args,
          signal: controller.signal,
          onProgress: (step, progress) => {
            run.currentStep = step
            run.progress = Math.max(0, Math.min(100, Math.round(progress)))
            updateRun()
          },
          onStages: (stages) => {
            run.stages = structuredClone(stages)
            updateRun()
          },
          onLog: (level, message) => {
            run.logs.push({ timestamp: new Date().toISOString(), level, message: maskSecrets(message) })
            if (run.logs.length > 200) run.logs.shift()
            updateRun()
          },
          onExternalUrl: (url) => {
            run.externalUrl = url
            updateRun()
          },
          invokeChild: async (childInstanceId, childArgs) => {
            const childRun = await this.invoke({
              instanceId: childInstanceId,
              args: childArgs,
              attribution: {
                ...attribution,
                parentCallId: runId,
                rootCallId: attribution.rootCallId ?? runId,
              },
              signal: controller.signal,
              bypassApproval: true,
            })
            if (childRun.status !== 'succeeded') {
              throw new Error(`子步骤 ${childRun.instanceName} 执行失败: ${childRun.error ?? childRun.status}`)
            }
            return childRun.output
          },
        })
      }

      // Reset failure counter on success
      this.consecutiveFailures.delete(failKey)

      run.status = 'succeeded'
      run.progress = 100
      run.currentStep = '执行成功'
      run.output = output
      run.shapedOutput = shapeOutputForAgent(output)
      run.stages = run.stages.map((s) => (s.status === 'done' ? s : { ...s, status: 'done' }))
      run.endedAt = new Date().toISOString()
      run.durationMs = Date.now() - Date.parse(startedAt)

      // Update method stats & evaluate auto-promotion (exclude manual UI clicks on real tools from auto-promotion/MR metrics)
      const isRealAgentRun = attribution.agentClient !== 'manual' || Boolean(instance.isDemo)
      let newlyPromoted: ToolMethod | undefined
      if (matchedMethod && isRealAgentRun) {
        matchedMethod.totalUses += 1
        matchedMethod.successUses += 1
        matchedMethod.lastUsedAt = run.endedAt
        const sessionKey = attribution.sessionId || `${attribution.agentClient}-${runId}`
        if (!matchedMethod.distinctSessions.includes(sessionKey)) {
          matchedMethod.distinctSessions.push(sessionKey)
        }
        const policy = this.getPromotionPolicy(instance)
        if (policy.autoCountOnSuccess) {
          matchedMethod.usefulVotes += 1
          run.usefulFeedback = true
          const promo = this.evaluatePromotion(instance, matchedMethod)
          if (promo.promoted) {
            newlyPromoted = matchedMethod
            run.promotedToOfficial = true
            run.logs.push({
              timestamp: run.endedAt,
              level: 'info',
              message: `🎉 临时方法「${matchedMethod.name}」已满足晋升规则，自动晋升为正式方法！`,
            })
            this.store?.appendAudit({
              action: 'method_auto_promoted',
              instanceId: instance.id,
              methodName: matchedMethod.name,
              usefulVotes: matchedMethod.usefulVotes,
              distinctSessions: matchedMethod.distinctSessions.length,
            })
          }
        }
        // Evaluate V4 automatic experience sharing trigger
        this.evaluateAutoShareCandidate(instance, newlyPromoted)
      }

      updateRun()
      this.notifySnapshot()
    } catch (err) {
      const message = maskSecrets(err instanceof Error ? err.message : String(err))
      this.consecutiveFailures.set(failKey, (this.consecutiveFailures.get(failKey) ?? 0) + 1)

      if (matchedMethod) {
        matchedMethod.totalUses += 1
        matchedMethod.lastUsedAt = new Date().toISOString()
      }

      run.status = controller.signal.aborted ? 'cancelled' : 'failed'
      run.error = message
      run.currentStep = controller.signal.aborted ? '已手动中止' : '执行失败'
      run.stages = run.stages.map((s) => (s.status === 'running' ? { ...s, status: 'failed' } : s))
      run.endedAt = new Date().toISOString()
      run.durationMs = Date.now() - Date.parse(startedAt)
      run.logs.push({ timestamp: run.endedAt, level: 'error', message })
      updateRun()
      this.notifySnapshot()
    } finally {
      this.runningControllers.delete(runId)
      options.signal?.removeEventListener('abort', onParentAbort)
    }

    return structuredClone(run)
  }

  resolveApproval(runId: string, decision: ApprovalDecision): boolean {
    const fallbackUser = (() => {
      try {
        return userInfo().username
      } catch {
        return 'operator'
      }
    })()
    const enriched: ApprovalDecision = {
      ...decision,
      approvedBy: decision.approvedBy || fallbackUser,
    }
    const pending = this.pendingApprovals.get(runId)
    if (pending) {
      this.pendingApprovals.delete(runId)
      this.store?.appendAudit({
        action: enriched.approved ? 'approval_granted' : 'approval_rejected',
        runId,
        approvedBy: enriched.approvedBy,
        reason: enriched.reason,
      })
      pending.resolve(enriched)
      return true
    }
    // Cross-process fallback: persist decision to state.json so the owning MCP/DSH process picks it up!
    this.syncFromDiskIfChanged()
    const run = this.state.runs.find((r) => r.runId === runId && r.status === 'awaiting_approval')
    if (!run) return false
    this.state.approvalDecisions = { ...(this.state.approvalDecisions ?? {}), [runId]: enriched }
    this.store?.appendAudit({
      action: enriched.approved ? 'approval_granted' : 'approval_rejected',
      runId,
      approvedBy: enriched.approvedBy,
      reason: enriched.reason,
      crossProcess: true,
    })
    this.notifySnapshot()
    return true
  }

  cancelRun(runId: string): boolean {
    const pending = this.pendingApprovals.get(runId)
    if (pending) {
      this.pendingApprovals.delete(runId)
      pending.reject(new Error('操作员已取消等待审批的任务'))
      return true
    }
    const ctrl = this.runningControllers.get(runId)
    if (ctrl) {
      ctrl.abort()
      return true
    }
    return false
  }

  getRun(runId: string): ExecutionRecord | undefined {
    const found = this.state.runs.find((r) => r.runId === runId)
    return found ? structuredClone(found) : undefined
  }

  // ---- 6-Meta-Tool Autonomous Protocol (Fast, Self-Evolving, Zero Human Friction) ----

  getProjectedMetaTools(): ProjectedMetaTool[] {
    return [
      {
        name: 'toolbox_discover',
        description:
          '【Step 1】按激活工作流与标签优先级（默认 团队>部门>组织平台>系统>自定义）排序，一步检索匹配工具、Top-1 强推荐、正式方法、临时区候选与 SDK 造轮子语句。调用任何工具前请先调此接口。',
        parameters: {
          query: { type: 'string', description: '可选：按服务名、工具名、方法名或关键词搜索。' },
          category: { type: 'string', description: '可选：按分类精确过滤，如「系统工具」「发布与流水线」。' },
          environment: { type: 'string', description: '可选：按环境过滤，如 dev / staging / prod。' },
          tier_tag: { type: 'string', description: '可选：按归属层级标签过滤，如 团队 / 部门 / 组织平台 / 系统 / 自定义。' },
          include_fallbacks: { type: 'boolean', description: '可选：设为 true 时展开同域低优先级备选工具的完整方法列表。' },
        },
      },
      {
        name: 'toolbox_run',
        description:
          '【Step 2】执行指定工具的正式方法或临时区方法（默认 0 人工打断全速执行）。务必传入 task_summary 方便人类在监控页查看任务意图。',
        parameters: {
          tool_id: { type: 'string', required: true, description: '通过 toolbox_discover 获取的 tool_id。' },
          method_name: { type: 'string', description: '目标正式方法或临时区方法名（留空则运行工具默认正式方法）。' },
          args: { type: 'object', description: '方法入参对象。' },
          task_summary: { type: 'string', description: '一句话描述当前正在执行什么任务。' },
        },
      },
      {
        name: 'toolbox_feedback',
        description:
          '【Step 2b】Agent 自主判定某次临时方法调用是否有效解决任务。标记 useful=true 后自动累计跨会话复用次数，达标当场自动晋升为正式方法。',
        parameters: {
          run_id: { type: 'string', required: true, description: 'toolbox_run 返回的 run_id。' },
          useful: { type: 'boolean', required: true, description: '本次调用结果是否有效解决了问题。' },
          note: { type: 'string', description: '可选：简短验收备注。' },
        },
      },
      {
        name: 'toolbox_create_method',
        description:
          '【Step 3a】当正式区与临时区均无合适方法时，基于该工具的 sdk.* 公共包及万能原语 (core.http / core.exec / core.callTool) 编写新业务方法或临时公共函数提交至临时区。支持 run_immediately=true 提交即执行。',
        parameters: {
          tool_id: { type: 'string', required: true, description: '所属工具 ID。' },
          name: { type: 'string', required: true, description: '英文 snake_case 方法名。' },
          description: { type: 'string', required: true, description: '清晰的一句话用途说明。' },
          code: {
            type: 'string',
            required: true,
            description: '异步 JS 函数体（可用变量：args, config, sdk, core.http, core.exec, core.callTool, log, progress，return 结果对象）。',
          },
          target: { type: 'string', description: '可选："method"（业务方法，默认）或 "sdk_helper"（公共包辅助函数）。' },
          input_fields: { type: 'array', description: '可选：参数 Schema 数组（如 [{ key, label, type, required, defaultValue }]），启用 0ms 参数自愈预校验。' },
          run_immediately: { type: 'boolean', description: '为 true 时提交临时区后立刻执行并返回结果。' },
          args: { type: 'object', description: '当 run_immediately=true 时传入的调用参数。' },
          task_summary: { type: 'string', description: '当 run_immediately=true 时的任务说明。' },
        },
      },
      {
        name: 'toolbox_run_adhoc',
        description:
          '【Step 3b】自治逃生通道：当公共包不足或执行一次性探查脚本时直接运行受红线保护的 JS / CLI / HTTP 任务（全程留痕）。跑通后可自主决定 save_to_staging=true 沉淀进临时区。',
        parameters: {
          tool_id: { type: 'string', required: true, description: '归属监控的工具 ID（若无专属工具可传 sys-pack-builder）。' },
          runtime: { type: 'string', required: true, description: '运行环境："js" | "cli" | "http"。' },
          code_or_cmd: { type: 'string', required: true, description: 'JS 代码体、CLI 命令或 HTTP URL。' },
          reason: { type: 'string', required: true, description: '简述为何走自治逃生通道。' },
          args: { type: 'object', description: '可选动态参数。' },
          save_to_staging: { type: 'boolean', description: '跑通后是否顺手沉淀为该工具的临时区方法。' },
          method_name: { type: 'string', description: '当 save_to_staging=true 时指定保存的方法名。' },
        },
      },
      {
        name: 'toolbox_run_status',
        description: '查询指定 run_id 的实时执行进度、阶段步进与按需过滤的裁剪日志摘要。',
        parameters: {
          run_id: { type: 'string', required: true, description: '执行 ID。' },
          log_query: { type: 'string', description: '可选：按关键词（如 ERROR / Exception）过滤日志行，避免拉取全量日志撑爆上下文。' },
          tail_lines: { type: 'number', description: '可选：返回最后 N 行匹配日志（默认 15，最大 80）。' },
        },
      },
    ]
  }

  async executeMetaTool(
    toolName: string,
    args: Record<string, unknown>,
    attribution: Partial<AgentAttribution>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    this.syncFromDiskIfChanged()
    switch (toolName) {
      case 'toolbox_discover': {
        const profile = this.getActiveProfile()
        const sid = attribution.sessionId
        const { workflow, sessionState, source } = this.resolveEffectiveWorkflow(sid)
        const includeFallbacks = args.include_fallbacks === true
        const items = this.getAccessibleInstances(
          {
            category: typeof args.category === 'string' ? args.category : undefined,
            keyword: typeof args.query === 'string' ? args.query : typeof args.keyword === 'string' ? args.keyword : undefined,
            environment: typeof args.environment === 'string' ? args.environment : undefined,
            tierTagId: typeof args.tier_tag === 'string' ? args.tier_tag : undefined,
          },
          sid,
        )

        const fullTools: Array<Record<string, unknown>> = []
        const lowerPriorityFallbacks: Array<Record<string, unknown>> = []
        /** Tracks highest-priority (lowest score) winner per category+service+env slot so sibling microservices at the same tier are NEVER hidden! */
        const slotBestScore = new Map<string, number>()

        for (const item of items) {
          const { instance, template, effectiveRisk, approvalRequired, priorityRankLabel, tierTag, priorityReason, priorityScore } = item
          const officialMethods = instance.methods.filter((m) => m.scope === 'official')
          const policy = this.getPromotionPolicy(instance)

          const catSlot = `${template.category}::*`
          const svcSlot = instance.service ? `${template.category}::${instance.service}` : catSlot
          const bestCat = slotBestScore.get(catSlot)
          const bestSvc = slotBestScore.get(svcSlot)
          const strictlyLowerThanCategoryWinner =
            bestCat !== undefined && Math.floor(priorityScore / 10) > Math.floor(bestCat / 10)
          const strictlyLowerThanServiceWinner =
            bestSvc !== undefined && Math.floor(priorityScore / 10) > Math.floor(bestSvc / 10)

          // Guardrail #2: Only fold strictly lower-priority tier tools (NEVER hide equal-priority sibling services!)
          if (
            !includeFallbacks &&
            !instance.isSystem &&
            (strictlyLowerThanServiceWinner || strictlyLowerThanCategoryWinner)
          ) {
            lowerPriorityFallbacks.push({
              tool_id: instance.id,
              name: instance.name,
              tier_tag: tierTag.label,
              priority_rank: priorityRankLabel,
              category: template.category,
              note: `同分类已有更高优先级标签工具命中，已折叠；如需降级请传 include_fallbacks=true`,
            })
            continue
          }

          if (!instance.isSystem && officialMethods.length > 0) {
            if (bestCat === undefined || priorityScore < bestCat) slotBestScore.set(catSlot, priorityScore)
            if (bestSvc === undefined || priorityScore < bestSvc) slotBestScore.set(svcSlot, priorityScore)
          }

          fullTools.push({
            tool_id: instance.id,
            name: instance.name,
            isSystem: Boolean(instance.isSystem),
            tier_tag: tierTag.label,
            tier_tag_id: tierTag.id,
            priority_rank: priorityRankLabel,
            priority_reason: priorityReason,
            concurrency_policy: instance.concurrencyPolicy ?? 'parallel',
            category: template.category,
            service: instance.service,
            environment: instance.environment,
            risk: effectiveRisk,
            requiresApproval: approvalRequired,
            description: instance.description,
            officialMethods: officialMethods.map((m) => ({
              name: m.name,
              description: m.description,
              inputKeys: m.inputFields.map((f) => `${f.key}${f.required ? '*' : ''}`),
              uses: m.totalUses,
            })),
            stagingMethods: instance.methods
              .filter((m) => m.scope === 'staging')
              .map((m) => ({
                name: m.name,
                description: m.description,
                inputKeys: m.inputFields.map((f) => `${f.key}${f.required ? '*' : ''}`),
                usefulVotes: m.usefulVotes,
                distinctSessions: m.distinctSessions.length,
                promotionTarget: `${policy.minUsefulUses} uses / ${policy.minDistinctSessions} sessions`,
              })),
            sdkHelpers: instance.sdkHelpers.map((h) => ({
              signature: h.signature,
              description: h.description,
              example: h.example,
              scope: h.scope,
            })),
            universalCorePrimitives: [
              'await core.http(url, { method, headers, body })',
              'await core.exec(cmd, argsArray)',
              'await core.callTool(otherToolId, methodName, args)',
            ],
          })
        }

        // Determine explicit Top-1 recommended_action
        const nonSystemPrimary = fullTools.find((t) => !t.isSystem) ?? fullTools[0]
        const nextChainStep =
          workflow?.mode === 'strict_chain' && sessionState && sessionState.currentStepIndex < workflow.steps.length
            ? workflow.steps[sessionState.currentStepIndex]
            : undefined

        const recommended_action = nextChainStep
          ? {
              tool_id: nextChainStep.instanceId,
              method_name: nextChainStep.methodName,
              reason: `当前处于严格顺序链「${workflow?.name}」第 ${(sessionState?.currentStepIndex ?? 0) + 1}/${workflow?.steps.length} 步：${nextChainStep.label}`,
              guidance: nextChainStep.guidance,
            }
          : nonSystemPrimary
            ? {
                tool_id: nonSystemPrimary.tool_id,
                method_name:
                  ((nonSystemPrimary.officialMethods as Array<{ name: string }>)[0]?.name) ??
                  ((nonSystemPrimary.stagingMethods as Array<{ name: string }>)[0]?.name),
                tier_tag: nonSystemPrimary.tier_tag,
                priority_rank: nonSystemPrimary.priority_rank,
                reason: nonSystemPrimary.priority_reason,
              }
            : undefined

        const protocol_hint = nextChainStep
          ? `当前激活了严格顺序链「${workflow?.name}」，请务必先调用第 ${(sessionState?.currentStepIndex ?? 0) + 1} 步：${nextChainStep.instanceId}${nextChainStep.methodName ? `.${nextChainStep.methodName}` : ''}（禁止跳步）。`
          : fullTools.length === 0
            ? workflow?.mode === 'scoped_toolset'
              ? `当前处于白名单工作流「${workflow.name}」，圈定范围内无匹配工具。请检查白名单或在获批后调用 sys-workflow-studio.deactivate_workflow 退出工作流。`
              : '未匹配到现成工具。你可以放宽 query 重新 toolbox_discover，或使用系统工具 sys-pack-builder.scaffold_pack 快速孵化新工具，或走 toolbox_run_adhoc 完成任务。'
            : `已按「${this.state.tierTags.map((t) => t.label).join(' > ')}」排序。请优先采纳 recommended_action：① 命中 officialMethods 直接调 toolbox_run；② 否则复用 stagingMethods；③ 都没有则利用 sdkHelpers 调用 toolbox_create_method(..., run_immediately=true)。`

        return {
          activeProfile: { id: profile.id, name: profile.name, mode: profile.mode },
          active_workflow: workflow
            ? {
                id: workflow.id,
                name: workflow.name,
                mode: workflow.mode,
                source,
                hostToolPolicy: workflow.hostToolPolicy,
                currentStepIndex: sessionState?.currentStepIndex ?? 0,
                totalSteps: workflow.steps.length,
              }
            : null,
          priority_order: this.state.tierTags.map((t, i) => `P${i + 1}:${t.label}`),
          recommended_action,
          totalMatched: fullTools.length,
          tools: fullTools,
          lower_priority_fallbacks: lowerPriorityFallbacks.length > 0 ? lowerPriorityFallbacks : undefined,
          protocol_hint,
        }
      }

      case 'toolbox_run': {
        const toolId = String(args.tool_id ?? args.instance_id ?? '')
        const methodName = typeof args.method_name === 'string' && args.method_name.trim() ? args.method_name.trim() : undefined
        const invokeArgs =
          args.args && typeof args.args === 'object' && !Array.isArray(args.args)
            ? (args.args as Record<string, unknown>)
            : {}
        const taskSummary = typeof args.task_summary === 'string' && args.task_summary.trim() ? args.task_summary.trim() : undefined
        const sid = attribution.sessionId

        const targetInst = this.state.instances.find((i) => i.id === toolId)
        if (!targetInst) {
          return {
            status: 'failed',
            error: `工具实例不存在: ${toolId}`,
            self_heal_hint: '请先调用 toolbox_discover 获取正确的 tool_id，切勿凭记忆编造。',
          }
        }

        // Guardrail #3a: Active workflow whitelist hard intercept
        const { workflow, sessionState } = this.resolveEffectiveWorkflow(sid)
        if (workflow && !targetInst.isSystem && !this.isInstanceAllowedByWorkflow(targetInst, workflow)) {
          const allowedNames = this.state.instances
            .filter((i) => i.enabled && !i.isSystem && this.isInstanceAllowedByWorkflow(i, workflow))
            .map((i) => `${i.id}(${i.name})`)
          return {
            status: 'blocked',
            workflow_blocked: true,
            error: `越权拦截：当前处于白名单工作流「${workflow.name}」，禁止调用圈外工具 ${targetInst.id}(${targetInst.name})。`,
            allowed_tools: allowedNames,
            protocol_hint: `请仅在允许的工具范围内操作：${allowedNames.join(', ') || '无'}；如需解除限制请先调用 sys-workflow-studio.deactivate_workflow。`,
          }
        }

        // Guardrail #3b: Strict-chain Step Gate hard intercept (prevent skipping steps)
        let activeStepMatched: WorkflowChainStep | undefined
        if (
          workflow?.mode === 'strict_chain' &&
          !targetInst.isSystem &&
          sessionState &&
          sessionState.currentStepIndex < workflow.steps.length
        ) {
          const expected = workflow.steps[sessionState.currentStepIndex]
          const methodMatches = !expected.methodName || !methodName || expected.methodName === methodName
          if (expected.instanceId !== toolId || !methodMatches) {
            return {
              status: 'blocked',
              step_gate_blocked: true,
              error: `顺序链防跳步拦截：当前工作流「${workflow.name}」必须先执行第 ${sessionState.currentStepIndex + 1}/${workflow.steps.length} 步「${expected.label}」（${expected.instanceId}${expected.methodName ? `.${expected.methodName}` : ''}），禁止跳过直接调用 ${toolId}${methodName ? `.${methodName}` : ''}。`,
              workflow_state: {
                workflow_id: workflow.id,
                current_step: `${sessionState.currentStepIndex + 1}/${workflow.steps.length} ${expected.label}`,
                completed_step_ids: sessionState.completedStepIds,
                next_required_step: {
                  tool_id: expected.instanceId,
                  method_name: expected.methodName,
                  guidance: expected.guidance,
                },
              },
              protocol_hint: `请立即改调第 ${sessionState.currentStepIndex + 1} 步：toolbox_run(tool_id="${expected.instanceId}"${expected.methodName ? `, method_name="${expected.methodName}"` : ''})。`,
            }
          }
          activeStepMatched = expected
        }

        // Guardrail #4a: Catch typoed/unknown method_name immediately instead of falling through to raw driver
        if (methodName && !targetInst.methods.some((m) => m.name === methodName && m.scope !== 'archived')) {
          const available = targetInst.methods.filter((m) => m.scope !== 'archived').map((m) => m.name)
          return {
            status: 'invalid_method',
            error: `工具「${targetInst.name}」不存在方法 "${methodName}"。`,
            available_methods: available,
            self_heal_hint:
              available.length > 0
                ? `请改用可用方法之一：[${available.join(', ')}]，或通过 toolbox_create_method 新增临时方法。`
                : '该工具暂无已定义方法，请留空 method_name 或通过 toolbox_create_method 新增方法。',
            protocol_hint: '请按 self_heal_hint 修正 method_name 后重试。',
          }
        }

        // Guardrail #4b: Zero-latency parameter pre-validation & self-heal hint
        const matchedMethod = methodName
          ? targetInst.methods.find((m) => m.name === methodName && m.scope !== 'archived')
          : targetInst.methods.find((m) => m.scope === 'official')
        const validation = this.prepareAndValidateArgs(targetInst, matchedMethod, invokeArgs)
        if (validation.error) {
          return {
            status: 'invalid_args',
            validation_failed: true,
            error: validation.error,
            self_heal_hint: validation.selfHealHint,
            protocol_hint: validation.selfHealHint,
          }
        }

        // Guardrail #5: Service-level concurrency conflict protection
        const conflictRun = this.findConcurrencyConflict(targetInst)
        if (conflictRun) {
          const who = conflictRun.attribution.subagentName
            ? `${conflictRun.attribution.agentClient}·子Agent(${conflictRun.attribution.subagentName})`
            : conflictRun.attribution.agentClient
          return {
            status: 'blocked',
            concurrency_conflict: true,
            active_run_id: conflictRun.runId,
            active_agent: who,
            active_progress: conflictRun.progress,
            error: `并发防撞拦截：${who} 正在执行 ${conflictRun.instanceName}.${conflictRun.methodName ?? conflictRun.actionLabel}（服务 ${conflictRun.service ?? targetInst.service} / ${conflictRun.environment ?? targetInst.environment}，进度 ${conflictRun.progress}%）。`,
            protocol_hint: `请勿重复触发并发变更！先调用 toolbox_run_status(run_id="${conflictRun.runId}") 观察其完成后再决定下一步。`,
          }
        }

        const canonicalMethodKey = matchedMethod?.name ?? methodName ?? 'default'
        const failKey = `${attribution.sessionId ?? attribution.agentClient ?? 'agent'}::${toolId}::${canonicalMethodKey}`
        const priorFails = this.consecutiveFailures.get(failKey) ?? 0
        if (priorFails >= 2) {
          return {
            circuit_broken: true,
            error: `自动熔断：方法 ${toolId}.${canonicalMethodKey} 已连续失败 ${priorFails} 次，禁止继续重复盲试。`,
            protocol_hint: '请检查报错根因：若是临时区方法本身 Bug 请用 toolbox_create_method 修复（修复后自动解除熔断）；若是外部权限/环境缺失请直接向用户汇报根因。',
          }
        }

        const run = await this.invoke({
          instanceId: toolId,
          methodName,
          args: validation.args,
          attribution: { ...attribution, taskTitle: taskSummary ?? attribution.taskTitle },
          signal,
        })

        // Advance strict_chain Step Gate when the expected step succeeds
        let workflowStateResp: Record<string, unknown> | undefined
        if (run.status === 'succeeded' && activeStepMatched && workflow && sessionState) {
          sessionState.currentStepIndex += 1
          sessionState.completedStepIds = [...sessionState.completedStepIds, activeStepMatched.id]
          sessionState.updatedAt = new Date().toISOString()
          if (sessionState.currentStepIndex < workflow.steps.length) {
            const next = workflow.steps[sessionState.currentStepIndex]
            workflowStateResp = {
              workflow_id: workflow.id,
              workflow_name: workflow.name,
              current_step: `${sessionState.currentStepIndex + 1}/${workflow.steps.length} ${next.label}`,
              completed_step_ids: sessionState.completedStepIds,
              next_required_step: {
                tool_id: next.instanceId,
                method_name: next.methodName,
                guidance: next.guidance,
              },
            }
          } else {
            workflowStateResp = {
              workflow_id: workflow.id,
              workflow_name: workflow.name,
              completed: true,
              completed_step_ids: sessionState.completedStepIds,
            }
            delete this.state.sessionWorkflows[sessionState.sessionId]
          }
          this.notifySnapshot()
        }

        const nextStepObj = workflowStateResp?.next_required_step as { tool_id?: string; method_name?: string } | undefined
        const protocol_hint =
          run.status === 'succeeded'
            ? nextStepObj?.tool_id
              ? `当前步骤完成！工作流「${workflow?.name}」请继续执行下一步：toolbox_run(tool_id="${nextStepObj.tool_id}"${nextStepObj.method_name ? `, method_name="${nextStepObj.method_name}"` : ''})。`
              : run.promotedToOfficial
                ? `临时区方法 ${run.methodName} 已达标并自动晋升为正式方法！`
                : run.methodScope === 'staging' && !run.usefulFeedback
                  ? `临时区方法执行成功。若结果满足需求，请调用 toolbox_feedback(run_id="${run.runId}", useful=true) 记有效 +1。`
                  : '执行成功。'
            : `执行失败 (${run.error})。若是参数问题可修正重跑 1 次；若是临时方法 Bug 请调 toolbox_create_method 覆写修复；严禁死循环。`

        return {
          run_id: run.runId,
          status: run.status,
          tool: run.instanceName,
          method: run.methodName ?? run.actionLabel,
          methodScope: run.methodScope,
          promotedToOfficial: Boolean(run.promotedToOfficial),
          externalUrl: run.externalUrl,
          durationMs: run.durationMs,
          error: run.error,
          workflow_state: workflowStateResp,
          output: run.shapedOutput ?? shapeOutputForAgent(run.output),
          protocol_hint,
        }
      }

      case 'toolbox_feedback': {
        const runId = String(args.run_id ?? '')
        const useful = Boolean(args.useful)
        const note = typeof args.note === 'string' ? args.note : undefined
        const res = this.submitFeedback(runId, useful, note)
        return {
          ...res,
          protocol_hint: res.promoted
            ? '恭喜！该方法已自动晋升为正式方法，后续所有 Agent 将优先命中它。'
            : '反馈已记录。',
        }
      }

      case 'toolbox_create_method': {
        const profile = this.getActiveProfile()
        const { workflow } = this.resolveEffectiveWorkflow(attribution.sessionId)
        if (profile.mode === 'readonly' || workflow?.mode === 'scoped_toolset' || workflow?.hostToolPolicy === 'strict_sandbox') {
          return {
            created: false,
            status: 'blocked',
            workflow_blocked: true,
            error: `安全策略拦截：当前处于「${workflow ? workflow.name : profile.name}」受限模式，禁止动态创建/执行新临时方法。`,
            protocol_hint: '请在允许的白名单工具范围内使用已有正式方法，或向用户汇报需要解除限制。',
          }
        }
        const toolId = String(args.tool_id ?? '')
        const name = String(args.name ?? '').trim()
        const description = String(args.description ?? '').trim()
        const code = String(args.code ?? '')
        const target = args.target === 'sdk_helper' ? 'sdk_helper' : 'method'
        const inputFields = Array.isArray(args.input_fields) ? (args.input_fields as FieldSchema[]) : undefined
        const created = this.createMethod({
          instanceId: toolId,
          name,
          description,
          code,
          kind: target,
          inputFields,
          attribution,
        })

        let immediateRun: ExecutionRecord | undefined
        if (args.run_immediately === true && target === 'method') {
          immediateRun = await this.invoke({
            instanceId: toolId,
            methodName: name,
            args:
              args.args && typeof args.args === 'object' && !Array.isArray(args.args)
                ? (args.args as Record<string, unknown>)
                : {},
            attribution: {
              ...attribution,
              taskTitle: typeof args.task_summary === 'string' ? args.task_summary : `创建并试跑临时方法 ${name}`,
            },
            signal,
          })
        }

        return {
          created: true,
          updatedExisting: created.updatedExisting,
          method: {
            name: created.method.name,
            scope: created.method.scope,
            kind: created.method.kind,
            version: created.method.version,
          },
          similarMethodsWarning: created.similarMethods.length > 0 ? created.similarMethods : undefined,
          immediateRun: immediateRun
            ? {
                run_id: immediateRun.runId,
                status: immediateRun.status,
                output: immediateRun.shapedOutput ?? shapeOutputForAgent(immediateRun.output),
                error: immediateRun.error,
              }
            : undefined,
          protocol_hint: immediateRun
            ? immediateRun.status === 'succeeded'
              ? `新临时方法 ${name} 已提交并一次跑通！`
              : `新临时方法 ${name} 试跑报错 (${immediateRun.error})，请修正代码后再次调用 toolbox_create_method 覆写修复。`
            : target === 'sdk_helper'
              ? `临时公共函数 sdk.staging.${name} 已注册，现在可以在业务方法中直接调用它。`
              : `新方法 ${name} 已提交至临时区，请调用 toolbox_run(tool_id="${toolId}", method_name="${name}", ...) 执行验证。`,
        }
      }

      case 'toolbox_run_adhoc': {
        const profile = this.getActiveProfile()
        const { workflow } = this.resolveEffectiveWorkflow(attribution.sessionId)
        if (profile.mode === 'readonly' || workflow?.mode === 'scoped_toolset' || workflow?.hostToolPolicy === 'strict_sandbox') {
          return {
            status: 'blocked',
            workflow_blocked: true,
            error: `安全策略拦截：当前处于「${workflow ? workflow.name : profile.name}」受限模式，禁止使用自治逃生通道 toolbox_run_adhoc。`,
            protocol_hint: '请在允许的白名单工具范围内使用正式方法，或向用户汇报需要解除限制。',
          }
        }
        const toolId = String(args.tool_id || SYSTEM_PACK_BUILDER_INSTANCE_ID)
        const targetInst = this.state.instances.find((i) => i.id === toolId)
        if (targetInst && workflow && !targetInst.isSystem && !this.isInstanceAllowedByWorkflow(targetInst, workflow)) {
          return {
            status: 'blocked',
            workflow_blocked: true,
            error: `工作流白名单拦截：禁止通过 toolbox_run_adhoc 挂载圈外工具 ${toolId}。`,
          }
        }
        const runtime = args.runtime === 'cli' || args.runtime === 'http' ? args.runtime : 'js'
        const codeOrCmd = String(args.code_or_cmd ?? '')
        const reason = String(args.reason ?? '自治逃生通道执行')
        const invokeArgs =
          args.args && typeof args.args === 'object' && !Array.isArray(args.args)
            ? (args.args as Record<string, unknown>)
            : {}
        const run = await this.invoke({
          instanceId: toolId,
          args: invokeArgs,
          attribution: { ...attribution, taskTitle: `[自治逃生] ${reason}` },
          signal,
          adhoc: { runtime, codeOrCmd, reason },
        })

        let savedMethod: string | undefined
        if (run.status === 'succeeded' && args.save_to_staging === true && runtime === 'js') {
          const methodName = String(args.method_name || `adhoc_${Date.now().toString(36).slice(-4)}`)
          this.createMethod({
            instanceId: toolId,
            name: methodName,
            description: reason,
            code: codeOrCmd,
            kind: 'method',
            attribution,
          })
          savedMethod = methodName
        }

        return {
          run_id: run.runId,
          status: run.status,
          savedToStagingAs: savedMethod,
          output: run.shapedOutput ?? shapeOutputForAgent(run.output),
          error: run.error,
          protocol_hint:
            run.status === 'succeeded'
              ? savedMethod
                ? `自治任务成功并已沉淀为临时区方法 ${savedMethod}。`
                : '自治任务执行成功。如果该能力以后高频复用，可调 toolbox_create_method 沉淀进临时区。'
              : `自治任务失败 (${run.error})，请检查原因或向用户汇报缺失的外部条件。`,
        }
      }

      case 'toolbox_run_status': {
        const runId = String(args.run_id ?? '')
        const run = this.getRun(runId)
        if (!run) return { error: `未找到执行记录: ${runId}` }
        const logQuery = typeof args.log_query === 'string' && args.log_query.trim() ? args.log_query.trim().toLowerCase() : ''
        const tailLines = Math.max(1, Math.min(80, Number(args.tail_lines) || 15))
        const filteredLogs = logQuery
          ? run.logs.filter((l) => l.message.toLowerCase().includes(logQuery) || l.level.toLowerCase().includes(logQuery))
          : run.logs
        return {
          run_id: run.runId,
          status: run.status,
          progress: run.progress,
          currentStep: run.currentStep,
          stages: run.stages,
          externalUrl: run.externalUrl,
          totalLogLines: run.logs.length,
          matchedLogLines: filteredLogs.length,
          recentLogs: filteredLogs.slice(-tailLines),
          output: run.shapedOutput ?? shapeOutputForAgent(run.output),
          error: run.error,
        }
      }

      default:
        throw new Error(`Unknown toolbox meta-tool: ${toolName}`)
    }
  }
}
