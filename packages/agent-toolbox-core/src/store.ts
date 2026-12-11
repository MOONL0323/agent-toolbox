import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DEFAULT_DEMO_WORKFLOWS, DEMO_INSTANCES, createInitialState } from './demo-pack.js'
import {
  DEFAULT_PROMOTION_POLICY,
  DEFAULT_SHARE_POLICY,
  DEFAULT_SHARE_TARGETS,
  DEFAULT_TIER_TAGS,
  GIT_PLATFORM_TEMPLATE,
  GIT_PLATFORM_TEMPLATE_ID,
  SYSTEM_GIT_SHARER_INSTANCE,
  SYSTEM_GIT_SHARER_INSTANCE_ID,
  SYSTEM_GIT_SHARER_TEMPLATE,
  SYSTEM_GIT_SHARER_TEMPLATE_ID,
  SYSTEM_PACK_BUILDER_INSTANCE,
  SYSTEM_PACK_BUILDER_INSTANCE_ID,
  SYSTEM_PACK_BUILDER_TEMPLATE,
  SYSTEM_PACK_BUILDER_TEMPLATE_ID,
  SYSTEM_WORKFLOW_STUDIO_INSTANCE,
  SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID,
  SYSTEM_WORKFLOW_STUDIO_TEMPLATE,
  SYSTEM_WORKFLOW_STUDIO_TEMPLATE_ID,
} from './system-tools.js'
import type { PersistedToolboxState, ToolInstance } from './types.js'

export function resolveDefaultToolboxDir(): string {
  if (process.env.AGENT_TOOLBOX_HOME) {
    return process.env.AGENT_TOOLBOX_HOME
  }
  return join(homedir(), '.agent-toolbox')
}

export class ToolboxStore {
  readonly filePath: string
  readonly auditPath: string
  private lastMtimeMs = 0

  constructor(storageFilePath?: string) {
    this.filePath = storageFilePath ?? join(resolveDefaultToolboxDir(), 'state.json')
    this.auditPath = join(dirname(this.filePath), 'audit.jsonl')
  }

  /** Returns true if another process (e.g. MCP Server, DSH, or Web UI) modified state.json on disk. */
  hasExternalChanges(): boolean {
    if (!existsSync(this.filePath)) return false
    try {
      const mtime = statSync(this.filePath).mtimeMs
      return mtime > this.lastMtimeMs + 1
    } catch {
      return false
    }
  }

  appendAudit(entry: Record<string, unknown>): void {
    try {
      mkdirSync(dirname(this.auditPath), { recursive: true })
      const line = JSON.stringify({ timestamp: new Date().toISOString(), ...entry })
      appendFileSync(this.auditPath, `${line}\n`, 'utf8')
    } catch {
      // non-fatal audit write failure
    }
  }

  load(): PersistedToolboxState {
    if (!existsSync(this.filePath)) {
      const initial = createInitialState()
      this.save(initial)
      return initial
    }
    try {
      const stat = statSync(this.filePath)
      this.lastMtimeMs = stat.mtimeMs
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PersistedToolboxState>
      if (!Array.isArray(parsed.templates) || !Array.isArray(parsed.instances) || !Array.isArray(parsed.profiles)) {
        return createInitialState()
      }
      const profiles = parsed.profiles.length > 0 ? parsed.profiles : createInitialState().profiles
      const activeProfileId =
        parsed.activeProfileId && profiles.some((p) => p.id === parsed.activeProfileId)
          ? parsed.activeProfileId
          : profiles[0].id

      let needsMigrationSave = false
      const templates = [...parsed.templates]
      const ensureTemplate = (tpl: typeof SYSTEM_PACK_BUILDER_TEMPLATE) => {
        if (!templates.some((t) => t.id === tpl.id)) {
          templates.unshift(structuredClone(tpl))
          needsMigrationSave = true
        }
      }
      ensureTemplate(GIT_PLATFORM_TEMPLATE)
      ensureTemplate(SYSTEM_GIT_SHARER_TEMPLATE)
      ensureTemplate(SYSTEM_WORKFLOW_STUDIO_TEMPLATE)
      ensureTemplate(SYSTEM_PACK_BUILDER_TEMPLATE)

      const demoById = new Map(DEMO_INSTANCES.map((d) => [d.id, d]))
      const instances: ToolInstance[] = parsed.instances.map((i) => {
        const existingMethods = Array.isArray(i.methods) ? i.methods : []
        const existingSdk = Array.isArray(i.sdkHelpers) ? i.sdkHelpers : []
        const demoSeed = i.isDemo ? demoById.get(i.id) : undefined
        const resolvedTier = i.tierTagId ?? (i.isSystem ? 'system' : demoSeed?.tierTagId ?? 'team')
        const resolvedConcurrency = i.concurrencyPolicy ?? demoSeed?.concurrencyPolicy ?? 'parallel'
        if (!i.tierTagId || !i.concurrencyPolicy) {
          needsMigrationSave = true
        }
        if (demoSeed && existingMethods.length === 0 && demoSeed.methods.length > 0) {
          needsMigrationSave = true
          return {
            ...i,
            tierTagId: resolvedTier,
            concurrencyPolicy: resolvedConcurrency,
            methods: structuredClone(demoSeed.methods),
            sdkHelpers: existingSdk.length > 0 ? existingSdk : structuredClone(demoSeed.sdkHelpers),
          }
        }
        return {
          ...i,
          tierTagId: resolvedTier,
          concurrencyPolicy: resolvedConcurrency,
          methods: existingMethods,
          sdkHelpers: existingSdk,
        }
      })

      const ensureInstance = (inst: ToolInstance) => {
        if (!instances.some((i) => i.id === inst.id)) {
          instances.unshift(structuredClone(inst))
          needsMigrationSave = true
        }
      }
      ensureInstance(SYSTEM_GIT_SHARER_INSTANCE)
      ensureInstance(SYSTEM_WORKFLOW_STUDIO_INSTANCE)
      ensureInstance(SYSTEM_PACK_BUILDER_INSTANCE)

      const tierTags =
        Array.isArray(parsed.tierTags) && parsed.tierTags.length > 0
          ? parsed.tierTags
          : ((needsMigrationSave = true), structuredClone(DEFAULT_TIER_TAGS))

      const workflows = Array.isArray(parsed.workflows)
        ? parsed.workflows
        : ((needsMigrationSave = true), structuredClone(DEFAULT_DEMO_WORKFLOWS))

      const shareTargets =
        Array.isArray(parsed.shareTargets) && parsed.shareTargets.length > 0
          ? parsed.shareTargets
          : ((needsMigrationSave = true), structuredClone(DEFAULT_SHARE_TARGETS))

      const sharePolicy = {
        ...structuredClone(DEFAULT_SHARE_POLICY),
        ...(parsed.sharePolicy ?? {}),
      }

      const migrated: PersistedToolboxState = {
        schemaVersion: 1,
        activeProfileId,
        defaultPromotionPolicy: {
          ...structuredClone(DEFAULT_PROMOTION_POLICY),
          ...(parsed.defaultPromotionPolicy ?? {}),
        },
        tierTags,
        workflows,
        activeGlobalWorkflowId: parsed.activeGlobalWorkflowId ?? null,
        sessionWorkflows: parsed.sessionWorkflows && typeof parsed.sessionWorkflows === 'object' ? parsed.sessionWorkflows : {},
        approvalDecisions: parsed.approvalDecisions && typeof parsed.approvalDecisions === 'object' ? parsed.approvalDecisions : {},
        sharePolicy,
        shareTargets,
        shareRecords: Array.isArray(parsed.shareRecords) ? parsed.shareRecords.slice(0, 100) : [],
        templates,
        instances,
        profiles,
        runs: Array.isArray(parsed.runs)
          ? parsed.runs.slice(0, 120).map((r) => ({ ...r, stages: Array.isArray(r.stages) ? r.stages : [] }))
          : [],
      }
      if (needsMigrationSave) {
        this.save(migrated)
      }
      return migrated
    } catch {
      return createInitialState()
    }
  }

  save(state: PersistedToolboxState): void {
    const dir = dirname(this.filePath)
    mkdirSync(dir, { recursive: true })
    const trimmed: PersistedToolboxState = {
      ...state,
      shareRecords: (state.shareRecords ?? []).slice(0, 100),
      runs: state.runs.slice(0, 120),
    }
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmp, JSON.stringify(trimmed, null, 2), 'utf8')
    renameSync(tmp, this.filePath)
    try {
      this.lastMtimeMs = statSync(this.filePath).mtimeMs
    } catch {
      this.lastMtimeMs = Date.now()
    }
  }
}

export {
  GIT_PLATFORM_TEMPLATE_ID,
  SYSTEM_GIT_SHARER_INSTANCE_ID,
  SYSTEM_GIT_SHARER_TEMPLATE_ID,
  SYSTEM_PACK_BUILDER_INSTANCE_ID,
  SYSTEM_PACK_BUILDER_TEMPLATE_ID,
  SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID,
  SYSTEM_WORKFLOW_STUDIO_TEMPLATE_ID,
}
