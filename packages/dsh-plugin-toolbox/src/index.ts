import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  TOOLBOX_BUILD_SKILL_MD,
  TOOLBOX_ORCHESTRATOR_PROTOCOL_MD,
  TOOLBOX_SHARE_SKILL_MD,
  TOOLBOX_WORKFLOW_SKILL_MD,
  ToolboxEngine,
  type AgentAttribution,
  type ApprovalDecision,
  type CreateMethodInput,
  type PromotionPolicy,
  type SharePolicy,
  type ShareRequestInput,
  type ShareTargetConfig,
  type TemplatePack,
  type TierTagConfig,
  type ToolInstance,
  type ToolTemplate,
  type ToolboxProfile,
  type ToolboxWorkflow,
} from '@agent-toolbox/core'

export const name = 'agent-toolbox'
export const inject = ['tools']

export interface Config {
  storagePath: string
  enableHostRestriction: boolean
}

export const Config: Schema<Config> = Schema.object({
  storagePath: Schema.string()
    .default('')
    .description('Optional custom JSON storage path. Leave empty to share ~/.agent-toolbox/state.json with Antigravity & other agents.'),
  enableHostRestriction: Schema.boolean()
    .default(true)
    .description('Allow active Toolbox Profile to narrow DSH host tools via ctx.tools.restrict.'),
})

const META_TOOL_NAMES = [
  'toolbox_discover',
  'toolbox_run',
  'toolbox_feedback',
  'toolbox_create_method',
  'toolbox_run_adhoc',
  'toolbox_run_status',
]

interface ConnectionLike {
  fetch: {
    register(route: {
      path: string
      methods: readonly ('GET' | 'HEAD' | 'POST')[]
      requestBody: 'buffered' | 'streaming'
      fetch: (request: Request) => Promise<Response>
    }): () => Promise<void>
  }
}

interface SkillsLike {
  register(skill: {
    name: string
    description: string
    whenToUse?: string
    body: string
    invocation?: { modelInvocable?: boolean; userInvocable?: boolean }
  }): () => void
}

interface CommandsLike {
  register(def: {
    name: string
    description: string
    handler: () => Promise<{ ok: true; message?: string }>
  }): () => void
}

export function apply(ctx: Context, config: Config) {
  const engine = new ToolboxEngine({
    storageFilePath: config.storagePath ? config.storagePath : undefined,
  })

  // Track subagent sessionId -> human-friendly subagent label
  const subagentNames = new Map<string, string>()
  ctx.effect(() => {
    const offStart = (ctx as unknown as { on(event: string, cb: (info: { id?: string; provider?: string; runId?: string }) => void): () => void }).on(
      'subagent/start',
      (info) => {
        if (info?.id) {
          subagentNames.set(info.id, info.provider || info.runId || 'subagent')
        }
      },
    )
    const offEnd = (ctx as unknown as { on(event: string, cb: (info: { id?: string }) => void): () => void }).on(
      'subagent/end',
      (info) => {
        if (info?.id) subagentNames.delete(info.id)
      },
    )
    return () => {
      offStart()
      offEnd()
      subagentNames.clear()
    }
  })

  // Manage dynamic host tool restriction when profile.restrictHostTools is toggled
  let activeRestrictDispose: (() => void) | null = null
  const syncHostRestriction = () => {
    if (!config.enableHostRestriction) return
    const profile = engine.getActiveProfile()
    const activeWf = engine.resolveEffectiveWorkflow().workflow
    const shouldRestrict = profile.restrictHostTools || activeWf?.hostToolPolicy === 'strict_sandbox'
    if (shouldRestrict && !activeRestrictDispose) {
      activeRestrictDispose = ctx.tools.restrict({ allow: META_TOOL_NAMES })
    } else if (!shouldRestrict && activeRestrictDispose) {
      activeRestrictDispose()
      activeRestrictDispose = null
    }
  }
  syncHostRestriction()
  ctx.effect(() => {
    const unsub = engine.subscribe((ev) => {
      if (ev.type === 'snapshot') syncHostRestriction()
    })
    return () => {
      unsub()
      if (activeRestrictDispose) {
        activeRestrictDispose()
        activeRestrictDispose = null
      }
    }
  })

  const buildAttribution = (exec: {
    agent?: { id?: string }
    callId?: string
    rootCallId?: string
    parent?: { callId?: string }
  }): Partial<AgentAttribution> => {
    const sessionId = exec?.agent?.id
    const subagentName = sessionId ? subagentNames.get(sessionId) : undefined
    return {
      agentClient: 'dsh',
      sessionId,
      subagentName,
      callId: exec?.callId,
      rootCallId: exec?.rootCallId,
      parentCallId: exec?.parent?.callId,
    }
  }

  // Register the 6 autonomous meta-tools projected by @agent-toolbox/core
  for (const meta of engine.getProjectedMetaTools()) {
    const dshParams: Record<string, Record<string, unknown>> = {}
    for (const [k, spec] of Object.entries(meta.parameters)) {
      const entry: Record<string, unknown> = {
        type: spec.type,
        description: spec.description,
      }
      if (spec.required === true) entry.required = true
      if (spec.type === 'object') entry.additionalProperties = true
      dshParams[k] = entry
    }
    ctx.tools.register(
      defineTool({
        name: meta.name,
        description: meta.description,
        parameters: dshParams as Record<string, { type: 'string'; required?: true; description?: string }>,
        output: {
          schema: { type: 'string' },
          render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args, exec) {
          const result = await engine.executeMetaTool(
            meta.name,
            (args ?? {}) as Record<string, unknown>,
            buildAttribution(exec as { agent?: { id?: string }; callId?: string; rootCallId?: string; parent?: { callId?: string } }),
            exec?.signal,
          )
          return typeof result === 'string' ? result : JSON.stringify(result, null, 2)
        },
      }),
    )
  }

  // Expose native /toolbox-build, /toolbox-workflow and /toolbox-orchestrator (with live priority catalog) slash skills
  ctx.inject(['skills' as never], (skillCtx) => {
    const skills = (skillCtx as unknown as { skills?: SkillsLike }).skills
    if (!skills || typeof skills.register !== 'function') return
    skillCtx.effect(() => {
      const d1 = skills.register({
        name: 'toolbox-build',
        description: '调用系统工具「工具包孵化器」：根据接口文档/脚本与需求任务，自动封装公共包 SDK、生成标准工具包、跑通需求并输出效果报告。',
        whenToUse: '当用户希望快速开发接入一个新工具包，或输入 /toolbox-build 时触发。',
        body: TOOLBOX_BUILD_SKILL_MD,
        invocation: { modelInvocable: true, userInvocable: true },
      })
      const d2 = skills.register({
        name: 'toolbox-workflow',
        description: '调用系统工具「工作流编排器」：创建/激活严格顺序链、工具白名单圈地或优先级偏好工作流。',
        whenToUse: '当用户需要编排多工具调用顺序、限定只用某几个工具、临时调整调用优先级或输入 /toolbox-workflow 时触发。',
        body: TOOLBOX_WORKFLOW_SKILL_MD,
        invocation: { modelInvocable: true, userInvocable: true },
      })
      const d3 = skills.register({
        name: 'toolbox-share',
        description: '调用系统工具「经验共享与 MR 中心」：自动匹配工具箱中的 Git 平台工具，将成熟工具或新增方法提为标准化 MR 并支持反向同步。',
        whenToUse: '当用户希望共享工具/方法经验、配置目标 Git 仓库、检查 SSH/提交人匹配或输入 /toolbox-share 时触发。',
        body: TOOLBOX_SHARE_SKILL_MD,
        invocation: { modelInvocable: true, userInvocable: true },
      })
      let disposeOrch = skills.register({
        name: 'toolbox-orchestrator',
        description: 'Agent 工具箱全自治标准调用规范（含实时标签优先级目录与当前激活工作流护栏）。',
        whenToUse: '每当需要调用内部工程工具（流水线、日志、Wiki、接口、脚本）时自动遵循，切勿绕过工具箱手写 curl。',
        body: `${TOOLBOX_ORCHESTRATOR_PROTOCOL_MD}\n\n${engine.buildDynamicCatalogPrompt()}`,
        invocation: { modelInvocable: true, userInvocable: true },
      })
      const unsubCatalog = engine.subscribe((ev) => {
        if (ev.type === 'snapshot') {
          disposeOrch()
          disposeOrch = skills.register({
            name: 'toolbox-orchestrator',
            description: 'Agent 工具箱全自治标准调用规范（含实时标签优先级目录与当前激活工作流护栏）。',
            whenToUse: '每当需要调用内部工程工具（流水线、日志、Wiki、接口、脚本）时自动遵循，切勿绕过工具箱手写 curl。',
            body: `${TOOLBOX_ORCHESTRATOR_PROTOCOL_MD}\n\n${engine.buildDynamicCatalogPrompt()}`,
            invocation: { modelInvocable: true, userInvocable: true },
          })
        }
      })
      return () => {
        unsubCatalog()
        d1()
        d2()
        d3()
        disposeOrch()
      }
    }, 'dsh-plugin-toolbox: slash skills')
  })

  // Expose instant /toolbox-doctor slash command when DSH CommandRuntime is available
  ctx.inject(['commands' as never], (cmdCtx) => {
    const commands = (cmdCtx as unknown as { commands?: CommandsLike }).commands
    if (!commands || typeof commands.register !== 'function') return
    cmdCtx.effect(
      () =>
        commands.register({
          name: 'toolbox-doctor',
          description: '执行工具箱本地环境预检（检查各工具声明的环境变量与本机 CLI 依赖是否就绪）。',
          handler: async () => {
            const items = engine.runDoctorCheck()
            const lines = items.map(
              (item) =>
                `${item.ok ? '✅' : '⚠️'} ${item.instanceName}${item.missingEnv.length ? ` 缺环境变量: ${item.missingEnv.join(', ')}` : ''}${item.missingBins.length ? ` 缺命令: ${item.missingBins.join(', ')}` : ''}`,
            )
            return { ok: true, message: lines.join('\n') || '工具箱环境预检全部通过。' }
          },
        }),
      'dsh-plugin-toolbox: /toolbox-doctor command',
    )
  })

  // Wire authenticated routes on DSH's shared /api channel
  ctx.inject(['connection' as never], (connCtx) => {
    const connection = (connCtx as unknown as { connection?: ConnectionLike }).connection
    if (!connection) return

    const dispatchEndpoint = async (endpoint: string, payload: unknown, signal: AbortSignal): Promise<unknown> => {
      const body = (payload ?? {}) as Record<string, unknown>
      switch (endpoint) {
        case 'snapshot':
          return engine.getSnapshot()
        case 'upsertTemplate':
          return engine.upsertTemplate(body.template as Omit<ToolTemplate, 'createdAt' | 'updatedAt'>)
        case 'deleteTemplate':
          return engine.deleteTemplate(String(body.templateId ?? ''))
        case 'upsertInstance':
          return engine.upsertInstance(body.instance as Omit<ToolInstance, 'createdAt' | 'updatedAt' | 'methods' | 'sdkHelpers'>)
        case 'toggleInstance':
          return engine.toggleInstance(String(body.instanceId ?? ''), Boolean(body.enabled))
        case 'deleteInstance':
          return engine.deleteInstance(String(body.instanceId ?? ''))
        case 'setActiveProfile':
          return engine.setActiveProfile(String(body.profileId ?? ''))
        case 'upsertProfile':
          return engine.upsertProfile(body.profile as ToolboxProfile)
        case 'setTierTags':
          return engine.setTierTags(body.tierTags as TierTagConfig[])
        case 'upsertTierTag':
          return engine.upsertTierTag(body.tag as TierTagConfig)
        case 'deleteTierTag':
          return engine.deleteTierTag(String(body.tagId ?? ''))
        case 'applyTierPriorityPreset':
          return engine.applyTierPriorityPreset(body.preset === 'official_first' ? 'official_first' : 'team_first')
        case 'setInstanceTierTag':
          return engine.setInstanceTierTag(String(body.instanceId ?? ''), String(body.tierTagId ?? ''))
        case 'upsertWorkflow':
          return engine.upsertWorkflow(body.workflow as Omit<ToolboxWorkflow, 'createdAt' | 'updatedAt'>)
        case 'deleteWorkflow':
          return engine.deleteWorkflow(String(body.workflowId ?? ''))
        case 'activateWorkflow':
          return engine.activateWorkflow(
            String(body.workflowId ?? ''),
            typeof body.sessionId === 'string' ? body.sessionId : undefined,
          )
        case 'deactivateWorkflow':
          return engine.deactivateWorkflow(typeof body.sessionId === 'string' ? body.sessionId : undefined)
        case 'scanGitEnvironment':
          return engine.scanGitEnvironment(typeof body.repoUrl === 'string' ? body.repoUrl : undefined)
        case 'updateSharePolicy':
          return engine.updateSharePolicy((body.patch ?? {}) as Partial<SharePolicy>)
        case 'upsertShareTarget':
          return engine.upsertShareTarget(body.target as ShareTargetConfig)
        case 'deleteShareTarget':
          return engine.deleteShareTarget(String(body.targetId ?? ''))
        case 'toggleInstanceShare':
          return engine.toggleInstanceShare(String(body.instanceId ?? ''), Boolean(body.shareEnabled))
        case 'previewShare':
          return engine.previewShare(body as unknown as ShareRequestInput)
        case 'shareToMr':
          return engine.shareToMr(body as unknown as ShareRequestInput)
        case 'pullFromRegistryDirectory':
          return engine.pullFromRegistryDirectory(String(body.registryDir ?? ''))
        case 'invoke':
          return engine.invoke({
            instanceId: String(body.instanceId ?? ''),
            methodName: typeof body.methodName === 'string' ? body.methodName : undefined,
            args: (body.args ?? {}) as Record<string, unknown>,
            attribution: (body.attribution ?? { agentClient: 'manual' }) as Partial<AgentAttribution>,
            signal,
          })
        case 'createMethod':
          return engine.createMethod(body as unknown as CreateMethodInput)
        case 'promoteMethod':
          return engine.promoteMethod(String(body.instanceId ?? ''), String(body.methodId ?? ''))
        case 'archiveMethod':
          return engine.archiveMethod(String(body.instanceId ?? ''), String(body.methodId ?? ''))
        case 'updatePromotionPolicy':
          return engine.updatePromotionPolicy(
            typeof body.instanceId === 'string' ? body.instanceId : null,
            (body.patch ?? {}) as Partial<PromotionPolicy>,
          )
        case 'cleanupStaleMethods':
          return engine.cleanupStaleMethods(typeof body.instanceId === 'string' ? body.instanceId : undefined)
        case 'submitFeedback':
          return engine.submitFeedback(
            String(body.runId ?? ''),
            Boolean(body.useful),
            typeof body.note === 'string' ? body.note : undefined,
          )
        case 'runDoctorCheck':
          return engine.runDoctorCheck()
        case 'resolveApproval':
          return engine.resolveApproval(String(body.runId ?? ''), body.decision as ApprovalDecision)
        case 'cancelRun':
          return engine.cancelRun(String(body.runId ?? ''))
        case 'clearRuns':
          engine.clearRuns()
          return true
        case 'exportPack':
          return engine.exportTemplatePack(body as { name?: string; description?: string; includeInstances?: boolean })
        case 'importPack':
          return engine.importTemplatePack(
            body.pack as TemplatePack,
            body.mode === 'replace' ? 'replace' : 'merge',
          )
        case 'clearDemoItems':
          engine.clearDemoItems()
          return true
        case 'restoreDemoPack':
          engine.restoreDemoPack()
          return true
        default:
          throw new Error(`Unknown toolbox endpoint: ${endpoint}`)
      }
    }

    connCtx.effect(
      () =>
        connection.fetch.register({
          path: '/api/toolbox/rpc',
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => {
            try {
              const reqJson = (await request.json()) as { endpoint?: string; payload?: unknown }
              const value = await dispatchEndpoint(String(reqJson.endpoint ?? ''), reqJson.payload, request.signal)
              return new Response(JSON.stringify({ ok: true, value }), {
                status: 200,
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
              })
            } catch (err) {
              return new Response(
                JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
                {
                  status: 400,
                  headers: { 'Content-Type': 'application/json; charset=utf-8' },
                },
              )
            }
          },
        }),
      'dsh-plugin-toolbox: /api/toolbox/rpc',
    )

    connCtx.effect(
      () =>
        connection.fetch.register({
          path: '/api/toolbox/events',
          methods: ['GET'],
          requestBody: 'buffered',
          fetch: async (request) => {
            const encoder = new TextEncoder()
            let cleanup: (() => void) | undefined
            const stream = new ReadableStream<Uint8Array>({
              start(controller) {
                const send = (data: unknown) => {
                  try {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
                  } catch {
                    cleanup?.()
                  }
                }
                send({ type: 'snapshot', snapshot: engine.getSnapshot() })
                const unsub = engine.subscribe((ev) => send(ev))
                const keepalive = setInterval(() => {
                  try {
                    controller.enqueue(encoder.encode(': keepalive\n\n'))
                  } catch {
                    cleanup?.()
                  }
                }, 20000)
                cleanup = () => {
                  clearInterval(keepalive)
                  unsub()
                  try {
                    controller.close()
                  } catch {
                    // already closed
                  }
                }
                request.signal.addEventListener('abort', () => cleanup?.(), { once: true })
              },
              cancel() {
                cleanup?.()
              },
            })

            return new Response(stream, {
              status: 200,
              headers: {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                Connection: 'keep-alive',
              },
            })
          },
        }),
      'dsh-plugin-toolbox: /api/toolbox/events',
    )
  })
}
