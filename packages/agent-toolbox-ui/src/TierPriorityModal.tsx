import { useState } from 'react'
import type { TierTagConfig } from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'

interface TierPriorityModalProps {
  tierTags: TierTagConfig[]
  api: ToolboxClientApi
  onClose: () => void
}

const PRESET_COLORS = ['#7c3aed', '#2563eb', '#0891b2', '#4f46e5', '#059669', '#d97706', '#dc2626', '#64748b']

export function TierPriorityModal({ tierTags, api, onClose }: TierPriorityModalProps) {
  const [draft, setDraft] = useState<TierTagConfig[]>(() => tierTags.map((t) => ({ ...t })))
  const [newLabel, setNewLabel] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newColor, setNewColor] = useState('#059669')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= draft.length) return
    const next = [...draft]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    setDraft(next)
  }

  const handlePreset = async (preset: 'team_first' | 'official_first') => {
    setBusy(true)
    setError(null)
    try {
      const updated = await api.applyTierPriorityPreset(preset)
      setDraft(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleAddCustom = () => {
    const label = newLabel.trim()
    if (!label) {
      setError('请填写自定义标签名称')
      return
    }
    const id = `custom-${Date.now().toString(36).slice(-4)}`
    setDraft((prev) => [
      ...prev,
      {
        id,
        label,
        color: newColor,
        description: newDesc.trim() || '自定义归属标签',
        builtIn: false,
      },
    ])
    setNewLabel('')
    setNewDesc('')
    setError(null)
  }

  const handleRemove = (id: string) => {
    setDraft((prev) => prev.filter((t) => t.id !== id))
  }

  const handleSave = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.setTierTags(draft)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="atb-modal-backdrop" onClick={onClose}>
      <div className="atb-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="atb-modal-head">
          <div>
            <h2 className="atb-modal-title">工具归属标签与调用优先级</h2>
            <p className="atb-hint" style={{ marginTop: 4 }}>
              排名越靠前，Agent 调用 toolbox_discover 时越优先命中；高优正式方法命中时将自动折叠低优同类工具。
            </p>
          </div>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="atb-modal-body">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 }}>
            <span className="atb-hint">快速切换预设：</span>
            <button
              type="button"
              className="atb-btn atb-btn-sm"
              disabled={busy}
              onClick={() => handlePreset('team_first')}
            >
              团队最优先（默认：团队 &gt; 部门 &gt; 组织平台 &gt; 系统 &gt; 自定义）
            </button>
            <button
              type="button"
              className="atb-btn atb-btn-sm"
              disabled={busy}
              onClick={() => handlePreset('official_first')}
            >
              权威优先（系统 &gt; 组织平台 &gt; 部门 &gt; 团队 &gt; 自定义）
            </button>
          </div>

          <div className="atb-list" style={{ gap: 8 }}>
            {draft.map((tag, idx) => (
              <div
                key={tag.id}
                className="atb-row"
                style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span className="atb-code" style={{ fontWeight: 700, minWidth: 28 }}>
                    P{idx + 1}
                  </span>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: '2px 10px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#fff',
                      backgroundColor: tag.color,
                      flexShrink: 0,
                    }}
                  >
                    {tag.label}
                  </span>
                  <span className="atb-hint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {tag.description || tag.id}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="atb-btn atb-btn-sm"
                    disabled={idx === 0}
                    onClick={() => move(idx, -1)}
                    title="提升优先级"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="atb-btn atb-btn-sm"
                    disabled={idx === draft.length - 1}
                    onClick={() => move(idx, 1)}
                    title="降低优先级"
                  >
                    ↓
                  </button>
                  {!tag.builtIn ? (
                    <button
                      type="button"
                      className="atb-btn atb-btn-sm atb-btn-ghost"
                      onClick={() => handleRemove(tag.id)}
                    >
                      删除
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              marginTop: 8,
              padding: 12,
              borderRadius: 10,
              border: '1px dashed var(--atb-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div className="atb-label">新增自定义归属标签</div>
            <div className="atb-field-row">
              <input
                className="atb-input"
                placeholder="标签名称（如：订单组 / 核心专项 / 个人实验）"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
              />
              <input
                className="atb-input"
                placeholder="一句话说明（可选）"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="atb-hint">标签颜色：</span>
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColor(c)}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 999,
                      border: newColor === c ? '2px solid var(--atb-text)' : '1px solid transparent',
                      backgroundColor: c,
                      cursor: 'pointer',
                    }}
                    aria-label={`选择颜色 ${c}`}
                  />
                ))}
              </div>
              <button type="button" className="atb-btn atb-btn-sm" onClick={handleAddCustom}>
                + 添加到优先级列表
              </button>
            </div>
          </div>

          {error ? <div className="atb-error">{error}</div> : null}
        </div>

        <div className="atb-modal-foot">
          <button type="button" className="atb-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="atb-btn atb-btn-primary" disabled={busy} onClick={handleSave}>
            {busy ? '保存中...' : '保存优先级顺序'}
          </button>
        </div>
      </div>
    </div>
  )
}
