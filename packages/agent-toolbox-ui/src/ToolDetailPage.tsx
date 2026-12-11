import { useMemo, useState } from 'react'
import type {
  ExecutionRecord,
  PromotionPolicy,
  ToolInstance,
  ToolMethod,
  ToolTemplate,
  ToolboxSnapshot,
} from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'
import { GitShareStudioView } from './GitShareStudioView.js'
import { ApprovalCard } from './LiveRadarTab.js'
import { SharePreviewModal } from './SharePreviewModal.js'
import { WorkflowStudioView } from './WorkflowStudioView.js'

interface ToolDetailPageProps {
  instance: ToolInstance
  template?: ToolTemplate
  snapshot: ToolboxSnapshot
  api: ToolboxClientApi
  selectedRunId: string | null
  onBackToHome: () => void
  onSelectRun: (runId: string | null) => void
  onEditInstance: (instance: ToolInstance) => void
  onOpenAddGitTool?: () => void
}

function formatAgentTitle(run: ExecutionRecord): string {
  const { agentClient, subagentName, agentLabel } = run.attribution
  if (agentLabel) return agentLabel
  const client =
    agentClient === 'dsh'
      ? 'DSH'
      : agentClient === 'antigravity'
        ? 'Antigravity'
        : agentClient === 'manual'
          ? '手动试跑'
          : agentClient
  return subagentName ? `${client} · 子Agent(${subagentName})` : `${client} · 主会话`
}

function formatCallSignature(run: ExecutionRecord): string {
  const fn = run.methodName || run.actionLabel || `${run.driver}_invoke`
  const entries = Object.entries(run.args ?? {})
  if (entries.length === 0) return `${fn}()`
  const params = entries
    .slice(0, 4)
    .map(([k, v]) => `${k}=${typeof v === 'string' ? `"${v}"` : JSON.stringify(v)}`)
    .join(', ')
  return `${fn}(${params}${entries.length > 4 ? ', ...' : ''})`
}

function formatDuration(run: ExecutionRecord): string {
  if (run.durationMs !== undefined) {
    return run.durationMs < 1000 ? `${run.durationMs}ms` : `${(run.durationMs / 1000).toFixed(1)}s`
  }
  const elapsed = Math.max(0, Date.now() - Date.parse(run.startedAt))
  return `${(elapsed / 1000).toFixed(1)}s`
}

function byteSizeLabel(value: unknown): string {
  const raw = typeof value === 'string' ? value : JSON.stringify(value ?? '')
  const bytes = new TextEncoder().encode(raw).length
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
}

const STATUS_LABEL: Record<ExecutionRecord['status'], string> = {
  queued: '排队中',
  awaiting_approval: '等待人工确认',
  running: '执行中',
  succeeded: '已完成',
  failed: '执行失败',
  rejected: '已拒绝',
  cancelled: '已中止',
}

export function ToolDetailPage({
  instance,
  template,
  snapshot,
  api,
  selectedRunId,
  onBackToHome,
  onSelectRun,
  onEditInstance,
  onOpenAddGitTool,
}: ToolDetailPageProps) {
  const isWorkflowStudio = instance.id === 'sys-workflow-studio'
  const isGitSharer = instance.id === 'sys-git-sharer'
  const [sectionTab, setSectionTab] = useState<'workflows' | 'share' | 'agents' | 'official' | 'staging' | 'config'>(
    isWorkflowStudio ? 'workflows' : isGitSharer ? 'share' : 'agents',
  )
  const [runFilter, setRunFilter] = useState<'all' | 'active' | 'approval' | 'history'>('all')
  const [logMode, setLogMode] = useState<'full' | 'shaped'>('full')
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [inspectMethod, setInspectMethod] = useState<ToolMethod | null>(null)
  const [editCodeDraft, setEditCodeDraft] = useState('')
  const [editDescDraft, setEditDescDraft] = useState('')
  const [savingMethod, setSavingMethod] = useState(false)
  const [shareModal, setShareModal] = useState<{ open: boolean; methodNames?: string[] }>({ open: false })
  const [testRunModal, setTestRunModal] = useState<{ open: boolean; method?: ToolMethod; values: Record<string, string> }>({
    open: false,
    values: {},
  })
  const [ruleModalOpen, setRuleModalOpen] = useState(false)

  const policy: PromotionPolicy = useMemo(
    () => ({
      ...snapshot.defaultPromotionPolicy,
      ...(instance.promotionPolicy ?? {}),
    }),
    [snapshot.defaultPromotionPolicy, instance.promotionPolicy],
  )

  const [ruleDraft, setRuleDraft] = useState<PromotionPolicy>(policy)

  const officialMethods = useMemo(
    () => instance.methods.filter((m) => m.scope === 'official'),
    [instance.methods],
  )
  const stagingMethods = useMemo(
    () => instance.methods.filter((m) => m.scope === 'staging'),
    [instance.methods],
  )

  const toolRuns = useMemo(
    () => snapshot.runs.filter((r) => r.instanceId === instance.id),
    [snapshot.runs, instance.id],
  )
  const activeRuns = useMemo(
    () => toolRuns.filter((r) => r.status === 'running' || r.status === 'queued'),
    [toolRuns],
  )
  const approvalRuns = useMemo(
    () => toolRuns.filter((r) => r.status === 'awaiting_approval'),
    [toolRuns],
  )
  const historyRuns = useMemo(
    () =>
      toolRuns.filter(
        (r) => r.status === 'succeeded' || r.status === 'failed' || r.status === 'rejected' || r.status === 'cancelled',
      ),
    [toolRuns],
  )

  const visibleRuns = useMemo(() => {
    if (runFilter === 'active') return activeRuns
    if (runFilter === 'approval') return approvalRuns
    if (runFilter === 'history') return historyRuns
    return toolRuns
  }, [runFilter, activeRuns, approvalRuns, historyRuns, toolRuns])

  const selectedRun = useMemo(
    () => (selectedRunId ? (toolRuns.find((r) => r.runId === selectedRunId) ?? null) : null),
    [selectedRunId, toolRuns],
  )

  const succeededCount = historyRuns.filter((r) => r.status === 'succeeded').length
  const successRate =
    historyRuns.length > 0 ? `${((succeededCount / historyRuns.length) * 100).toFixed(1)}%` : '—'

  const primaryExternalUrl =
    selectedRun?.externalUrl ||
    (typeof instance.config.pipelineUrl === 'string' && instance.config.pipelineUrl) ||
    (typeof instance.config.endpointUrl === 'string' && instance.config.endpointUrl) ||
    (typeof instance.config.wikiSpaceUrl === 'string' && instance.config.wikiSpaceUrl) ||
    (typeof instance.config.url === 'string' && instance.config.url) ||
    undefined

  const buildMethodDefaultArgs = (method?: ToolMethod): Record<string, unknown> => {
    const args: Record<string, unknown> = {}
    const fields = method && method.inputFields.length > 0 ? method.inputFields : (template?.inputFields ?? [])
    for (const f of fields) {
      if (f.defaultValue !== undefined) args[f.key] = f.defaultValue
      else if (f.required) args[f.key] = f.placeholder ?? 'test'
    }
    return args
  }

  const handleRunMethod = (method?: ToolMethod, opts?: { sessionId?: string; agentClient?: string; taskTitle?: string }) => {
    setLaunchError(null)
    api
      .invoke({
        instanceId: instance.id,
        methodName: method?.name,
        args: buildMethodDefaultArgs(method),
        attribution: {
          agentClient: opts?.agentClient ?? 'dsh',
          subagentName: opts?.agentClient === 'antigravity' ? undefined : '发版助手',
          sessionId: opts?.sessionId,
          taskTitle: opts?.taskTitle ?? `调用方法 ${method?.name ?? instance.name}`,
        },
      })
      .catch((err: unknown) => setLaunchError(err instanceof Error ? err.message : String(err)))
  }

  const handleLaunchConcurrent = () => {
    setLaunchError(null)
    const m1 = officialMethods[2] ?? officialMethods[0]
    const m2 = officialMethods[0]
    handleRunMethod(m1, {
      agentClient: 'dsh',
      sessionId: `sess-dsh-${Date.now().toString(36)}`,
      taskTitle: '排查订单超时并执行预发验证',
    })
    setTimeout(() => {
      handleRunMethod(m2, {
        agentClient: 'antigravity',
        sessionId: `sess-agy-${Date.now().toString(36)}`,
        taskTitle: '跨端并发巡检与构建校验',
      })
    }, 320)
  }

  // ---- LEVEL 3: Full-Page Detail for a Single Clicked Agent / Task ----
  if (selectedRun) {
    return (
      <div className="atb-scroll">
        <div className="atb-container">
          <div className="atb-nav-bar">
            <div className="atb-nav-left">
              <button type="button" className="atb-back-btn" onClick={() => onSelectRun(null)}>
                ← 返回「{instance.name}」
              </button>
              <nav className="atb-breadcrumb" aria-label="面包屑导航">
                <button type="button" className="atb-crumb-link" onClick={onBackToHome}>
                  工具箱
                </button>
                <span>/</span>
                <button type="button" className="atb-crumb-link" onClick={() => onSelectRun(null)}>
                  {instance.name}
                </button>
                <span>/</span>
                <span className="atb-crumb-current">{formatAgentTitle(selectedRun)}</span>
              </nav>
            </div>

            <div className="atb-header-actions">
              {selectedRun.externalUrl ? (
                <a
                  className="atb-btn atb-btn-sm"
                  href={selectedRun.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ textDecoration: 'none' }}
                >
                  打开外部链接 ↗
                </a>
              ) : null}
              {selectedRun.status === 'running' || selectedRun.status === 'awaiting_approval' ? (
                <button
                  type="button"
                  className="atb-btn atb-btn-sm atb-btn-danger"
                  onClick={() => api.cancelRun(selectedRun.runId)}
                >
                  中止任务
                </button>
              ) : (
                <button
                  type="button"
                  className="atb-btn atb-btn-sm"
                  disabled={!instance.enabled}
                  onClick={() =>
                    api
                      .invoke({
                        instanceId: instance.id,
                        methodName: selectedRun.methodName,
                        args: selectedRun.args,
                        attribution: {
                          agentClient: 'manual',
                          taskTitle: `重跑：${selectedRun.attribution.taskTitle || selectedRun.instanceName}`,
                        },
                      })
                      .then((newRun) => onSelectRun(newRun.runId))
                      .catch(() => {})
                  }
                >
                  重新执行
                </button>
              )}
            </div>
          </div>

          <header className="atb-header" style={{ marginBottom: 16 }}>
            <div className="atb-title-group">
              <div className="atb-row-main">
                <span className="atb-status-dot" data-status={selectedRun.status} />
                <h1 className="atb-title">
                  {formatAgentTitle(selectedRun)} — {selectedRun.attribution.taskTitle || `调用「${instance.name}」`}
                </h1>
              </div>
              <p className="atb-subtitle">
                调用：{instance.name}.{selectedRun.methodName || selectedRun.actionLabel}
                {selectedRun.methodScope ? ` (${selectedRun.methodScope === 'official' ? '正式方法' : selectedRun.methodScope === 'staging' ? '临时区方法' : '自治逃生'})` : ''}
                {' · '}状态：{STATUS_LABEL[selectedRun.status]}
                {' · '}耗时：{formatDuration(selectedRun)}
                {selectedRun.promotedToOfficial ? ' · 🎉 本次调用已触发自动转正' : ''}
              </p>
            </div>
          </header>

          {selectedRun.status === 'awaiting_approval' ? (
            <ApprovalCard run={selectedRun} api={api} />
          ) : null}

          <section className="atb-panel">
            <div className="atb-row-top">
              <h2 className="atb-section-title">执行进展</h2>
              <span className="atb-status-text" data-status={selectedRun.status}>
                {selectedRun.currentStep} · {selectedRun.progress}%
              </span>
            </div>
            <div className="atb-progress-track">
              <div
                className="atb-progress-fill"
                data-status={selectedRun.status}
                style={{ width: `${Math.max(selectedRun.status === 'running' ? 12 : 0, selectedRun.progress)}%` }}
              />
            </div>
            {selectedRun.stages && selectedRun.stages.length > 0 ? (
              <div className="atb-stepper-grid">
                {selectedRun.stages.map((stage, idx) => (
                  <div key={idx} className="atb-step-box" data-state={stage.status}>
                    <span className="atb-hint">阶段 {idx + 1}</span>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                      {stage.name}
                      {stage.status === 'done'
                        ? ' ✓'
                        : stage.status === 'running'
                          ? ' ●'
                          : stage.status === 'failed'
                            ? ' ✕'
                            : ''}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="atb-panel">
            <div className="atb-row-top">
              <h2 className="atb-section-title">正在调用什么（方法与入参）</h2>
              <span className="atb-code">{selectedRun.methodName || selectedRun.actionLabel}</span>
            </div>
            <div className="atb-param-grid">
              {Object.entries(selectedRun.args ?? {}).length === 0 ? (
                <span className="atb-hint">无额外调用参数</span>
              ) : (
                Object.entries(selectedRun.args ?? {}).map(([k, v]) => (
                  <span key={k} className="atb-param-item">
                    <span className="atb-hint">{k}:</span>
                    <span className="atb-code">{typeof v === 'string' ? v : JSON.stringify(v)}</span>
                  </span>
                ))
              )}
            </div>
          </section>

          <section className="atb-panel">
            <div className="atb-row-top">
              <h2 className="atb-section-title">实时执行日志与返回结果</h2>
              <div className="atb-segmented" role="tablist" aria-label="日志双视角切换">
                <button
                  type="button"
                  className="atb-seg-btn"
                  data-active={logMode === 'full'}
                  onClick={() => setLogMode('full')}
                >
                  人类完整原始日志 ({byteSizeLabel(selectedRun.logs.map((l) => l.message).join('\n'))})
                </button>
                <button
                  type="button"
                  className="atb-seg-btn"
                  data-active={logMode === 'shaped'}
                  onClick={() => setLogMode('shaped')}
                >
                  AI 看到的裁剪摘要 ({byteSizeLabel(selectedRun.shapedOutput ?? selectedRun.output ?? '')})
                </button>
              </div>
            </div>

            {logMode === 'full' ? (
              <div className="atb-log-box">
                {selectedRun.logs.map((line, i) => (
                  <div key={i} className="atb-log-line" data-level={line.level}>
                    [{line.timestamp.slice(11, 19)}] {line.message}
                  </div>
                ))}
                {selectedRun.output !== undefined ? (
                  <div className="atb-log-line" style={{ marginTop: 10 }}>
                    --- 完整返回载荷 ---{'\n'}
                    {typeof selectedRun.output === 'string'
                      ? selectedRun.output
                      : JSON.stringify(selectedRun.output, null, 2)}
                  </div>
                ) : null}
                {selectedRun.error ? (
                  <div className="atb-log-line" data-level="error" style={{ marginTop: 8 }}>
                    ERROR: {selectedRun.error}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="atb-log-box">
                {selectedRun.shapedOutput !== undefined || selectedRun.output !== undefined
                  ? JSON.stringify(selectedRun.shapedOutput ?? selectedRun.output, null, 2)
                  : '任务完成后，此处展示经网关裁剪、实际回传给大模型的精简摘要。'}
              </div>
            )}
          </section>
        </div>
      </div>
    )
  }

  // ---- LEVEL 2: Full-Page Tool Detail (4 Clean Pillars) ----
  return (
    <div className="atb-scroll">
      <div className="atb-container">
        <div className="atb-nav-bar">
          <div className="atb-nav-left">
            <button type="button" className="atb-back-btn" onClick={onBackToHome}>
              ← 返回工具箱
            </button>
            <nav className="atb-breadcrumb" aria-label="面包屑导航">
              <button type="button" className="atb-crumb-link" onClick={onBackToHome}>
                工具箱
              </button>
              <span>/</span>
              <span className="atb-crumb-current">{instance.name}</span>
            </nav>
          </div>

          <div className="atb-header-actions">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <span className="atb-hint">{instance.enabled ? '已启用' : '已停用'}</span>
              <span className="atb-switch">
                <input
                  type="checkbox"
                  checked={instance.enabled}
                  onChange={(e) => api.toggleInstance(instance.id, e.target.checked)}
                />
                <span className="atb-switch-slider" />
              </span>
            </label>
            <button type="button" className="atb-btn" onClick={() => onEditInstance(instance)}>
              编辑配置
            </button>
            {!instance.isSystem ? (
              <button
                type="button"
                className="atb-btn"
                onClick={() => setShareModal({ open: true })}
              >
                共享 / 提 MR
              </button>
            ) : null}
            {instance.isDemo ? (
              <button
                type="button"
                className="atb-btn"
                disabled={!instance.enabled}
                onClick={handleLaunchConcurrent}
              >
                模拟多 Agent 并发
              </button>
            ) : null}
            <button
              type="button"
              className="atb-btn atb-btn-primary"
              disabled={!instance.enabled}
              onClick={() => {
                const target = officialMethods[0]
                const fields = target?.inputFields?.length ? target.inputFields : template?.inputFields ?? []
                if (fields.length > 0) {
                  const initVals: Record<string, string> = {}
                  for (const f of fields) {
                    initVals[f.key] = f.defaultValue !== undefined ? String(f.defaultValue) : ''
                  }
                  setTestRunModal({ open: true, method: target, values: initVals })
                } else {
                  void handleRunMethod(target)
                }
              }}
            >
              发起试跑
            </button>
          </div>
        </div>

        <header className="atb-header" style={{ marginBottom: 14, borderBottom: 'none', paddingBottom: 4 }}>
          <div className="atb-title-group">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="atb-title">{instance.name}</h1>
              {(() => {
                const tierIdx = snapshot.tierTags.findIndex(
                  (t) => t.id === (instance.tierTagId || (instance.isSystem ? 'system' : 'custom')),
                )
                const tierTag = tierIdx >= 0 ? snapshot.tierTags[tierIdx] : null
                return tierTag ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: '2px 10px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#fff',
                      backgroundColor: tierTag.color,
                    }}
                  >
                    P{tierIdx + 1} {tierTag.label}
                  </span>
                ) : null
              })()}
              {instance.isSystem ? <span className="atb-count-pill">系统工具</span> : null}
              {instance.tags.includes('slash-command:/toolbox-build') ? (
                <span className="atb-code">/toolbox-build</span>
              ) : null}
              {instance.tags.includes('slash-command:/toolbox-workflow') ? (
                <span className="atb-code">/toolbox-workflow</span>
              ) : null}
              {instance.tags.includes('slash-command:/toolbox-share') ? (
                <span className="atb-code">/toolbox-share</span>
              ) : null}
            </div>
            <p className="atb-subtitle">
              {[instance.service, instance.environment, template?.name].filter(Boolean).join(' · ')}
            </p>
          </div>
        </header>

        <div className="atb-metric-strip">
          <span>
            当前活跃 Agent：<strong>{activeRuns.length} 个运行中</strong>
          </span>
          <span>·</span>
          <span>
            正式方法：<strong>{officialMethods.length}</strong>
          </span>
          <span>·</span>
          <span>
            临时区孵化：<strong>{stagingMethods.length}</strong>
          </span>
          <span>·</span>
          <span>
            累计调用：<strong>{toolRuns.length} 次</strong>
          </span>
          <span>·</span>
          <span>
            成功率：<strong>{successRate}</strong>
          </span>
          {primaryExternalUrl ? (
            <>
              <span>·</span>
              <a className="atb-link" href={primaryExternalUrl} target="_blank" rel="noreferrer">
                打开外部工具 ↗
              </a>
            </>
          ) : null}
        </div>

        {launchError ? (
          <div className="atb-approval-box" style={{ borderColor: 'var(--atb-error)', background: 'var(--atb-error-soft)' }}>
            <div className="atb-approval-title" style={{ color: 'var(--atb-error)' }}>
              调用被策略拦截：{launchError}
            </div>
          </div>
        ) : null}

        <div className="atb-underline-tabs" role="tablist">
          {isWorkflowStudio ? (
            <button
              type="button"
              className="atb-underline-tab"
              data-active={sectionTab === 'workflows'}
              onClick={() => setSectionTab('workflows')}
            >
              工作流编排与激活 ({snapshot.workflows.length})
            </button>
          ) : null}
          {isGitSharer ? (
            <button
              type="button"
              className="atb-underline-tab"
              data-active={sectionTab === 'share'}
              onClick={() => setSectionTab('share')}
            >
              经验共享 & Git 匹配 ({snapshot.shareRecords.length})
            </button>
          ) : null}
          <button
            type="button"
            className="atb-underline-tab"
            data-active={sectionTab === 'agents'}
            onClick={() => setSectionTab('agents')}
          >
            使用中的 Agent ({toolRuns.length})
          </button>
          <button
            type="button"
            className="atb-underline-tab"
            data-active={sectionTab === 'official'}
            onClick={() => setSectionTab('official')}
          >
            正式方法 & 公共包 ({officialMethods.length})
          </button>
          <button
            type="button"
            className="atb-underline-tab"
            data-active={sectionTab === 'staging'}
            onClick={() => setSectionTab('staging')}
          >
            临时区 / 孵化池 ({stagingMethods.length})
          </button>
          <button
            type="button"
            className="atb-underline-tab"
            data-active={sectionTab === 'config'}
            onClick={() => setSectionTab('config')}
          >
            工具配置
          </button>
        </div>

        {/* Tab 1: Active Agents & Tasks */}
        {sectionTab === 'agents' ? (
          <div>
            <div className="atb-section-head">
              <div className="atb-segmented" role="tablist" aria-label="按任务状态筛选">
                <button type="button" className="atb-seg-btn" data-active={runFilter === 'all'} onClick={() => setRunFilter('all')}>
                  全部 ({toolRuns.length})
                </button>
                <button type="button" className="atb-seg-btn" data-active={runFilter === 'active'} onClick={() => setRunFilter('active')}>
                  进行中 ({activeRuns.length})
                </button>
                <button type="button" className="atb-seg-btn" data-active={runFilter === 'approval'} onClick={() => setRunFilter('approval')}>
                  待确认 ({approvalRuns.length})
                </button>
                <button type="button" className="atb-seg-btn" data-active={runFilter === 'history'} onClick={() => setRunFilter('history')}>
                  历史任务 ({historyRuns.length})
                </button>
              </div>
              <span className="atb-hint">点击任意 Agent 任务进入 Level 3 全屏查看阶段与宽屏日志</span>
            </div>

            <div className="atb-list">
              {visibleRuns.length === 0 ? (
                <div className="atb-empty">
                  当前没有 Agent 正在使用「{instance.name}」。点击右上角「模拟多 Agent 并发」或切到「正式方法 / 临时区」试跑单个命令。
                </div>
              ) : (
                visibleRuns.map((run) => (
                  <div
                    key={run.runId}
                    className="atb-agent-row"
                    data-status={run.status}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectRun(run.runId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onSelectRun(run.runId)
                    }}
                  >
                    <div className="atb-agent-row-body">
                      <div className="atb-row-main">
                        <span className="atb-status-dot" data-status={run.status} />
                        <span className="atb-row-title">{formatAgentTitle(run)}</span>
                        <span className="atb-status-text" data-status={run.status}>
                          {run.status === 'running' ? `执行中 ${run.progress}%` : STATUS_LABEL[run.status]}
                        </span>
                      </div>
                      <div className="atb-meta-line">
                        <span>任务：{run.attribution.taskTitle || `调用「${run.instanceName}」`}</span>
                        <span className="atb-code">{formatCallSignature(run)}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div className="atb-progress-track" style={{ maxWidth: 260 }}>
                          <div
                            className="atb-progress-fill"
                            data-status={run.status}
                            style={{ width: `${Math.max(run.status === 'running' ? 12 : 0, run.progress)}%` }}
                          />
                        </div>
                        <span className="atb-hint">{run.currentStep}</span>
                      </div>
                    </div>

                    <div className="atb-agent-row-right">
                      <span className="atb-hint">{formatDuration(run)}</span>
                      <span className="atb-drill-cue">
                        {run.status === 'awaiting_approval' ? '进入确认 →' : '查看详情 →'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        {/* Tab 2: Official Methods & Shared SDK */}
        {sectionTab === 'official' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <div className="atb-section-head">
                <h2 className="atb-section-title">正式方法（Official Methods · AI 第一优先级检索调用）</h2>
                <span className="atb-hint">共 {officialMethods.length} 个稳定命令</span>
              </div>
              <div className="atb-list">
                {officialMethods.length === 0 ? (
                  <div className="atb-empty">暂无正式方法。</div>
                ) : (
                  officialMethods.map((m) => {
                    const rate = m.totalUses > 0 ? `${Math.round((m.successUses / m.totalUses) * 100)}%` : '—'
                    return (
                      <div key={m.id} className="atb-row">
                        <div className="atb-row-top">
                          <div>
                            <div className="atb-row-title" style={{ fontFamily: 'var(--atb-mono)' }}>
                              {m.name}
                            </div>
                            <div className="atb-hint">{m.description}</div>
                          </div>
                          <div className="atb-toolbar-group">
                            <span className="atb-hint">
                              调用 {m.totalUses} 次 · 成功率 {rate}
                            </span>
                            {m.code ? (
                              <button type="button" className="atb-btn atb-btn-sm" onClick={() => setInspectMethod(m)}>
                                查看源码
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="atb-btn atb-btn-sm"
                              disabled={!instance.enabled}
                              onClick={() => {
                                setSectionTab('agents')
                                handleRunMethod(m)
                              }}
                            >
                              试跑
                            </button>
                          </div>
                        </div>
                        {m.promotedAt ? (
                          <div className="atb-hint">由临时区自动晋升 · 贡献方：{m.authorLabel ?? m.authorClient}</div>
                        ) : null}
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            <div>
              <div className="atb-section-head">
                <h2 className="atb-section-title">工具公共包方法（Shared SDK · 供 Agent 找不到合适方法时安全组合造轮子）</h2>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
                {instance.sdkHelpers.map((h) => (
                  <div key={h.name} className="atb-panel" style={{ marginBottom: 0 }}>
                    <div className="atb-row-top">
                      <span className="atb-code" style={{ color: 'var(--atb-accent)', fontWeight: 600 }}>
                        {h.signature}
                      </span>
                      <span className="atb-hint">
                        {h.version} · {h.scope === 'staging' ? '临时公共函数' : '正式公共包'}
                      </span>
                    </div>
                    <div className="atb-hint" style={{ color: 'var(--atb-text-2)' }}>
                      {h.description}
                    </div>
                    <div className="atb-code" style={{ fontSize: 12, wordBreak: 'break-all' }}>
                      {h.example}
                    </div>
                  </div>
                ))}
                <div className="atb-panel" style={{ marginBottom: 0 }}>
                  <div className="atb-row-top">
                    <span className="atb-code" style={{ fontWeight: 600 }}>
                      core.http / core.exec / core.callTool
                    </span>
                    <span className="atb-hint">万能底托原语</span>
                  </div>
                  <div className="atb-hint" style={{ color: 'var(--atb-text-2)' }}>
                    当公共包也不够用时，Agent 可直接组合万能原语或顺手提交临时公共函数 sdk.staging.*，受毫秒级静态红线保护。
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* Tab 3: Staging Pool & Configurable Auto-Promotion */}
        {sectionTab === 'staging' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="atb-toolbar" style={{ borderColor: 'color-mix(in srgb, var(--atb-accent) 35%, transparent)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div className="atb-row-title">
                  自动晋升规则（可灵活配置 · {policy.mode === 'auto' ? '达标自动转正，0 人工等待' : '达标后人工复核转正'}）
                </div>
                <div className="atb-hint">
                  有效复用 ≥ <strong>{policy.minUsefulUses}</strong> 次 · 跨 ≥ <strong>{policy.minDistinctSessions}</strong> 个独立 Agent 会话 · 成功率 ≥{' '}
                  <strong>{Math.round(policy.minSuccessRate * 100)}%</strong> · {policy.staleExpireDays} 天未用自动归档
                </div>
              </div>
              <div className="atb-toolbar-group">
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                  <span>自动晋升</span>
                  <span className="atb-switch">
                    <input
                      type="checkbox"
                      checked={policy.enabled && policy.mode === 'auto'}
                      onChange={(e) =>
                        api.updatePromotionPolicy(instance.id, {
                          enabled: e.target.checked,
                          mode: e.target.checked ? 'auto' : 'manual_review',
                        })
                      }
                    />
                    <span className="atb-switch-slider" />
                  </span>
                </label>
                <button
                  type="button"
                  className="atb-btn atb-btn-sm"
                  onClick={() => {
                    setRuleDraft(policy)
                    setRuleModalOpen(true)
                  }}
                >
                  配置晋升规则
                </button>
                <button
                  type="button"
                  className="atb-btn atb-btn-sm atb-btn-ghost"
                  onClick={() => api.cleanupStaleMethods(instance.id)}
                >
                  清理过期方法
                </button>
              </div>
            </div>

            <div className="atb-hint" style={{ padding: '6px 12px', borderRadius: 8, background: 'var(--atb-surface-2)' }}>
              AI 全自治检索顺序：① 查正式方法 → ② 查临时区（复用成功自动次数 +1） → ③ 用公共包写新方法进临时区 → ④ 达标自动晋升正式方法
            </div>

            <div className="atb-list">
              {stagingMethods.length === 0 ? (
                <div className="atb-empty">
                  临时区当前为空。当 Agent 在本工具内找不到合适方法并自行编写提交时，将自动出现在这里孵化与计数。
                </div>
              ) : (
                stagingMethods.map((m) => {
                  const pct = Math.min(100, Math.round((m.usefulVotes / Math.max(1, policy.minUsefulUses)) * 100))
                  const rate = m.totalUses > 0 ? Math.round((m.successUses / m.totalUses) * 100) : 100
                  const ready =
                    m.usefulVotes >= policy.minUsefulUses &&
                    m.distinctSessions.length >= policy.minDistinctSessions &&
                    rate >= policy.minSuccessRate * 100
                  return (
                    <div key={m.id} className="atb-row">
                      <div className="atb-row-top">
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span className="atb-row-title" style={{ fontFamily: 'var(--atb-mono)' }}>
                              {m.name}
                            </span>
                            <span className="atb-count-pill" data-tone={ready ? undefined : 'warn'}>
                              {ready ? '已达晋升标准' : `孵化中 ${pct}%`}
                            </span>
                          </div>
                          <div className="atb-hint">{m.description}</div>
                        </div>
                        <div className="atb-toolbar-group">
                          <button type="button" className="atb-btn atb-btn-sm" onClick={() => setInspectMethod(m)}>
                            查看代码
                          </button>
                          {instance.isDemo ? (
                            <button
                              type="button"
                              className="atb-btn atb-btn-sm"
                              onClick={() =>
                                handleRunMethod(m, {
                                  agentClient: 'antigravity',
                                  sessionId: `sess-sim-${Date.now().toString(36)}`,
                                  taskTitle: `跨会话复用临时方法 ${m.name}`,
                                })
                              }
                              title="模拟一个新的独立 Agent 会话调用此临时方法并自动 +1（达标即自动转正！）"
                            >
                              模拟复用 (+1)
                            </button>
                          ) : null}
                          {!instance.isSystem ? (
                            <button
                              type="button"
                              className="atb-btn atb-btn-sm"
                              onClick={() => setShareModal({ open: true, methodNames: [m.name] })}
                            >
                              手动共享
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="atb-btn atb-btn-sm atb-btn-primary"
                            onClick={() => api.promoteMethod(instance.id, m.id)}
                          >
                            立即转正
                          </button>
                          <button
                            type="button"
                            className="atb-btn atb-btn-sm atb-btn-ghost"
                            onClick={() => api.archiveMethod(instance.id, m.id)}
                          >
                            归档
                          </button>
                        </div>
                      </div>

                      <div className="atb-meta-line">
                        <span>贡献方：{m.authorLabel ?? m.authorClient}</span>
                        <span>
                          有效复用 {m.usefulVotes}/{policy.minUsefulUses} 次
                        </span>
                        <span>
                          独立会话 {m.distinctSessions.length}/{policy.minDistinctSessions}
                        </span>
                        <span>成功率 {rate}%</span>
                        {m.sdkDeps.length > 0 ? <span>依赖：{m.sdkDeps.join(', ')}</span> : null}
                      </div>

                      <div className="atb-progress-track">
                        <div
                          className="atb-progress-fill"
                          data-status={ready ? 'succeeded' : 'running'}
                          style={{ width: `${Math.max(8, pct)}%` }}
                        />
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        ) : null}

        {isWorkflowStudio && sectionTab === 'workflows' ? (
          <WorkflowStudioView
            snapshot={snapshot}
            api={api}
            onRunStarted={(runId) => {
              setSectionTab('agents')
              onSelectRun(runId)
            }}
          />
        ) : null}

        {isGitSharer && sectionTab === 'share' ? (
          <GitShareStudioView snapshot={snapshot} api={api} onOpenAddGitTool={onOpenAddGitTool} />
        ) : null}

        {/* Tab 4: Tool Config & Optional High-Risk Lock */}
        {sectionTab === 'config' ? (
          <div className="atb-panel">
            <div className="atb-kv-list">
              <div className="atb-kv-row">
                <span className="atb-hint">实例 ID</span>
                <span className="atb-code">{instance.id}</span>
              </div>
              <div className="atb-kv-row">
                <span className="atb-hint">归属层级标签（决定调用优先级）</span>
                <select
                  className="atb-select"
                  style={{ maxWidth: 240 }}
                  value={instance.tierTagId || (instance.isSystem ? 'system' : 'custom')}
                  onChange={(e) => api.setInstanceTierTag(instance.id, e.target.value)}
                >
                  {snapshot.tierTags.map((t, idx) => (
                    <option key={t.id} value={t.id}>
                      P{idx + 1} · {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="atb-kv-row">
                <span className="atb-hint">并发防撞策略</span>
                <span>{instance.concurrencyPolicy === 'exclusive_by_service' ? '同服务互斥防撞' : '允许并行'}</span>
              </div>
              <div className="atb-kv-row">
                <span className="atb-hint">所属标准模板</span>
                <span>{template?.name ?? instance.templateId}</span>
              </div>
              {Object.entries(instance.config).map(([k, v]) => (
                <div key={k} className="atb-kv-row">
                  <span className="atb-hint">{k}</span>
                  <span className="atb-code" style={{ wordBreak: 'break-all' }}>
                    {typeof v === 'string' ? v : JSON.stringify(v)}
                  </span>
                </div>
              ))}
              {!instance.isSystem ? (
                <>
                  <div className="atb-kv-row">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(instance.shareEnabled)}
                        onChange={(e) => api.toggleInstanceShare(instance.id, e.target.checked)}
                      />
                      <span className="atb-label">
                        允许共享本工具及新增方法经验（达到使用次数阈值或方法转正时自动提 {snapshot.sharePolicy.autoMrState === 'draft' ? 'Draft 草稿' : 'Ready 正式'} MR）
                      </span>
                    </label>
                  </div>
                  <div className="atb-kv-row">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(instance.highRiskLock)}
                        onChange={(e) =>
                          api.upsertInstance({
                            ...instance,
                            highRiskLock: e.target.checked,
                            requiresApprovalOverride: e.target.checked ? true : undefined,
                          })
                        }
                      />
                      <span className="atb-label">开启「极高危人工锁」（默认关闭，仅对极少数生产高危工具开启人工确认）</span>
                    </label>
                  </div>
                </>
              ) : null}
              <div>
                <button type="button" className="atb-btn atb-btn-sm" onClick={() => onEditInstance(instance)}>
                  修改工具配置
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Inspect & Inline Edit Method Source Code Modal */}
      {inspectMethod ? (
        <div className="atb-modal-backdrop" onClick={() => setInspectMethod(null)}>
          <div className="atb-modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="atb-modal-head">
              <h2 className="atb-modal-title">方法源码与在线编辑：{inspectMethod.name} (v{inspectMethod.version})</h2>
              <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={() => setInspectMethod(null)}>
                关闭
              </button>
            </div>
            <div className="atb-modal-body">
              <div className="atb-field">
                <label className="atb-label">方法说明</label>
                <input
                  className="atb-input"
                  value={editDescDraft || inspectMethod.description}
                  onChange={(e) => setEditDescDraft(e.target.value)}
                />
              </div>
              <div className="atb-field">
                <label className="atb-label">沙箱 JS 实现代码（保存自动升级为 v{inspectMethod.version + 1} 并重置熔断）</label>
                <textarea
                  className="atb-textarea"
                  style={{ minHeight: 220, fontFamily: 'monospace', fontSize: 12 }}
                  value={editCodeDraft || inspectMethod.code || ''}
                  onChange={(e) => setEditCodeDraft(e.target.value)}
                  placeholder="// 该方法由底层协议驱动直接执行，也可在此编写沙箱 JS 覆写实现"
                />
              </div>
            </div>
            <div className="atb-modal-foot">
              <button type="button" className="atb-btn" onClick={() => setInspectMethod(null)}>
                取消
              </button>
              <button
                type="button"
                className="atb-btn atb-btn-primary"
                disabled={savingMethod || !(editCodeDraft || inspectMethod.code)}
                onClick={async () => {
                  setSavingMethod(true)
                  try {
                    await api.createMethod({
                      instanceId: instance.id,
                      name: inspectMethod.name,
                      description: editDescDraft || inspectMethod.description,
                      code: editCodeDraft || inspectMethod.code || '',
                      kind: inspectMethod.kind,
                      inputFields: inspectMethod.inputFields,
                      sdkDeps: inspectMethod.sdkDeps,
                      allowOverwriteOfficial: true,
                    })
                    setEditCodeDraft('')
                    setEditDescDraft('')
                    setInspectMethod(null)
                  } catch (err) {
                    setLaunchError(err instanceof Error ? err.message : String(err))
                  } finally {
                    setSavingMethod(false)
                  }
                }}
              >
                {savingMethod ? '保存中...' : '保存为新版本'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {shareModal.open ? (
        <SharePreviewModal
          instance={instance}
          snapshot={snapshot}
          api={api}
          initialMethodNames={shareModal.methodNames}
          onClose={() => setShareModal({ open: false })}
        />
      ) : null}

      {testRunModal.open ? (
        <div className="atb-modal-backdrop" onClick={() => setTestRunModal({ open: false, values: {} })}>
          <div className="atb-modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="atb-modal-head">
              <h2 className="atb-modal-title">
                发起试跑：{instance.name}
                {testRunModal.method ? `.${testRunModal.method.name}` : ''}
              </h2>
              <button
                type="button"
                className="atb-btn atb-btn-sm atb-btn-ghost"
                onClick={() => setTestRunModal({ open: false, values: {} })}
              >
                关闭
              </button>
            </div>
            <div className="atb-modal-body">
              {officialMethods.length > 1 ? (
                <div className="atb-field">
                  <label className="atb-label">选择要试跑的方法</label>
                  <select
                    className="atb-select"
                    value={testRunModal.method?.name ?? ''}
                    onChange={(e) => {
                      const next = officialMethods.find((m) => m.name === e.target.value)
                      const nextVals: Record<string, string> = {}
                      for (const f of next?.inputFields ?? []) {
                        nextVals[f.key] = f.defaultValue !== undefined ? String(f.defaultValue) : ''
                      }
                      setTestRunModal({ open: true, method: next, values: nextVals })
                    }}
                  >
                    {officialMethods.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name} — {m.description}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {(testRunModal.method?.inputFields?.length ? testRunModal.method.inputFields : template?.inputFields ?? []).map(
                (f) => (
                  <div key={f.key} className="atb-field">
                    <label className="atb-label">
                      {f.label} ({f.key}){f.required ? ' *' : ''}
                    </label>
                    <input
                      className="atb-input"
                      placeholder={f.placeholder || ''}
                      value={testRunModal.values[f.key] ?? ''}
                      onChange={(e) =>
                        setTestRunModal((prev) => ({
                          ...prev,
                          values: { ...prev.values, [f.key]: e.target.value },
                        }))
                      }
                    />
                  </div>
                ),
              )}
            </div>
            <div className="atb-modal-foot">
              <button type="button" className="atb-btn" onClick={() => setTestRunModal({ open: false, values: {} })}>
                取消
              </button>
              <button
                type="button"
                className="atb-btn atb-btn-primary"
                onClick={async () => {
                  const fields = testRunModal.method?.inputFields?.length
                    ? testRunModal.method.inputFields
                    : template?.inputFields ?? []
                  const parsedArgs: Record<string, unknown> = {}
                  for (const f of fields) {
                    const raw = testRunModal.values[f.key] ?? ''
                    if (raw === '' && !f.required) continue
                    if (f.type === 'number') parsedArgs[f.key] = Number(raw)
                    else if (f.type === 'boolean') parsedArgs[f.key] = raw === 'true'
                    else parsedArgs[f.key] = raw
                  }
                  const target = testRunModal.method
                  setTestRunModal({ open: false, values: {} })
                  setLaunchError(null)
                  try {
                    const run = await api.invoke({
                      instanceId: instance.id,
                      methodName: target?.name,
                      args: parsedArgs,
                      attribution: { agentClient: 'manual', taskTitle: `手动试跑 ${target?.name ?? instance.name}` },
                    })
                    setSectionTab('agents')
                    onSelectRun(run.runId)
                  } catch (err) {
                    setLaunchError(err instanceof Error ? err.message : String(err))
                  }
                }}
              >
                执行试跑
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Configurable Promotion Rule Modal */}
      {ruleModalOpen ? (
        <div className="atb-modal-backdrop" onClick={() => setRuleModalOpen(false)}>
          <div className="atb-modal" onClick={(e) => e.stopPropagation()}>
            <div className="atb-modal-head">
              <h2 className="atb-modal-title">配置临时区自动晋升规则</h2>
              <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={() => setRuleModalOpen(false)}>
                关闭
              </button>
            </div>
            <div className="atb-modal-body">
              <div className="atb-field-row">
                <div className="atb-field">
                  <label className="atb-label">最少有效复用次数</label>
                  <input
                    className="atb-input"
                    type="number"
                    min={1}
                    value={ruleDraft.minUsefulUses}
                    onChange={(e) => setRuleDraft({ ...ruleDraft, minUsefulUses: Math.max(1, Number(e.target.value)) })}
                  />
                </div>
                <div className="atb-field">
                  <label className="atb-label">最少独立 Agent 会话数</label>
                  <input
                    className="atb-input"
                    type="number"
                    min={1}
                    value={ruleDraft.minDistinctSessions}
                    onChange={(e) =>
                      setRuleDraft({ ...ruleDraft, minDistinctSessions: Math.max(1, Number(e.target.value)) })
                    }
                  />
                </div>
              </div>
              <div className="atb-field-row">
                <div className="atb-field">
                  <label className="atb-label">最低成功率 (0.1 - 1.0)</label>
                  <input
                    className="atb-input"
                    type="number"
                    step={0.05}
                    min={0.1}
                    max={1}
                    value={ruleDraft.minSuccessRate}
                    onChange={(e) =>
                      setRuleDraft({
                        ...ruleDraft,
                        minSuccessRate: Math.min(1, Math.max(0.1, Number(e.target.value))),
                      })
                    }
                  />
                </div>
                <div className="atb-field">
                  <label className="atb-label">长期未用自动归档天数</label>
                  <input
                    className="atb-input"
                    type="number"
                    min={1}
                    value={ruleDraft.staleExpireDays}
                    onChange={(e) =>
                      setRuleDraft({ ...ruleDraft, staleExpireDays: Math.max(1, Number(e.target.value)) })
                    }
                  />
                </div>
              </div>
              <div className="atb-field">
                <label className="atb-label">达标晋升方式</label>
                <select
                  className="atb-select"
                  value={ruleDraft.mode}
                  onChange={(e) => setRuleDraft({ ...ruleDraft, mode: e.target.value as 'auto' | 'manual_review' })}
                >
                  <option value="auto">全自动晋升（达标立刻转正，0 人工等待）</option>
                  <option value="manual_review">人工复核转正（达标标绿后点击转正）</option>
                </select>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={ruleDraft.autoCountOnSuccess}
                  onChange={(e) => setRuleDraft({ ...ruleDraft, autoCountOnSuccess: e.target.checked })}
                />
                <span className="atb-label">执行成功无报错时自动计有效复用 +1（免去 AI 额外调用 feedback）</span>
              </label>
            </div>
            <div className="atb-modal-foot">
              <button type="button" className="atb-btn" onClick={() => setRuleModalOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="atb-btn atb-btn-primary"
                onClick={async () => {
                  await api.updatePromotionPolicy(instance.id, ruleDraft)
                  setRuleModalOpen(false)
                }}
              >
                保存晋升规则
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
