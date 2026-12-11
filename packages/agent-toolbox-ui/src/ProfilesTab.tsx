import type { RiskLevel, ToolboxProfile, ToolboxSnapshot } from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'

interface ProfilesTabProps {
  snapshot: ToolboxSnapshot
  api: ToolboxClientApi
}

const RISK_RANK: Record<RiskLevel, number> = { low: 1, medium: 2, high: 3 }

export function ProfilesTab({ snapshot, api }: ProfilesTabProps) {
  const active = snapshot.activeProfile

  const accessibleInstances = snapshot.instances.filter((inst) => {
    if (!inst.enabled) return false
    const tpl = snapshot.templates.find((t) => t.id === inst.templateId)
    if (!tpl) return false
    if (active.allowedTemplateIds.length > 0 && !active.allowedTemplateIds.includes(tpl.id)) return false
    const risk = inst.riskOverride ?? tpl.riskLevel
    return RISK_RANK[risk] <= RISK_RANK[active.maxRiskLevel]
  })

  const updateActive = (patch: Partial<ToolboxProfile>) => {
    api.upsertProfile({ ...active, ...patch })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="atb-list">
        {snapshot.profiles.map((profile) => {
          const isCurrent = profile.id === snapshot.activeProfileId
          return (
            <div
              key={profile.id}
              className="atb-row"
              style={isCurrent ? { background: 'var(--atb-accent-soft)' } : undefined}
            >
              <div className="atb-row-top">
                <div className="atb-row-main">
                  <input
                    type="radio"
                    name="active-profile"
                    checked={isCurrent}
                    onChange={() => api.setActiveProfile(profile.id)}
                  />
                  <div>
                    <div className="atb-row-title">{profile.name}</div>
                    <div className="atb-hint">{profile.description}</div>
                  </div>
                </div>
                <span className="atb-hint">
                  最高允许风险：{profile.maxRiskLevel} · 暴露元工具：{profile.maxExposedTools} 个
                </span>
              </div>
            </div>
          )
        })}
      </div>

      <div className="atb-toolbar" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
        <div className="atb-row-title">当前模式护栏设置：{active.name}</div>
        <div className="atb-meta-line" style={{ gap: 20 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={active.requireApprovalForProd}
              onChange={(e) => updateActive({ requireApprovalForProd: e.target.checked })}
            />
            <span>生产环境 (prod) 强制人工审批</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={active.requireApprovalForHighRisk}
              onChange={(e) => updateActive({ requireApprovalForHighRisk: e.target.checked })}
            />
            <span>高风险 (high) 操作强制人工审批</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={active.restrictHostTools}
              onChange={(e) => updateActive({ restrictHostTools: e.target.checked })}
            />
            <span>在宿主 Agent 侧收敛无关杂乱工具</span>
          </label>
        </div>
      </div>

      <div className="atb-list">
        <div className="atb-row">
          <div className="atb-row-title">
            AI 上下文视角预览（防工具过载：无论目录里有多少工具，AI 始终只看到 {snapshot.exposedMetaTools.length} 个稳定元工具）
          </div>
          <div className="atb-hint">
            本地共享存储路径：<span className="atb-code">{snapshot.storagePath}</span>（DSH 与 Antigravity 自动共用此目录）
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10, marginTop: 6 }}>
            {snapshot.exposedMetaTools.map((tool) => (
              <div
                key={tool.name}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--atb-surface-2)',
                  border: '1px solid var(--atb-border)',
                }}
              >
                <div className="atb-code" style={{ display: 'inline-block', marginBottom: 4 }}>
                  {tool.name}
                </div>
                <div className="atb-hint">{tool.description}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="atb-row">
          <div className="atb-row-title">当前策略放行给 AI 的资源实例（{accessibleInstances.length} / {snapshot.instances.length}）</div>
          <div className="atb-meta-line">
            {accessibleInstances.length === 0 ? (
              <span>当前模式下没有放行的工具实例</span>
            ) : (
              accessibleInstances.map((i) => (
                <span key={i.id} className="atb-code">
                  {i.name} ({i.environment ?? 'default'})
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
