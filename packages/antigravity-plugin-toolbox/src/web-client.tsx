import { createRoot } from 'react-dom/client'
import type { ExecutionRecord, ToolboxEvent, ToolboxSnapshot } from '@agent-toolbox/core'
import { TOOLBOX_CSS, ToolboxControlPlane, type ToolboxClientApi } from '@agent-toolbox/ui'

const style = document.createElement('style')
style.textContent = TOOLBOX_CSS
document.head.appendChild(style)

const sessionToken =
  (window as unknown as { __AGENT_TOOLBOX_TOKEN__?: string }).__AGENT_TOOLBOX_TOKEN__ ?? ''

async function post<T>(endpoint: string, payload: unknown = {}): Promise<T> {
  const res = await fetch(`/api/toolbox/${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    },
    body: JSON.stringify(payload),
  })
  const data = (await res.json()) as { ok: boolean; value?: T; error?: string }
  if (!data.ok) throw new Error(data.error || `Request failed: ${endpoint}`)
  return data.value as T
}

const api: ToolboxClientApi = {
  getSnapshot: () => post<ToolboxSnapshot>('snapshot'),
  subscribe: (onSnapshot, onRun) => {
    const es = new EventSource(`/api/toolbox/events?token=${encodeURIComponent(sessionToken)}`)
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as ToolboxEvent
        if (parsed.type === 'snapshot') onSnapshot(parsed.snapshot)
        else if (parsed.type === 'run_updated' || parsed.type === 'approval_requested') {
          onRun?.(parsed.run as ExecutionRecord)
        }
      } catch {
        // ignore keepalive
      }
    }
    return () => es.close()
  },
  upsertTemplate: (template) => post('upsertTemplate', { template }),
  deleteTemplate: (templateId) => post('deleteTemplate', { templateId }),
  upsertInstance: (instance) => post('upsertInstance', { instance }),
  toggleInstance: (instanceId, enabled) => post('toggleInstance', { instanceId, enabled }),
  deleteInstance: (instanceId) => post('deleteInstance', { instanceId }),
  setActiveProfile: (profileId) => post('setActiveProfile', { profileId }),
  upsertProfile: (profile) => post('upsertProfile', { profile }),
  setTierTags: (tierTags) => post('setTierTags', { tierTags }),
  upsertTierTag: (tag) => post('upsertTierTag', { tag }),
  deleteTierTag: (tagId) => post('deleteTierTag', { tagId }),
  applyTierPriorityPreset: (preset) => post('applyTierPriorityPreset', { preset }),
  setInstanceTierTag: (instanceId, tierTagId) => post('setInstanceTierTag', { instanceId, tierTagId }),
  upsertWorkflow: (workflow) => post('upsertWorkflow', { workflow }),
  deleteWorkflow: (workflowId) => post('deleteWorkflow', { workflowId }),
  activateWorkflow: (workflowId, sessionId) => post('activateWorkflow', { workflowId, sessionId }),
  deactivateWorkflow: (sessionId) => post('deactivateWorkflow', { sessionId }),
  scanGitEnvironment: (repoUrl) => post('scanGitEnvironment', { repoUrl }),
  updateSharePolicy: (patch) => post('updateSharePolicy', { patch }),
  upsertShareTarget: (target) => post('upsertShareTarget', { target }),
  deleteShareTarget: (targetId) => post('deleteShareTarget', { targetId }),
  toggleInstanceShare: (instanceId, shareEnabled) => post('toggleInstanceShare', { instanceId, shareEnabled }),
  previewShare: (input) => post('previewShare', input),
  shareToMr: (input) => post('shareToMr', input),
  pullFromRegistryDirectory: (registryDir) => post('pullFromRegistryDirectory', { registryDir }),
  invoke: (params) => post('invoke', params),
  createMethod: (input) => post('createMethod', input),
  promoteMethod: (instanceId, methodId) => post('promoteMethod', { instanceId, methodId }),
  archiveMethod: (instanceId, methodId) => post('archiveMethod', { instanceId, methodId }),
  updatePromotionPolicy: (instanceId, patch) => post('updatePromotionPolicy', { instanceId, patch }),
  cleanupStaleMethods: (instanceId) => post('cleanupStaleMethods', { instanceId }),
  submitFeedback: (runId, useful, note) => post('submitFeedback', { runId, useful, note }),
  runDoctorCheck: () => post('runDoctorCheck'),
  resolveApproval: (runId, decision) => post('resolveApproval', { runId, decision }),
  cancelRun: (runId) => post('cancelRun', { runId }),
  clearRuns: () => post('clearRuns'),
  exportPack: (options) => post('exportPack', options ?? {}),
  importPack: (pack, mode = 'merge') => post('importPack', { pack, mode }),
  clearDemoItems: () => post('clearDemoItems'),
  restoreDemoPack: () => post('restoreDemoPack'),
}

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <ToolboxControlPlane api={api} hostLabel="Universal Control Plane (MCP / Standalone)" />,
  )
}
