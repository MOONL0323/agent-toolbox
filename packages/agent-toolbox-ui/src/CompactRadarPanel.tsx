import { useEffect, useState } from 'react'
import type { ToolboxSnapshot } from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'
import { ApprovalCard } from './LiveRadarTab.js'

export interface CompactRadarPanelProps {
  api: ToolboxClientApi
  onOpenFullPanel?: () => void
}

export function CompactRadarPanel({ api, onOpenFullPanel }: CompactRadarPanelProps) {
  const [snapshot, setSnapshot] = useState<ToolboxSnapshot | null>(null)

  useEffect(() => {
    let active = true
    api.getSnapshot().then((s) => {
      if (active) setSnapshot(s)
    }).catch(() => {})
    const unsub = api.subscribe(
      (snap) => {
        if (active) setSnapshot(snap)
      },
      (run) => {
        if (!active) return
        setSnapshot((prev) => {
          if (!prev) return prev
          const exists = prev.runs.some((r) => r.runId === run.runId)
          const nextRuns = exists ? prev.runs.map((r) => (r.runId === run.runId ? run : r)) : [run, ...prev.runs]
          return {
            ...prev,
            runs: nextRuns,
            pendingApprovalsCount: nextRuns.filter((r) => r.status === 'awaiting_approval').length,
            activeRunsCount: nextRuns.filter((r) => r.status === 'running' || r.status === 'queued').length,
          }
        })
      },
    )
    return () => {
      active = false
      unsub()
    }
  }, [api])

  if (!snapshot) {
    return (
      <div className="atb-root">
        <div className="atb-empty">加载实时监控中...</div>
      </div>
    )
  }

  const pending = snapshot.runs.filter((r) => r.status === 'awaiting_approval')
  const recent = snapshot.runs.slice(0, 15)

  return (
    <div className="atb-root">
      <div className="atb-compact">
        <div className="atb-compact-head">
          <div>
            <div className="atb-row-title">实时工具调用</div>
            <div className="atb-hint">
              运行中 {snapshot.activeRunsCount} · 待审批 {snapshot.pendingApprovalsCount}
            </div>
          </div>
          {onOpenFullPanel ? (
            <button type="button" className="atb-btn atb-btn-sm" onClick={onOpenFullPanel}>
              管理目录
            </button>
          ) : null}
        </div>

        <div className="atb-field">
          <label className="atb-hint">当前生效场景模式</label>
          <select
            className="atb-select"
            value={snapshot.activeProfileId}
            onChange={(e) => api.setActiveProfile(e.target.value)}
          >
            {snapshot.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {pending.map((run) => (
          <ApprovalCard key={run.runId} run={run} api={api} />
        ))}

        <div className="atb-list">
          {recent.length === 0 ? (
            <div className="atb-empty" style={{ padding: '24px 12px' }}>
              尚无实时调用。AI 触发工具箱时将在此实时呈现。
            </div>
          ) : (
            recent.map((run) => (
              <div key={run.runId} className="atb-row" style={{ padding: '10px 12px' }}>
                <div className="atb-row-top">
                  <div className="atb-row-main">
                    <span className="atb-status-dot" data-status={run.status} />
                    <span className="atb-row-title" style={{ fontSize: 13 }}>
                      {run.instanceName}
                    </span>
                  </div>
                  <span className="atb-status-text" data-status={run.status} style={{ fontSize: 12 }}>
                    {run.progress}%
                  </span>
                </div>
                <div className="atb-hint">
                  {run.attribution.subagentName
                    ? `${run.attribution.agentClient}/${run.attribution.subagentName}`
                    : run.attribution.agentClient}
                  {' · '}
                  {run.currentStep}
                </div>
                <div className="atb-progress-track">
                  <div className="atb-progress-fill" data-status={run.status} style={{ width: `${run.progress}%` }} />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
