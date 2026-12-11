import { useEffect, useState } from 'react'
import type { ToolInstance, ToolboxSnapshot } from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'
import { CatalogTab, InstanceFormModal, TemplateBuilderModal, TemplatePackModal } from './CatalogTab.js'
import { LiveRadarTab } from './LiveRadarTab.js'
import { ProfilesTab } from './ProfilesTab.js'
import { TierPriorityModal } from './TierPriorityModal.js'
import { ToolDetailPage } from './ToolDetailPage.js'

export interface ToolboxControlPlaneProps {
  api: ToolboxClientApi
  hostLabel?: string
  initialTab?: 'radar' | 'catalog' | 'profiles'
}

type ViewRoute =
  | { level: 'home' }
  | { level: 'tool'; instanceId: string; runId: string | null }

export function ToolboxControlPlane({
  api,
  hostLabel = 'Universal Control Plane',
  initialTab = 'catalog',
}: ToolboxControlPlaneProps) {
  const [snapshot, setSnapshot] = useState<ToolboxSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [homeSubTab, setHomeSubTab] = useState<'radar' | 'catalog' | 'profiles'>(initialTab)
  // Clean 3-level drill-down navigation: Level 1 (home) -> Level 2 (tool agent list) -> Level 3 (agent task detail)
  const [route, setRoute] = useState<ViewRoute>({ level: 'home' })
  const [instanceModal, setInstanceModal] = useState<{ open: boolean; instance?: ToolInstance | null; templateId?: string }>({ open: false })
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [packModalOpen, setPackModalOpen] = useState(false)
  const [tierModalOpen, setTierModalOpen] = useState(false)

  useEffect(() => {
    let active = true
    api
      .getSnapshot()
      .then((snap) => {
        if (active) setSnapshot(snap)
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : String(err))
      })

    const unsub = api.subscribe(
      (snap) => {
        if (active) setSnapshot(snap)
      },
      (run) => {
        if (!active) return
        setSnapshot((prev) => {
          if (!prev) return prev
          const exists = prev.runs.some((r) => r.runId === run.runId)
          const nextRuns = exists
            ? prev.runs.map((r) => (r.runId === run.runId ? run : r))
            : [run, ...prev.runs].slice(0, 120)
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

  const openToolDetail = (instanceId: string, runId: string | null = null) => {
    setRoute({ level: 'tool', instanceId, runId })
  }

  const handleQuickRunFromCatalog = (instanceId: string) => {
    if (!snapshot) return
    const inst = snapshot.instances.find((i) => i.id === instanceId)
    const tpl = snapshot.templates.find((t) => t.id === inst?.templateId)
    const defaultArgs: Record<string, unknown> = {}
    for (const f of tpl?.inputFields ?? []) {
      if (f.defaultValue !== undefined) defaultArgs[f.key] = f.defaultValue
      else if (f.required) defaultArgs[f.key] = f.placeholder ?? 'test'
    }
    openToolDetail(instanceId, null)
    api
      .invoke({
        instanceId,
        args: defaultArgs,
        attribution: { agentClient: 'manual', taskTitle: `手动试跑「${inst?.name ?? instanceId}」` },
      })
      .catch(() => {})
  }

  if (error) {
    return (
      <div className="atb-root">
        <div className="atb-empty">工具箱连接异常：{error}</div>
      </div>
    )
  }

  if (!snapshot) {
    return (
      <div className="atb-root">
        <div className="atb-empty">正在加载工具箱控制面...</div>
      </div>
    )
  }

  const activeToolInstance =
    route.level === 'tool'
      ? (snapshot.instances.find((i) => i.id === route.instanceId) ?? null)
      : null

  return (
    <div className="atb-root">
      {activeToolInstance && route.level === 'tool' ? (
        <ToolDetailPage
          instance={activeToolInstance}
          template={snapshot.templates.find((t) => t.id === activeToolInstance.templateId)}
          snapshot={snapshot}
          api={api}
          selectedRunId={route.runId}
          onBackToHome={() => setRoute({ level: 'home' })}
          onSelectRun={(runId) => setRoute({ level: 'tool', instanceId: activeToolInstance.id, runId })}
          onEditInstance={(inst) => setInstanceModal({ open: true, instance: inst })}
          onOpenAddGitTool={() => setInstanceModal({ open: true, instance: null, templateId: 'tpl-git-platform' })}
        />
      ) : (
        <div className="atb-scroll">
          <div className="atb-container">
            <header className="atb-header">
              <div className="atb-title-group">
                <h1 className="atb-title">Agent 工具箱</h1>
                <p className="atb-subtitle">
                  {hostLabel} · 当前模式：{snapshot.activeProfile.name} · 已启用{' '}
                  {snapshot.instances.filter((i) => i.enabled).length} 个工具实例（点击工具进入全屏详情页）
                </p>
              </div>

              <div className="atb-header-actions">
                <div className="atb-segmented" role="tablist" aria-label="工具箱总览子视图">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={homeSubTab === 'catalog'}
                    className="atb-seg-btn"
                    data-active={homeSubTab === 'catalog'}
                    onClick={() => setHomeSubTab('catalog')}
                  >
                    <span>工具目录</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={homeSubTab === 'radar'}
                    className="atb-seg-btn"
                    data-active={homeSubTab === 'radar'}
                    onClick={() => setHomeSubTab('radar')}
                  >
                    <span>全局监控</span>
                    {snapshot.pendingApprovalsCount > 0 ? (
                      <span className="atb-count-pill" data-tone="warn">
                        {snapshot.pendingApprovalsCount}
                      </span>
                    ) : snapshot.activeRunsCount > 0 ? (
                      <span className="atb-count-pill">{snapshot.activeRunsCount}</span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={homeSubTab === 'profiles'}
                    className="atb-seg-btn"
                    data-active={homeSubTab === 'profiles'}
                    onClick={() => setHomeSubTab('profiles')}
                  >
                    <span>场景策略</span>
                  </button>
                </div>

                <button
                  type="button"
                  className="atb-btn atb-btn-primary"
                  onClick={() => setInstanceModal({ open: true, instance: null })}
                >
                  + 添加工具
                </button>
              </div>
            </header>

            {homeSubTab === 'catalog' ? (
              <CatalogTab
                snapshot={snapshot}
                api={api}
                onOpenToolDetail={(id) => openToolDetail(id, null)}
                onOpenAddInstance={(templateId) => setInstanceModal({ open: true, instance: null, templateId })}
                onEditInstance={(instance) => setInstanceModal({ open: true, instance })}
                onOpenCreateTemplate={() => setTemplateModalOpen(true)}
                onOpenPackModal={() => setPackModalOpen(true)}
                onOpenTierModal={() => setTierModalOpen(true)}
                onRunInstance={handleQuickRunFromCatalog}
              />
            ) : null}
            {homeSubTab === 'radar' ? (
              <LiveRadarTab snapshot={snapshot} api={api} onOpenToolDetail={(id) => openToolDetail(id, null)} />
            ) : null}
            {homeSubTab === 'profiles' ? <ProfilesTab snapshot={snapshot} api={api} /> : null}
          </div>
        </div>
      )}

      {instanceModal.open ? (
        <InstanceFormModal
          templates={snapshot.templates}
          tierTags={snapshot.tierTags}
          initialInstance={instanceModal.instance}
          initialTemplateId={instanceModal.templateId}
          onClose={() => setInstanceModal({ open: false })}
          onSave={async (inst) => {
            const saved = await api.upsertInstance(inst)
            if (!instanceModal.instance) {
              openToolDetail(saved.id, null)
            }
          }}
        />
      ) : null}

      {templateModalOpen ? (
        <TemplateBuilderModal
          onClose={() => setTemplateModalOpen(false)}
          onSave={async (tpl) => {
            await api.upsertTemplate(tpl)
          }}
        />
      ) : null}

      {packModalOpen ? <TemplatePackModal api={api} onClose={() => setPackModalOpen(false)} /> : null}

      {tierModalOpen ? (
        <TierPriorityModal tierTags={snapshot.tierTags} api={api} onClose={() => setTierModalOpen(false)} />
      ) : null}
    </div>
  )
}
