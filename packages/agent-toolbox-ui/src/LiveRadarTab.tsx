import { useMemo, useState } from 'react'
import type { ExecutionRecord, ToolboxSnapshot } from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'

const STATUS_LABEL: Record<ExecutionRecord['status'], string> = {
  queued: '排队中',
  awaiting_approval: '等待人工审批',
  running: '执行中',
  succeeded: '已完成',
  failed: '执行失败',
  rejected: '已拒绝',
  cancelled: '已中止',
}

function formatAgentSource(run: ExecutionRecord): string {
  const { agentClient, subagentName, agentLabel } = run.attribution
  if (agentLabel) return agentLabel
  const clientName =
    agentClient === 'dsh'
      ? 'DSH'
      : agentClient === 'antigravity'
        ? 'Antigravity'
        : agentClient === 'manual'
          ? '手动调试'
          : agentClient
  return subagentName ? `${clientName} · 子Agent(${subagentName})` : `${clientName} 主会话`
}

function formatDuration(run: ExecutionRecord): string {
  if (run.durationMs !== undefined) {
    return run.durationMs < 1000 ? `${run.durationMs}ms` : `${(run.durationMs / 1000).toFixed(1)}s`
  }
  const elapsed = Math.max(0, Date.now() - Date.parse(run.startedAt))
  return `${(elapsed / 1000).toFixed(1)}s`
}

interface ApprovalCardProps {
  run: ExecutionRecord
  api: ToolboxClientApi
}

export function ApprovalCard({ run, api }: ApprovalCardProps) {
  const [editing, setEditing] = useState(false)
  const [argsDraft, setArgsDraft] = useState(() => JSON.stringify(run.args, null, 2))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handleApprove = async () => {
    setError(null)
    let editedArgs: Record<string, unknown> | undefined
    if (editing) {
      try {
        editedArgs = JSON.parse(argsDraft) as Record<string, unknown>
      } catch {
        setError('参数 JSON 格式无效，请检查后再批准')
        return
      }
    }
    setBusy(true)
    try {
      await api.resolveApproval(run.runId, {
        approved: true,
        editedArgs,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleReject = async () => {
    setBusy(true)
    try {
      await api.resolveApproval(run.runId, {
        approved: false,
        reason: '操作员在控制面拒绝了此次高危调用',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="atb-approval-box">
      <div className="atb-approval-head">
        <div>
          <div className="atb-approval-title">
            待审批：{formatAgentSource(run)} 请求执行「{run.instanceName}」
            {run.environment ? ` (${run.environment})` : ''}
          </div>
          <div className="atb-hint">{run.approvalReason ?? '高风险工具调用需要人工确认'}</div>
        </div>
        <div className="atb-toolbar-group">
          <button type="button" className="atb-btn atb-btn-sm" onClick={() => setEditing((v) => !v)} disabled={busy}>
            {editing ? '取消改参' : '修改参数'}
          </button>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-danger" onClick={handleReject} disabled={busy}>
            拒绝
          </button>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-primary" onClick={handleApprove} disabled={busy}>
            批准执行
          </button>
        </div>
      </div>

      {editing ? (
        <div className="atb-field">
          <textarea
            className="atb-textarea"
            value={argsDraft}
            onChange={(e) => setArgsDraft(e.target.value)}
            aria-label="编辑审批参数"
          />
          {error ? <div className="atb-hint" style={{ color: 'var(--atb-error)' }}>{error}</div> : null}
        </div>
      ) : (
        <div className="atb-log-box" style={{ maxHeight: 110 }}>
          {JSON.stringify(run.args, null, 2)}
        </div>
      )}
    </div>
  )
}

interface LiveRadarTabProps {
  snapshot: ToolboxSnapshot
  api: ToolboxClientApi
  onOpenToolDetail?: (instanceId: string) => void
}

export function LiveRadarTab({ snapshot, api, onOpenToolDetail }: LiveRadarTabProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'approval' | 'done'>('all')
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null)
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>(
    () => snapshot.instances.find((i) => i.enabled)?.id ?? '',
  )
  const [simAgent, setSimAgent] = useState<'dsh-main' | 'dsh-sub' | 'antigravity'>('dsh-sub')
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState<string | null>(null)

  const enabledInstances = useMemo(() => snapshot.instances.filter((i) => i.enabled), [snapshot.instances])
  const pendingApprovals = useMemo(
    () => snapshot.runs.filter((r) => r.status === 'awaiting_approval'),
    [snapshot.runs],
  )

  const filteredRuns = useMemo(() => {
    return snapshot.runs.filter((run) => {
      if (filter === 'active') return run.status === 'running' || run.status === 'queued'
      if (filter === 'approval') return run.status === 'awaiting_approval'
      if (filter === 'done') {
        return run.status === 'succeeded' || run.status === 'failed' || run.status === 'rejected' || run.status === 'cancelled'
      }
      return true
    })
  }, [snapshot.runs, filter])

  const effectiveInstanceId = enabledInstances.some((i) => i.id === selectedInstanceId)
    ? selectedInstanceId
    : (enabledInstances[0]?.id ?? '')

  const handleSimulate = async () => {
    if (!effectiveInstanceId) return
    setLaunchError(null)
    setLaunching(true)
    const inst = snapshot.instances.find((i) => i.id === effectiveInstanceId)
    const tpl = snapshot.templates.find((t) => t.id === inst?.templateId)
    const defaultArgs: Record<string, unknown> = {}
    for (const field of tpl?.inputFields ?? []) {
      if (field.defaultValue !== undefined) defaultArgs[field.key] = field.defaultValue
      else if (field.required) defaultArgs[field.key] = field.placeholder ?? 'test'
    }
    const attribution =
      simAgent === 'dsh-sub'
        ? { agentClient: 'dsh' as const, subagentName: 'release-bot' }
        : simAgent === 'antigravity'
          ? { agentClient: 'antigravity' as const, subagentName: 'backend-agent' }
          : { agentClient: 'dsh' as const }

    // Fire asynchronously so awaiting_approval runs immediately render in the UI without blocking button state
    api
      .invoke({ instanceId: effectiveInstanceId, args: defaultArgs, attribution })
      .catch((err: unknown) => {
        setLaunchError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        setLaunching(false)
      })
    setTimeout(() => setLaunching(false), 300)
  }

  return (
    <div>
      {pendingApprovals.map((run) => (
        <ApprovalCard key={run.runId} run={run} api={api} />
      ))}

      <div className="atb-toolbar">
        <div className="atb-toolbar-group">
          <div className="atb-segmented" role="tablist" aria-label="运行状态筛选">
            <button type="button" className="atb-seg-btn" data-active={filter === 'all'} onClick={() => setFilter('all')}>
              全部 ({snapshot.runs.length})
            </button>
            <button type="button" className="atb-seg-btn" data-active={filter === 'active'} onClick={() => setFilter('active')}>
              进行中 ({snapshot.activeRunsCount})
            </button>
            <button type="button" className="atb-seg-btn" data-active={filter === 'approval'} onClick={() => setFilter('approval')}>
              待审批 ({snapshot.pendingApprovalsCount})
            </button>
            <button type="button" className="atb-seg-btn" data-active={filter === 'done'} onClick={() => setFilter('done')}>
              已完成
            </button>
          </div>
          {snapshot.runs.length > 0 ? (
            <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={() => api.clearRuns()}>
              清空历史
            </button>
          ) : null}
        </div>

        <div className="atb-toolbar-group">
          <select
            className="atb-select"
            value={effectiveInstanceId}
            onChange={(e) => setSelectedInstanceId(e.target.value)}
            aria-label="选择试跑工具实例"
          >
            {enabledInstances.map((inst) => (
              <option key={inst.id} value={inst.id}>
                {inst.name}{inst.environment ? ` [${inst.environment}]` : ''}
              </option>
            ))}
          </select>
          <select
            className="atb-select"
            value={simAgent}
            onChange={(e) => setSimAgent(e.target.value as 'dsh-main' | 'dsh-sub' | 'antigravity')}
            aria-label="模拟调用来源 Agent"
          >
            <option value="dsh-sub">模拟来源：DSH 子 Agent</option>
            <option value="dsh-main">模拟来源：DSH 主会话</option>
            <option value="antigravity">模拟来源：Antigravity</option>
          </select>
          <button
            type="button"
            className="atb-btn atb-btn-sm atb-btn-primary"
            disabled={!effectiveInstanceId || launching}
            onClick={handleSimulate}
          >
            发起试跑
          </button>
        </div>
      </div>

      {launchError ? (
        <div className="atb-approval-box" style={{ borderColor: 'var(--atb-error)', background: 'var(--atb-error-soft)' }}>
          <div className="atb-approval-title" style={{ color: 'var(--atb-error)' }}>调用被策略拦截：{launchError}</div>
        </div>
      ) : null}

      <div className="atb-list">
        {filteredRuns.length === 0 ? (
          <div className="atb-empty">
            当前暂无工具执行记录。你可以直接在对话中让 AI 调用工具箱，或点击上方「发起试跑」实时体验部署进度与审批流。
          </div>
        ) : (
          filteredRuns.map((run) => {
            const isExpanded = expandedRunId === run.runId || run.status === 'running'
            return (
              <div key={run.runId} className="atb-row">
                <div className="atb-row-top">
                  <div className="atb-row-main">
                    <span className="atb-status-dot" data-status={run.status} />
                    {onOpenToolDetail ? (
                      <button
                        type="button"
                        className="atb-row-title-btn"
                        onClick={() => onOpenToolDetail(run.instanceId)}
                      >
                        {run.instanceName}
                      </button>
                    ) : (
                      <span className="atb-row-title">{run.instanceName}</span>
                    )}
                    <span className="atb-status-text" data-status={run.status}>
                      {STATUS_LABEL[run.status]}
                    </span>
                    <span className="atb-hint">{run.currentStep}</span>
                  </div>
                  <div className="atb-toolbar-group">
                    <span className="atb-hint">{formatDuration(run)}</span>
                    {run.externalUrl ? (
                      <a
                        className="atb-btn atb-btn-sm"
                        href={run.externalUrl}
                        target="_blank"
                        rel="noreferrer"
                        style={{ textDecoration: 'none' }}
                      >
                        打开外链 ↗
                      </a>
                    ) : null}
                    {run.status === 'running' || run.status === 'awaiting_approval' ? (
                      <button
                        type="button"
                        className="atb-btn atb-btn-sm atb-btn-danger"
                        onClick={() => api.cancelRun(run.runId)}
                      >
                        中止
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="atb-btn atb-btn-sm atb-btn-ghost"
                      onClick={() => setExpandedRunId(expandedRunId === run.runId ? null : run.runId)}
                    >
                      {isExpanded ? '收起日志' : `日志 (${run.logs.length})`}
                    </button>
                  </div>
                </div>

                <div className="atb-meta-line">
                  <span>调用方：{formatAgentSource(run)}</span>
                  {run.service ? <span>服务：{run.service}</span> : null}
                  {run.environment ? <span>环境：{run.environment}</span> : null}
                  <span>分类：{run.category}</span>
                  {run.approvedBy ? <span>审批人：{run.approvedBy}</span> : null}
                  {run.attribution.parentCallId ? <span>编排子步骤</span> : null}
                </div>

                <div className="atb-progress-track" aria-label={`进度 ${run.progress}%`}>
                  <div
                    className="atb-progress-fill"
                    data-status={run.status}
                    style={{ width: `${Math.max(run.status === 'running' ? 12 : 0, run.progress)}%` }}
                  />
                </div>

                {isExpanded ? (
                  <div className="atb-log-box">
                    {run.logs.map((line, idx) => (
                      <div key={idx} className="atb-log-line" data-level={line.level}>
                        [{line.timestamp.slice(11, 19)}] {line.message}
                      </div>
                    ))}
                    {run.output !== undefined ? (
                      <div className="atb-log-line" style={{ marginTop: 8, opacity: 0.9 }}>
                        --- 返回摘要 ---{'\n'}
                        {typeof run.output === 'string' ? run.output : JSON.stringify(run.output, null, 2)}
                      </div>
                    ) : null}
                    {run.error ? (
                      <div className="atb-log-line" data-level="error" style={{ marginTop: 6 }}>
                        ERROR: {run.error}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
