import { useEffect, useState } from 'react'
import type { ExecutionRecord, ToolboxEvent, ToolboxSnapshot } from '@agent-toolbox/core'
import { CompactRadarPanel, TOOLBOX_CSS, ToolboxControlPlane, type ToolboxClientApi } from '@agent-toolbox/ui'

const PANEL_ID = 'agent-toolbox'
const RIGHT_TAB_ID = 'dsh-plugin-toolbox/radar'
const RIGHT_TAB_KIND = 'agentToolboxRadar'

export const inject = ['slots', 'layout', 'connection', 'sidebarRightTabs', 'sidebarRight']

interface ClientCtxLike {
  effect(cb: () => void | (() => void), label?: string): () => void
  connection: {
    rpc: {
      call(channel: string, endpoint: string, payload: unknown): Promise<{ ok: true; value: unknown } | { ok: false; error: { message: string } }>
    }
  }
  layout: {
    selectPanel(id: string): void
  }
  sidebarRightTabs: {
    register(def: { id: string; kind: string; priority: string; title: () => string }): () => void
  }
  sidebarRight: {
    openTab(kind: string, opts?: { params?: Record<string, unknown> }): void
  }
  slots: {
    inject(slotName: string, factory: () => () => void): () => void
    register(options: Record<string, unknown>, component: unknown): () => void
  }
}

function createDshToolboxApi(): ToolboxClientApi {
  const call = async <T,>(endpoint: string, payload: unknown = {}): Promise<T> => {
    const res = await fetch('/api/toolbox/rpc', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint, payload }),
    })
    const data = (await res.json()) as { ok: boolean; value?: T; error?: string }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Toolbox RPC failed (${res.status}): ${endpoint}`)
    }
    return data.value as T
  }

  return {
    getSnapshot: () => call<ToolboxSnapshot>('snapshot'),
    subscribe: (onSnapshot, onRun) => {
      let disposed = false
      let es: EventSource | null = null
      let pollTimer: ReturnType<typeof setInterval> | null = null

      const startPollingFallback = () => {
        if (pollTimer || disposed) return
        pollTimer = setInterval(() => {
          call<ToolboxSnapshot>('snapshot')
            .then((snap) => {
              if (!disposed) onSnapshot(snap)
            })
            .catch(() => {})
        }, 2000)
      }

      if (typeof EventSource !== 'undefined') {
        try {
          es = new EventSource('/api/toolbox/events')
          es.onmessage = (ev) => {
            if (disposed) return
            try {
              const parsed = JSON.parse(ev.data) as ToolboxEvent
              if (parsed.type === 'snapshot') onSnapshot(parsed.snapshot)
              else if (parsed.type === 'run_updated' || parsed.type === 'approval_requested') {
                onRun?.(parsed.run as ExecutionRecord)
              }
            } catch {
              // ignore malformed keepalive frame
            }
          }
          es.onerror = () => {
            // Keep SSE auto-reconnecting and backstop with light polling if needed
            startPollingFallback()
          }
        } catch {
          startPollingFallback()
        }
      } else {
        startPollingFallback()
      }

      return () => {
        disposed = true
        es?.close()
        if (pollTimer) clearInterval(pollTimer)
      }
    },
    upsertTemplate: (template) => call('upsertTemplate', { template }),
    deleteTemplate: (templateId) => call('deleteTemplate', { templateId }),
    upsertInstance: (instance) => call('upsertInstance', { instance }),
    toggleInstance: (instanceId, enabled) => call('toggleInstance', { instanceId, enabled }),
    deleteInstance: (instanceId) => call('deleteInstance', { instanceId }),
    setActiveProfile: (profileId) => call('setActiveProfile', { profileId }),
    upsertProfile: (profile) => call('upsertProfile', { profile }),
    setTierTags: (tierTags) => call('setTierTags', { tierTags }),
    upsertTierTag: (tag) => call('upsertTierTag', { tag }),
    deleteTierTag: (tagId) => call('deleteTierTag', { tagId }),
    applyTierPriorityPreset: (preset) => call('applyTierPriorityPreset', { preset }),
    setInstanceTierTag: (instanceId, tierTagId) => call('setInstanceTierTag', { instanceId, tierTagId }),
    upsertWorkflow: (workflow) => call('upsertWorkflow', { workflow }),
    deleteWorkflow: (workflowId) => call('deleteWorkflow', { workflowId }),
    activateWorkflow: (workflowId, sessionId) => call('activateWorkflow', { workflowId, sessionId }),
    deactivateWorkflow: (sessionId) => call('deactivateWorkflow', { sessionId }),
    scanGitEnvironment: (repoUrl) => call('scanGitEnvironment', { repoUrl }),
    updateSharePolicy: (patch) => call('updateSharePolicy', { patch }),
    upsertShareTarget: (target) => call('upsertShareTarget', { target }),
    deleteShareTarget: (targetId) => call('deleteShareTarget', { targetId }),
    toggleInstanceShare: (instanceId, shareEnabled) => call('toggleInstanceShare', { instanceId, shareEnabled }),
    previewShare: (input) => call('previewShare', input),
    shareToMr: (input) => call('shareToMr', input),
    pullFromRegistryDirectory: (registryDir) => call('pullFromRegistryDirectory', { registryDir }),
    invoke: (params) => call('invoke', params),
    createMethod: (input) => call('createMethod', input),
    promoteMethod: (instanceId, methodId) => call('promoteMethod', { instanceId, methodId }),
    archiveMethod: (instanceId, methodId) => call('archiveMethod', { instanceId, methodId }),
    updatePromotionPolicy: (instanceId, patch) => call('updatePromotionPolicy', { instanceId, patch }),
    cleanupStaleMethods: (instanceId) => call('cleanupStaleMethods', { instanceId }),
    submitFeedback: (runId, useful, note) => call('submitFeedback', { runId, useful, note }),
    runDoctorCheck: () => call('runDoctorCheck'),
    resolveApproval: (runId, decision) => call('resolveApproval', { runId, decision }),
    cancelRun: (runId) => call('cancelRun', { runId }),
    clearRuns: () => call('clearRuns'),
    exportPack: (options) => call('exportPack', options ?? {}),
    importPack: (pack, mode = 'merge') => call('importPack', { pack, mode }),
    clearDemoItems: () => call('clearDemoItems'),
    restoreDemoPack: () => call('restoreDemoPack'),
  }
}

function ToolboxSidebarIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  )
}

function SidebarFooterRadarAction({ api, onOpen }: { api: ToolboxClientApi; onOpen: () => void }) {
  const [counts, setCounts] = useState({ active: 0, pending: 0 })

  useEffect(() => {
    let alive = true
    const update = (snap: ToolboxSnapshot) => {
      if (!alive) return
      setCounts({ active: snap.activeRunsCount, pending: snap.pendingApprovalsCount })
    }
    api.getSnapshot().then(update).catch(() => {})
    const unsub = api.subscribe(update, () => {
      api.getSnapshot().then(update).catch(() => {})
    })
    return () => {
      alive = false
      unsub()
    }
  }, [api])

  const badge = counts.pending > 0 ? counts.pending : counts.active
  return (
    <button
      type="button"
      onClick={onOpen}
      title="打开工具箱实时执行监控"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 8px',
        borderRadius: 6,
        border: 'none',
        background: counts.pending > 0 ? 'rgba(217, 119, 6, 0.14)' : 'transparent',
        color: counts.pending > 0 ? '#d97706' : 'var(--dsw-alias-label-secondary, inherit)',
        cursor: 'pointer',
        fontSize: 12,
        fontWeight: 500,
      }}
    >
      <ToolboxSidebarIcon size={15} />
      {badge > 0 ? <span>{counts.pending > 0 ? `待审批 ${badge}` : `运行中 ${badge}`}</span> : null}
    </button>
  )
}

export function apply(ctx: ClientCtxLike): void {
  // Inject plugin stylesheet inside factory so DSH HMR cleans it up automatically
  ctx.effect(() => {
    if (typeof document === 'undefined') return
    const existing = document.querySelector('style[data-plugin="dsh-plugin-toolbox"]')
    existing?.remove()
    const style = document.createElement('style')
    style.setAttribute('data-plugin', 'dsh-plugin-toolbox')
    style.textContent = TOOLBOX_CSS
    document.head.appendChild(style)
    return () => {
      style.remove()
    }
  }, 'dsh-plugin-toolbox: styles')

  const api = createDshToolboxApi()

  // 1. Register Right-Sidebar Companion Tab Definition
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: RIGHT_TAB_ID,
        kind: RIGHT_TAB_KIND,
        priority: 'builtin',
        title: () => '工具箱监控',
      }),
    'dsh-plugin-toolbox: right tab definition',
  )

  // 2. Register Full-Pane Control Plane in `main` + Left Sidebar Launcher in `sidebar.panellist`
  const MainView = () => <ToolboxControlPlane api={api} hostLabel="DeepSeek Harness 内嵌控制面" />
  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: PANEL_ID,
      },
      MainView,
    ),
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 15,
        label: () => '工具箱',
      },
      ToolboxSidebarIcon,
    ),
  )

  // 3. Register Right Sidebar Companion Body + Title (side-by-side while chatting!)
  const RightTabBody = () => (
    <CompactRadarPanel api={api} onOpenFullPanel={() => ctx.layout.selectPanel(PANEL_ID)} />
  )
  const RightTabTitle = () => <span>工具箱实时监控</span>

  ctx.slots.inject('sidebar.right.pane.tab', () =>
    ctx.slots.register(
      {
        name: 'sidebar.right.pane.tab',
        key: RIGHT_TAB_ID,
      },
      RightTabBody,
    ),
  )

  ctx.slots.inject('sidebar.right.pane.tab.title', () =>
    ctx.slots.register(
      {
        name: 'sidebar.right.pane.tab.title',
        key: RIGHT_TAB_ID,
      },
      RightTabTitle,
    ),
  )

  // 4. Register compact quick-open / pending-approval badge in left sidebar footer
  const FooterAction = () => (
    <SidebarFooterRadarAction
      api={api}
      onOpen={() => {
        try {
          ctx.sidebarRight.openTab(RIGHT_TAB_KIND)
        } catch {
          ctx.layout.selectPanel(PANEL_ID)
        }
      }}
    />
  )
  ctx.slots.inject('sidebar.footer.action', () =>
    ctx.slots.register(
      {
        name: 'sidebar.footer.action',
        id: 'agent-toolbox-radar',
        order: 20,
      },
      FooterAction,
    ),
  )
}
