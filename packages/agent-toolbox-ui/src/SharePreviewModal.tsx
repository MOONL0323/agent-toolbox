import { useEffect, useState } from 'react'
import type { ShareRecord, ToolInstance, ToolboxSnapshot } from '@agent-toolbox/core'
import type { SharePreviewResult, ToolboxClientApi } from './api.js'

interface SharePreviewModalProps {
  instance: ToolInstance
  snapshot: ToolboxSnapshot
  api: ToolboxClientApi
  initialMethodNames?: string[]
  onClose: () => void
}

export function SharePreviewModal({
  instance,
  snapshot,
  api,
  initialMethodNames,
  onClose,
}: SharePreviewModalProps) {
  const [targetId, setTargetId] = useState(snapshot.sharePolicy.activeTargetId || snapshot.shareTargets[0]?.id || '')
  const [gitToolId, setGitToolId] = useState<string>('')
  const [shareType, setShareType] = useState<'new_tool' | 'incremental_methods'>(
    initialMethodNames && initialMethodNames.length > 0 ? 'incremental_methods' : 'new_tool',
  )
  const [selectedMethods, setSelectedMethods] = useState<string[]>(
    initialMethodNames && initialMethodNames.length > 0
      ? initialMethodNames
      : instance.methods.filter((m) => m.scope === 'official').map((m) => m.name),
  )
  const [mrState, setMrState] = useState<'draft' | 'ready'>('ready')
  const [valueSummary, setValueSummary] = useState('')
  const [dryRun, setDryRun] = useState(true)
  const [preview, setPreview] = useState<SharePreviewResult | null>(null)
  const [result, setResult] = useState<ShareRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refreshPreview = async () => {
    try {
      const res = await api.previewShare({
        instanceId: instance.id,
        shareType,
        triggerSource: 'manual',
        mrState,
        methodNames: selectedMethods,
        targetId: targetId || undefined,
        gitToolId: gitToolId || undefined,
        valueSummary: valueSummary || undefined,
      })
      setPreview(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    void refreshPreview()
  }, [targetId, gitToolId, shareType, mrState, selectedMethods.join(','), valueSummary])

  const toggleMethod = (name: string) => {
    setSelectedMethods((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]))
  }

  const handleSubmit = async () => {
    setBusy(true)
    setError(null)
    try {
      const rec = await api.shareToMr({
        instanceId: instance.id,
        shareType,
        triggerSource: 'manual',
        mrState,
        methodNames: selectedMethods,
        targetId: targetId || undefined,
        gitToolId: gitToolId || undefined,
        valueSummary: valueSummary || undefined,
        dryRun,
      })
      setResult(rec)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const allShareableMethods = instance.methods.filter((m) => m.scope !== 'archived')

  return (
    <div className="atb-modal-backdrop" onClick={onClose}>
      <div className="atb-modal" style={{ maxWidth: 740 }} onClick={(e) => e.stopPropagation()}>
        <div className="atb-modal-head">
          <div>
            <h2 className="atb-modal-title">共享经验并提交 MR — {instance.name}</h2>
            <p className="atb-hint" style={{ marginTop: 4 }}>
              一方法一文件原子提交，零合并冲突；推送前自动执行 4 层凭据脱敏与安全红线门禁。
            </p>
          </div>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="atb-modal-body">
          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">目标共享仓库</label>
              <select className="atb-select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                {snapshot.shareTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.repoUrl})
                  </option>
                ))}
              </select>
            </div>
            <div className="atb-field">
              <label className="atb-label">使用的 Git 平台工具（按域名自动匹配，可切换）</label>
              <select className="atb-select" value={gitToolId} onChange={(e) => setGitToolId(e.target.value)}>
                <option value="">
                  自动匹配：{preview?.matchedGitTool ? `${preview.matchedGitTool.toolName} (${preview.matchedGitTool.authorName ?? ''})` : '未匹配到 Git 工具'}
                </option>
                {(preview?.candidateGitTools ?? []).map((g) => (
                  <option key={g.toolId} value={g.toolId}>
                    {g.toolName} · {g.host} · {g.authorName ?? '未设作者'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">共享粒度</label>
              <select
                className="atb-select"
                value={shareType}
                onChange={(e) => setShareType(e.target.value === 'new_tool' ? 'new_tool' : 'incremental_methods')}
              >
                <option value="new_tool">全新工具包（含脱敏 tool.json + 勾选方法 + SDK）</option>
                <option value="incremental_methods">仅增量推送选定方法（不修改 tool.json，零冲突）</option>
              </select>
            </div>
            <div className="atb-field">
              <label className="atb-label">MR 状态</label>
              <select
                className="atb-select"
                value={mrState}
                onChange={(e) => setMrState(e.target.value === 'draft' ? 'draft' : 'ready')}
              >
                <option value="ready">Ready 正式 MR</option>
                <option value="draft">Draft 草稿 MR</option>
              </select>
            </div>
          </div>

          {allShareableMethods.length > 0 ? (
            <div className="atb-field">
              <label className="atb-label">勾选要包含的方法（支持手动提前分享临时区方法）</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                {allShareableMethods.map((m) => (
                  <label
                    key={m.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--atb-border)',
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedMethods.includes(m.name)}
                      onChange={() => toggleMethod(m.name)}
                    />
                    {m.name} ({m.scope})
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          <div className="atb-field">
            <label className="atb-label">核心价值说明（可选，留空自动生成）</label>
            <input
              className="atb-input"
              placeholder="简述这个工具/方法解决了什么研发痛点、替团队省了多少手工步骤..."
              value={valueSummary}
              onChange={(e) => setValueSummary(e.target.value)}
            />
          </div>

          {preview ? (
            <div className="atb-row" style={{ padding: 12, background: 'var(--atb-bg-subtle)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>
                  {preview.bundle.securityPassed ? '🛡️ 推前 4 层安全自检：通过 (0 风险)' : '❌ 推前安全门禁拦截！'}
                </strong>
                <span className="atb-code">{Object.keys(preview.bundle.files).length} 个原子文件</span>
              </div>
              {!preview.bundle.securityPassed ? (
                <div className="atb-error" style={{ marginBottom: 8 }}>
                  {preview.bundle.securityFindings.map((f, i) => (
                    <div key={i}>
                      [{f.rule}] {f.file}:{f.line} — {f.snippet}
                    </div>
                  ))}
                </div>
              ) : null}
              <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6 }}>{preview.bundle.mrTitle}</div>
              <pre
                style={{
                  maxHeight: 200,
                  overflowY: 'auto',
                  fontSize: 11,
                  whiteSpace: 'pre-wrap',
                  margin: 0,
                  opacity: 0.9,
                }}
              >
                {preview.bundle.mrBody}
              </pre>
            </div>
          ) : null}

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
            安全预演模式（Dry Run：生成完整 MR 记录与预填链接，不执行真实远端 git push）
          </label>

          {result ? (
            <div
              className="atb-row"
              style={{
                padding: 10,
                borderColor: result.status === 'created' || result.status === 'updated' ? '#059669' : '#dc2626',
              }}
            >
              <div>
                <strong>结果：{result.status}</strong> {result.error ? `— ${result.error}` : ''}
              </div>
              {result.mrUrl ? (
                <a className="atb-link" href={result.mrUrl} target="_blank" rel="noreferrer">
                  打开 MR 链接 ↗
                </a>
              ) : null}
            </div>
          ) : null}

          {error ? <div className="atb-error">{error}</div> : null}
        </div>

        <div className="atb-modal-foot">
          <button type="button" className="atb-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="atb-btn atb-btn-primary"
            disabled={busy || !preview?.bundle.securityPassed}
            onClick={handleSubmit}
          >
            {busy ? '处理中...' : dryRun ? '生成 MR 预演与链接' : '推送分支并创建 MR'}
          </button>
        </div>
      </div>
    </div>
  )
}
