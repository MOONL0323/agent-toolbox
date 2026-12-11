import { useEffect, useState } from 'react'
import type { SharePolicy, ShareRecord, ShareTargetConfig, ToolboxSnapshot } from '@agent-toolbox/core'
import type { GitEnvironmentScanResult, ToolboxClientApi } from './api.js'

interface GitShareStudioViewProps {
  snapshot: ToolboxSnapshot
  api: ToolboxClientApi
  onOpenAddGitTool?: () => void
}

export function GitShareStudioView({ snapshot, api, onOpenAddGitTool }: GitShareStudioViewProps) {
  const [scan, setScan] = useState<GitEnvironmentScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [newTargetName, setNewTargetName] = useState('')
  const [newTargetUrl, setNewTargetUrl] = useState('')
  const [newTargetBranch, setNewTargetBranch] = useState('main')
  const [expandedRecord, setExpandedRecord] = useState<ShareRecord | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const activeTarget =
    snapshot.shareTargets.find((t) => t.id === snapshot.sharePolicy.activeTargetId) ?? snapshot.shareTargets[0]

  const runScan = async (repoUrl?: string) => {
    setScanning(true)
    try {
      const res = await api.scanGitEnvironment(repoUrl ?? activeTarget?.repoUrl)
      setScan(res)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err))
    } finally {
      setScanning(false)
    }
  }

  useEffect(() => {
    void runScan(activeTarget?.repoUrl)
  }, [activeTarget?.repoUrl, snapshot.instances.length])

  const handleSaveTarget = async () => {
    if (!newTargetUrl.trim()) {
      setNotice('请填写目标 Git 仓库地址（支持 GitHub / 自托管 GitLab / Gitea SSH 或 HTTPS 地址）')
      return
    }
    const created = await api.upsertShareTarget({
      id: '',
      name: newTargetName.trim() || '自定义共享仓',
      repoUrl: newTargetUrl.trim(),
      baseBranch: newTargetBranch.trim() || 'main',
      enabled: true,
    })
    await api.updateSharePolicy({ activeTargetId: created.id })
    setNewTargetName('')
    setNewTargetUrl('')
    setNotice(`已添加并切换到目标仓库「${created.name}」`)
  }

  const updatePolicy = async (patch: Partial<SharePolicy>) => {
    await api.updateSharePolicy(patch)
    setNotice('经验共享触发策略已更新')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Active Target Repository & Matched Git Platform Tool */}
      <div className="atb-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 15 }}>
              共享目标仓库 & 自动匹配 Git 平台工具 <span className="atb-code">/toolbox-share</span>
            </div>
            <div className="atb-hint" style={{ marginTop: 4 }}>
              直接复用工具箱内已注册的 Git 平台工具（按目标仓域名自动匹配其平台、SSH Key、API Token 与提交人身份），零重复配置。
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="atb-btn atb-btn-sm" disabled={scanning} onClick={() => runScan()}>
              {scanning ? '扫描中...' : '重新扫描 SSH & Git 工具'}
            </button>
            {onOpenAddGitTool ? (
              <button type="button" className="atb-btn atb-btn-sm atb-btn-primary" onClick={onOpenAddGitTool}>
                + 添加 Git 平台工具
              </button>
            ) : null}
          </div>
        </div>

        <div className="atb-field-row">
          <div className="atb-field">
            <label className="atb-label">当前推送目标仓库（支持 GitHub / GitLab / Gitea 随时切换）</label>
            <select
              className="atb-select"
              value={snapshot.sharePolicy.activeTargetId}
              onChange={(e) => updatePolicy({ activeTargetId: e.target.value })}
            >
              {snapshot.shareTargets.map((t: ShareTargetConfig) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.repoUrl} · {t.baseBranch})
                </option>
              ))}
            </select>
          </div>
          <div className="atb-field">
            <label className="atb-label">自动触发建 MR 状态（可自由配置，默认草稿）</label>
            <select
              className="atb-select"
              value={snapshot.sharePolicy.autoMrState}
              onChange={(e) => updatePolicy({ autoMrState: e.target.value === 'ready' ? 'ready' : 'draft' })}
            >
              <option value="draft">Draft 草稿 MR（默认，本人确认后点 Ready）</option>
              <option value="ready">Ready 正式 MR（直接进入团队 Review）</option>
            </select>
          </div>
        </div>

        {/* Matched Git Platform Tool Card */}
        <div
          className="atb-row"
          style={{
            padding: 12,
            background: 'var(--atb-bg-subtle)',
            borderColor: scan && scan.matchedGitTools.length > 0 ? '#059669' : 'var(--atb-border)',
          }}
        >
          {scan && scan.matchedGitTools.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>
                ✅ 已自动匹配工具箱中的 Git 平台工具：{scan.matchedGitTools[0].toolName}
                <span className="atb-hint" style={{ marginLeft: 8, fontWeight: 400 }}>
                  （{scan.matchedGitTools[0].matchReason}）
                </span>
              </div>
              <div className="atb-meta-line">
                <span>平台：{scan.matchedGitTools[0].platform} ({scan.matchedGitTools[0].host})</span>
                <span>SSH Key：{scan.matchedGitTools[0].sshKeyPath || '默认 SSH'}</span>
                <span>
                  API Token：{scan.matchedGitTools[0].apiTokenEnvVar || '未声明'}{' '}
                  {scan.matchedGitTools[0].apiTokenConfigured ? '(已就绪)' : '(未在环境检测到)'}
                </span>
                <span>
                  提交人：{scan.matchedGitTools[0].authorName || '未设置'} &lt;{scan.matchedGitTools[0].authorEmail || ''}&gt;
                </span>
              </div>
            </div>
          ) : (
            <div className="atb-hint">
              尚未在工具箱中匹配到与 <code>{activeTarget?.repoUrl}</code> 同域名的 Git 平台工具。点击右上角「+ 添加 Git 平台工具」即可按标准模板接入。
            </div>
          )}
        </div>

        {/* Local SSH & Git Identity Scan Summary */}
        {scan ? (
          <div className="atb-meta-line" style={{ fontSize: 12 }}>
            <span>本机 ~/.ssh/config 条目：{scan.sshEntries.length}</span>
            <span>发现私钥文件：{scan.discoveredKeys.length}</span>
            <span>
              本机 Git 提交人身份：
              {scan.gitIdentities.length > 0
                ? scan.gitIdentities.map((id) => `${id.name} <${id.email}>`).join(' / ')
                : '未检测到'}
            </span>
          </div>
        ) : null}

        {/* Add New Target Repository */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', paddingTop: 4 }}>
          <input
            className="atb-input"
            style={{ flex: '1 1 160px' }}
            placeholder="仓库别名（如：团队 GitLab 工具仓）"
            value={newTargetName}
            onChange={(e) => setNewTargetName(e.target.value)}
          />
          <input
            className="atb-input"
            style={{ flex: '2 1 280px' }}
            placeholder="仓库地址（git@github.com:org/repo.git 或 git@gitlab.example.com:team/repo.git）"
            value={newTargetUrl}
            onChange={(e) => setNewTargetUrl(e.target.value)}
          />
          <input
            className="atb-input"
            style={{ width: 90 }}
            placeholder="main"
            value={newTargetBranch}
            onChange={(e) => setNewTargetBranch(e.target.value)}
          />
          <button type="button" className="atb-btn atb-btn-sm" onClick={handleSaveTarget}>
            + 添加目标仓
          </button>
        </div>
      </div>

      {/* Automatic Trigger Thresholds */}
      <div className="atb-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>两层自动共享触发规则（全部可配置）</div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={snapshot.sharePolicy.autoTriggerEnabled}
              onChange={(e) => updatePolicy({ autoTriggerEnabled: e.target.checked })}
            />
            启用达标自动触发（仅对勾选了「允许共享」的工具生效）
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={snapshot.sharePolicy.autoShareOnMethodPromote}
              onChange={(e) => updatePolicy({ autoShareOnMethodPromote: e.target.checked })}
            />
            已有工具新增方法转正为正式方法时，自动提增量 MR
          </label>
        </div>
        <div className="atb-meta-line">
          <span>
            新工具自动触发阈值：有效复用 ≥ <strong>{snapshot.sharePolicy.newToolMinUses}</strong> 次 · 独立会话 ≥{' '}
            <strong>{snapshot.sharePolicy.newToolMinSessions}</strong> 个 · 成功率 ≥{' '}
            <strong>{Math.round(snapshot.sharePolicy.newToolMinSuccessRate * 100)}%</strong>
          </span>
        </div>
      </div>

      {notice ? (
        <div className="atb-hint" style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--atb-bg-subtle)' }}>
          {notice}
        </div>
      ) : null}

      {/* Share Records History */}
      <div className="atb-list">
        <div style={{ fontWeight: 600, fontSize: 14 }}>经验共享 MR 记录 ({snapshot.shareRecords.length})</div>
        {snapshot.shareRecords.length === 0 ? (
          <div className="atb-empty">
            暂无共享 MR 记录。可在任意工具详情页开启「允许共享」或点击「共享 / 提 MR」手动推送体验！
          </div>
        ) : (
          snapshot.shareRecords.map((rec) => (
            <div key={rec.id} className="atb-row">
              <div className="atb-row-top">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{rec.mrTitle}</strong>
                    <span className="atb-count-pill">
                      {rec.triggerSource === 'auto' ? '🤖 自动触发' : '👤 手动勾选'}
                    </span>
                    <span className="atb-count-pill">{rec.mrState === 'draft' ? 'Draft 草稿' : 'Ready 正式'}</span>
                    <span className="atb-code">{rec.status}</span>
                  </div>
                  <div className="atb-meta-line">
                    <span>工具：{rec.instanceName}</span>
                    <span>标签级别：{rec.tierTagLabel}</span>
                    <span>分支：{rec.branchName}</span>
                    {rec.gitToolName ? <span>Git 工具：{rec.gitToolName}</span> : null}
                    {rec.authorLabel ? <span>提交人：{rec.authorLabel}</span> : null}
                  </div>
                </div>
                <div className="atb-toolbar-group">
                  <button
                    type="button"
                    className="atb-btn atb-btn-sm"
                    onClick={() => setExpandedRecord(expandedRecord?.id === rec.id ? null : rec)}
                  >
                    {expandedRecord?.id === rec.id ? '收起正文' : '查看 MR 正文'}
                  </button>
                  {rec.mrUrl ? (
                    <a className="atb-btn atb-btn-sm atb-btn-primary" href={rec.mrUrl} target="_blank" rel="noreferrer">
                      打开 MR ↗
                    </a>
                  ) : null}
                </div>
              </div>
              {rec.error ? (
                <div className="atb-error" style={{ marginTop: 8 }}>
                  {rec.error}
                </div>
              ) : null}
              {expandedRecord?.id === rec.id ? (
                <pre
                  style={{
                    marginTop: 10,
                    padding: 12,
                    borderRadius: 8,
                    background: 'var(--atb-bg-subtle)',
                    overflowX: 'auto',
                    fontSize: 12,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {rec.mrBody}
                </pre>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
