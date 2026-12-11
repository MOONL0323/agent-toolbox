import { useState } from 'react'
import type {
  HostToolPolicy,
  ToolboxSnapshot,
  ToolboxWorkflow,
  WorkflowChainStep,
  WorkflowMode,
} from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'

interface WorkflowStudioViewProps {
  snapshot: ToolboxSnapshot
  api: ToolboxClientApi
  onRunStarted?: (runId: string) => void
}

const MODE_META: Record<WorkflowMode, { label: string; color: string; hint: string }> = {
  strict_chain: {
    label: '严格顺序链',
    color: '#7c3aed',
    hint: '引擎状态机逐关发牌：先调 A 再调 B，禁止跳步，可插入 Agent 思考决策节点。',
  },
  scoped_toolset: {
    label: '工具白名单圈地',
    color: '#2563eb',
    hint: '仅开放圈定工具/标签，顺序由 Agent 自主决策，试图调用圈外工具将被引擎直接拦截。',
  },
  priority_only: {
    label: '优先级偏好',
    color: '#0891b2',
    hint: '不禁用任何兜底工具，仅临时将指定工具/层级标签置顶为 P0 优先推荐。',
  },
}

const HOST_POLICY_LABEL: Record<HostToolPolicy, string> = {
  relaxed: '放行原生工具',
  prefer_toolbox: '优先走工具箱',
  strict_sandbox: '严控仅工具箱',
}

export function WorkflowStudioView({ snapshot, api, onRunStarted }: WorkflowStudioViewProps) {
  const [editing, setEditing] = useState<ToolboxWorkflow | null | 'new'>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  const activeGlobalId = snapshot.activeGlobalWorkflowId ?? null
  const nonSystemTools = snapshot.instances.filter((i) => !i.isSystem)

  const handleActivate = async (wfId: string) => {
    setBusyId(wfId)
    setStatusMsg(null)
    try {
      await api.activateWorkflow(wfId)
      setStatusMsg('已将该工作流设为全局激活，所有新会话将自动遵循其约束与优先级！')
    } finally {
      setBusyId(null)
    }
  }

  const handleDeactivate = async () => {
    setBusyId('deactivate')
    try {
      await api.deactivateWorkflow()
      setStatusMsg('已退出全局激活工作流，恢复默认标签优先级顺序。')
    } finally {
      setBusyId(null)
    }
  }

  const handleRunChain = async (wf: ToolboxWorkflow) => {
    setBusyId(wf.id)
    setStatusMsg(null)
    try {
      const run = await api.invoke({
        instanceId: 'sys-workflow-studio',
        methodName: 'run_workflow',
        args: { workflowId: wf.id },
        attribution: { agentClient: 'manual', taskTitle: `运行工作流「${wf.name}」` },
      })
      onRunStarted?.(run.runId)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div
        className="atb-row"
        style={{
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>
            自定义工作流编排中心 <span className="atb-code">/toolbox-workflow</span>
          </div>
          <div className="atb-hint" style={{ marginTop: 4 }}>
            支持 3 种编排自由度：严格顺序链（状态机防跳步）、白名单圈地（只用指定工具）、优先级偏好（仅重排优先级）。
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {activeGlobalId ? (
            <button
              type="button"
              className="atb-btn atb-btn-sm"
              disabled={busyId !== null}
              onClick={handleDeactivate}
            >
              退出当前激活工作流
            </button>
          ) : null}
          <button
            type="button"
            className="atb-btn atb-btn-sm atb-btn-primary"
            onClick={() => setEditing('new')}
          >
            + 新建工作流
          </button>
        </div>
      </div>

      {statusMsg ? (
        <div className="atb-hint" style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--atb-bg-subtle)' }}>
          {statusMsg}
        </div>
      ) : null}

      <div className="atb-list">
        {snapshot.workflows.length === 0 ? (
          <div className="atb-empty">暂无工作流。点击右上角「+ 新建工作流」，或在对话中输入 /toolbox-workflow 让 AI 帮你创建。</div>
        ) : (
          snapshot.workflows.map((wf) => {
            const meta = MODE_META[wf.mode]
            const isActive = activeGlobalId === wf.id
            return (
              <div
                key={wf.id}
                className="atb-row"
                style={{
                  borderColor: isActive ? meta.color : undefined,
                  boxShadow: isActive ? `0 0 0 1px ${meta.color}` : undefined,
                }}
              >
                <div className="atb-row-top">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15 }}>{wf.name}</strong>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          color: '#fff',
                          backgroundColor: meta.color,
                        }}
                      >
                        {meta.label}
                      </span>
                      <span className="atb-count-pill">{HOST_POLICY_LABEL[wf.hostToolPolicy]}</span>
                      {isActive ? (
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                            background: '#dcfce7',
                            color: '#166534',
                          }}
                        >
                          ● 全局生效中
                        </span>
                      ) : null}
                    </div>
                    <div className="atb-hint">{wf.description || meta.hint}</div>
                  </div>

                  <div className="atb-toolbar-group">
                    {isActive ? (
                      <button
                        type="button"
                        className="atb-btn atb-btn-sm"
                        disabled={busyId !== null}
                        onClick={handleDeactivate}
                      >
                        停用
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="atb-btn atb-btn-sm atb-btn-primary"
                        disabled={busyId !== null}
                        onClick={() => handleActivate(wf.id)}
                      >
                        激活生效
                      </button>
                    )}
                    {wf.mode === 'strict_chain' && wf.steps.length > 0 ? (
                      <button
                        type="button"
                        className="atb-btn atb-btn-sm"
                        disabled={busyId !== null}
                        onClick={() => handleRunChain(wf)}
                      >
                        立即执行
                      </button>
                    ) : null}
                    <button type="button" className="atb-btn atb-btn-sm" onClick={() => setEditing(wf)}>
                      编辑
                    </button>
                    <button
                      type="button"
                      className="atb-btn atb-btn-sm atb-btn-ghost"
                      onClick={() => {
                        if (window.confirm(`确认删除工作流「${wf.name}」吗？`)) {
                          void api.deleteWorkflow(wf.id)
                        }
                      }}
                    >
                      删除
                    </button>
                  </div>
                </div>

                {wf.mode === 'strict_chain' && wf.steps.length > 0 ? (
                  <div className="atb-meta-line" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                    {wf.steps.map((s, idx) => {
                      const inst = snapshot.instances.find((i) => i.id === s.instanceId)
                      return (
                        <span key={s.id} className="atb-code">
                          {idx + 1}. {inst?.name ?? s.instanceId}
                          {s.methodName ? `.${s.methodName}` : ''}
                          {s.agentDecisionAfter ? ' [AI决策点]' : ''}
                        </span>
                      )
                    })}
                  </div>
                ) : null}

                {wf.mode === 'scoped_toolset' ? (
                  <div className="atb-meta-line" style={{ marginTop: 8 }}>
                    <span>
                      白名单工具：
                      {wf.allowedInstanceIds.length > 0
                        ? wf.allowedInstanceIds
                            .map((id) => snapshot.instances.find((i) => i.id === id)?.name ?? id)
                            .join('、')
                        : '按层级标签过滤'}
                    </span>
                    {wf.allowedTierTagIds.length > 0 ? (
                      <span>
                        允许标签：
                        {wf.allowedTierTagIds
                          .map((tid) => snapshot.tierTags.find((t) => t.id === tid)?.label ?? tid)
                          .join('、')}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {wf.mode === 'priority_only' ? (
                  <div className="atb-meta-line" style={{ marginTop: 8 }}>
                    {wf.priorityInstanceIds.length > 0 ? (
                      <span>
                        P0 置顶工具：
                        {wf.priorityInstanceIds
                          .map((id, i) => `#${i + 1} ${snapshot.instances.find((x) => x.id === id)?.name ?? id}`)
                          .join(' > ')}
                      </span>
                    ) : null}
                    {wf.priorityTierTagIds.length > 0 ? (
                      <span>
                        优先层级：
                        {wf.priorityTierTagIds
                          .map((tid) => snapshot.tierTags.find((t) => t.id === tid)?.label ?? tid)
                          .join(' > ')}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>

      {editing !== null ? (
        <WorkflowEditorModal
          initial={editing === 'new' ? null : editing}
          tools={nonSystemTools}
          tierTags={snapshot.tierTags}
          onClose={() => setEditing(null)}
          onSave={async (wf) => {
            await api.upsertWorkflow(wf)
            setEditing(null)
          }}
        />
      ) : null}
    </div>
  )
}

interface WorkflowEditorModalProps {
  initial: ToolboxWorkflow | null
  tools: ToolboxSnapshot['instances']
  tierTags: ToolboxSnapshot['tierTags']
  onClose: () => void
  onSave: (wf: Omit<ToolboxWorkflow, 'createdAt' | 'updatedAt'> & { createdAt?: string }) => Promise<void>
}

function WorkflowEditorModal({ initial, tools, tierTags, onClose, onSave }: WorkflowEditorModalProps) {
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [mode, setMode] = useState<WorkflowMode>(initial?.mode ?? 'strict_chain')
  const [hostToolPolicy, setHostToolPolicy] = useState<HostToolPolicy>(initial?.hostToolPolicy ?? 'prefer_toolbox')
  const [steps, setSteps] = useState<WorkflowChainStep[]>(initial?.steps ?? [])
  const [allowedInstanceIds, setAllowedInstanceIds] = useState<string[]>(initial?.allowedInstanceIds ?? [])
  const [allowedTierTagIds, setAllowedTierTagIds] = useState<string[]>(initial?.allowedTierTagIds ?? [])
  const [priorityInstanceIds, setPriorityInstanceIds] = useState<string[]>(initial?.priorityInstanceIds ?? [])
  const [priorityTierTagIds, setPriorityTierTagIds] = useState<string[]>(initial?.priorityTierTagIds ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggleIn = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  }

  const addStep = () => {
    const first = tools[0]
    if (!first) return
    const firstMethod = first.methods.find((m) => m.scope === 'official')?.name
    setSteps((prev) => [
      ...prev,
      {
        id: `st-${Date.now().toString(36).slice(-4)}`,
        label: `步骤 ${prev.length + 1}：${first.name}`,
        instanceId: first.id,
        methodName: firstMethod,
        agentDecisionAfter: false,
      },
    ])
  }

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('请填写工作流名称')
      return
    }
    if (mode === 'strict_chain' && steps.length === 0) {
      setError('严格顺序链模式至少需要添加 1 个调用步骤')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSave({
        id: initial?.id ?? '',
        name: name.trim(),
        description: description.trim() || MODE_META[mode].hint,
        mode,
        steps,
        allowedInstanceIds,
        allowedTierTagIds,
        allowedTags: initial?.allowedTags ?? [],
        priorityInstanceIds,
        priorityTierTagIds,
        hostToolPolicy,
        isDemo: false,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="atb-modal-backdrop" onClick={onClose}>
      <div className="atb-modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="atb-modal-head">
          <h2 className="atb-modal-title">{initial ? '编辑工作流' : '新建自定义工作流'}</h2>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="atb-modal-body">
          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">工作流名称 *</label>
              <input
                className="atb-input"
                placeholder="例如：订单预发 SOP / 支付故障只读排障"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="atb-field">
              <label className="atb-label">编排自由度模式</label>
              <select className="atb-select" value={mode} onChange={(e) => setMode(e.target.value as WorkflowMode)}>
                <option value="strict_chain">严格顺序链（先调谁再调谁，防跳步）</option>
                <option value="scoped_toolset">工具白名单圈地（只用选定工具，顺序自治）</option>
                <option value="priority_only">仅优先级偏好（不禁用兜底，临时置顶优先级）</option>
              </select>
            </div>
          </div>

          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">用途说明</label>
              <input
                className="atb-input"
                placeholder={MODE_META[mode].hint}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="atb-field">
              <label className="atb-label">宿主工具约束（防 Agent 绕过工具箱）</label>
              <select
                className="atb-select"
                value={hostToolPolicy}
                onChange={(e) => setHostToolPolicy(e.target.value as HostToolPolicy)}
              >
                <option value="relaxed">放行原生工具（仅上下文提醒优先用工具箱）</option>
                <option value="prefer_toolbox">优先工具箱（推荐）</option>
                <option value="strict_sandbox">严控沙盒（屏蔽宿主无关工具）</option>
              </select>
            </div>
          </div>

          {mode === 'strict_chain' ? (
            <div className="atb-field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label className="atb-label">调用顺序步骤（按顺序执行，引擎状态机防跳步）</label>
                <button type="button" className="atb-btn atb-btn-sm" onClick={addStep}>
                  + 添加步骤
                </button>
              </div>
              <div className="atb-list" style={{ gap: 8, marginTop: 6 }}>
                {steps.map((st, idx) => {
                  const inst = tools.find((t) => t.id === st.instanceId)
                  const methods = inst?.methods.filter((m) => m.scope !== 'archived') ?? []
                  return (
                    <div key={st.id} className="atb-row" style={{ padding: 10 }}>
                      <div className="atb-field-row">
                        <select
                          className="atb-select"
                          value={st.instanceId}
                          onChange={(e) => {
                            const nextInst = tools.find((t) => t.id === e.target.value)
                            const nextMethod = nextInst?.methods.find((m) => m.scope === 'official')?.name
                            setSteps((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      instanceId: e.target.value,
                                      methodName: nextMethod,
                                      label: `步骤 ${idx + 1}：${nextInst?.name ?? e.target.value}`,
                                    }
                                  : x,
                              ),
                            )
                          }}
                        >
                          {tools.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.id})
                            </option>
                          ))}
                        </select>
                        <select
                          className="atb-select"
                          value={st.methodName ?? ''}
                          onChange={(e) =>
                            setSteps((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, methodName: e.target.value || undefined } : x)),
                            )
                          }
                        >
                          <option value="">默认正式方法</option>
                          {methods.map((m) => (
                            <option key={m.id} value={m.name}>
                              {m.name} ({m.scope})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(st.agentDecisionAfter)}
                            onChange={(e) =>
                              setSteps((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, agentDecisionAfter: e.target.checked } : x)),
                              )
                            }
                          />
                          此步完成后暂停交由 Agent 思考决策下一步
                        </label>
                        <button
                          type="button"
                          className="atb-btn atb-btn-sm atb-btn-ghost"
                          onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}

          {mode === 'scoped_toolset' ? (
            <>
              <div className="atb-field">
                <label className="atb-label">划定允许使用的工具白名单（仅这些工具对 Agent 可见可调）</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {tools.map((t) => (
                    <label
                      key={t.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--atb-border)',
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={allowedInstanceIds.includes(t.id)}
                        onChange={() => toggleIn(allowedInstanceIds, t.id, setAllowedInstanceIds)}
                      />
                      {t.name}
                    </label>
                  ))}
                </div>
              </div>
              <div className="atb-field">
                <label className="atb-label">或按归属层级标签圈选（可选）</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {tierTags.map((tag) => (
                    <label
                      key={tag.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--atb-border)',
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={allowedTierTagIds.includes(tag.id)}
                        onChange={() => toggleIn(allowedTierTagIds, tag.id, setAllowedTierTagIds)}
                      />
                      {tag.label}
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {mode === 'priority_only' ? (
            <>
              <div className="atb-field">
                <label className="atb-label">勾选需要置顶为 P0 的优先工具（按勾选顺序排 P0-1, P0-2...）</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {tools.map((t) => {
                    const rank = priorityInstanceIds.indexOf(t.id)
                    return (
                      <label
                        key={t.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '4px 10px',
                          borderRadius: 8,
                          border: '1px solid var(--atb-border)',
                          cursor: 'pointer',
                          fontSize: 12,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={rank >= 0}
                          onChange={() => toggleIn(priorityInstanceIds, t.id, setPriorityInstanceIds)}
                        />
                        {rank >= 0 ? `[P0-${rank + 1}] ` : ''}
                        {t.name}
                      </label>
                    )
                  })}
                </div>
              </div>
              <div className="atb-field">
                <label className="atb-label">或临时提权的归属层级标签</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {tierTags.map((tag) => (
                    <label
                      key={tag.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--atb-border)',
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={priorityTierTagIds.includes(tag.id)}
                        onChange={() => toggleIn(priorityTierTagIds, tag.id, setPriorityTierTagIds)}
                      />
                      {tag.label}
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {error ? <div className="atb-error">{error}</div> : null}
        </div>

        <div className="atb-modal-foot">
          <button type="button" className="atb-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="atb-btn atb-btn-primary" disabled={saving} onClick={handleSubmit}>
            {saving ? '保存中...' : '保存工作流'}
          </button>
        </div>
      </div>
    </div>
  )
}
