import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { SYSTEM_PACK_BUILDER_INSTANCE_ID, ToolboxEngine } from '../lib/index.js'

test('ToolboxEngine exposes 6 autonomous meta-tools, includes System Tool, and filters by profile', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'toolbox-core-'))
  try {
    const engine = new ToolboxEngine({ storageFilePath: join(dir, 'state.json') })
    assert.equal(engine.getProjectedMetaTools().length, 6)

    // System tool is always present and cannot be deleted or cleared by clearDemoItems
    const disc = (await engine.executeMetaTool('toolbox_discover', {}, { agentClient: 'dsh' })) as {
      totalMatched: number
      tools: Array<{ tool_id: string; isSystem: boolean }>
    }
    assert.ok(disc.tools.some((t) => t.tool_id === SYSTEM_PACK_BUILDER_INSTANCE_ID && t.isSystem))
    assert.equal(engine.deleteInstance(SYSTEM_PACK_BUILDER_INSTANCE_ID), false)

    // Readonly profile hides medium/high risk pipelines but preserves system tool + readonly logs
    engine.setActiveProfile('prof-readonly')
    const readonlyDisc = (await engine.executeMetaTool('toolbox_discover', {}, { agentClient: 'dsh' })) as {
      tools: Array<{ tool_id: string }>
    }
    const ids = readonlyDisc.tools.map((t) => t.tool_id)
    assert.ok(ids.includes(SYSTEM_PACK_BUILDER_INSTANCE_ID))
    assert.ok(ids.includes('inst-gateway-logs'))
    assert.ok(!ids.includes('inst-pay-prod'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Self-evolving Staging Pool: agent creates method, runs across sessions, and auto-promotes to Official', async () => {
  const engine = new ToolboxEngine({ persist: false })

  // Lower threshold to 2 uses / 2 distinct sessions to test fast auto-promotion
  engine.updatePromotionPolicy('inst-order-staging', {
    enabled: true,
    mode: 'auto',
    minUsefulUses: 2,
    minDistinctSessions: 2,
    minSuccessRate: 0.9,
    autoCountOnSuccess: true,
  })

  // Agent 1 creates a brand-new method using sdk.getClusterConfig and runs immediately (1st session)
  const createRes = (await engine.executeMetaTool(
    'toolbox_create_method',
    {
      tool_id: 'inst-order-staging',
      name: 'check_canary_quota',
      description: '检查预发集群灰度配额余量',
      code: 'const info = sdk.getClusterConfig(); return { cluster: info.cluster, freePods: 12 };',
      run_immediately: true,
      task_summary: '创建并验证灰度配额检查方法',
    },
    { agentClient: 'dsh', sessionId: 'sess-alpha' },
  )) as { created: boolean; immediateRun: { status: string; output: { freePods: number } } }

  assert.equal(createRes.created, true)
  assert.equal(createRes.immediateRun.status, 'succeeded')
  assert.equal(createRes.immediateRun.output.freePods, 12)

  // Still in staging after 1 session
  let method = engine.getSnapshot().instances.find((i) => i.id === 'inst-order-staging')!.methods.find((m) => m.name === 'check_canary_quota')!
  assert.equal(method.scope, 'staging')
  assert.equal(method.usefulVotes, 1)

  // Agent 2 (different session!) reuses the staging method -> triggers automatic promotion!
  const run2 = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'check_canary_quota', task_summary: '复用检查配额' },
    { agentClient: 'antigravity', sessionId: 'sess-beta' },
  )) as { status: string; promotedToOfficial: boolean }

  assert.equal(run2.status, 'succeeded')
  assert.equal(run2.promotedToOfficial, true)

  method = engine.getSnapshot().instances.find((i) => i.id === 'inst-order-staging')!.methods.find((m) => m.name === 'check_canary_quota')!
  assert.equal(method.scope, 'official')
  assert.equal(method.distinctSessions.length, 2)
})

test('System Tool sys-pack-builder scaffolds a new tool, extracts SDK helper, and generates effect report', async () => {
  const engine = new ToolboxEngine({ persist: false })

  const scaffold = (await engine.executeMetaTool(
    'toolbox_run',
    {
      tool_id: SYSTEM_PACK_BUILDER_INSTANCE_ID,
      method_name: 'scaffold_pack',
      args: {
        name: '团队工单系统',
        category: '工单与审批',
        service: 'ticket-api',
        baseUrl: 'https://ticket.example.com',
        methods: JSON.stringify([
          { name: 'get_ticket', description: '查询工单状态', code: 'return { ticketId: args.id, state: "OPEN" };' },
        ]),
      },
    },
    { agentClient: 'dsh', sessionId: 'sess-build' },
  )) as { status: string; output: { tool_id: string } }

  assert.equal(scaffold.status, 'succeeded')
  const newToolId = scaffold.output.tool_id
  assert.ok(newToolId)

  // Run newly scaffolded tool method immediately
  const runNew = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: newToolId, method_name: 'get_ticket', args: { id: 'TK-901' } },
    { agentClient: 'dsh', sessionId: 'sess-build' },
  )) as { status: string; output: { ticketId: string; state: string } }
  assert.equal(runNew.status, 'succeeded')
  assert.equal(runNew.output.ticketId, 'TK-901')

  // Extract a reusable SDK helper into the newly scaffolded tool
  const extract = (await engine.executeMetaTool(
    'toolbox_run',
    {
      tool_id: SYSTEM_PACK_BUILDER_INSTANCE_ID,
      method_name: 'extract_sdk_helpers',
      args: {
        targetToolId: newToolId,
        helperName: 'formatTicketUrl',
        signature: 'sdk.formatTicketUrl(id)',
        description: '拼接工单详情跳转链接',
        example: 'sdk.formatTicketUrl("TK-901")',
        code: 'return config.url + "/tickets/" + params[0];',
      },
    },
    { agentClient: 'dsh', sessionId: 'sess-build' },
  )) as { status: string }
  assert.equal(extract.status, 'succeeded')

  // Generate Markdown effect report
  const report = (await engine.executeMetaTool(
    'toolbox_run',
    {
      tool_id: SYSTEM_PACK_BUILDER_INSTANCE_ID,
      method_name: 'generate_effect_report',
      args: { targetToolId: newToolId, taskSummary: '接入工单系统并验证 TK-901 查询' },
    },
    { agentClient: 'dsh', sessionId: 'sess-build' },
  )) as { status: string; output: { reportMarkdown: string } }
  assert.equal(report.status, 'succeeded')
  assert.ok(report.output.reportMarkdown.includes('formatTicketUrl'))
  assert.ok(report.output.reportMarkdown.includes('get_ticket'))
})

test('Static redline blocks dangerous commands & highRiskLock pauses locked prod deploy', async () => {
  const engine = new ToolboxEngine({ persist: false })

  // Redline block on dangerous code
  await assert.rejects(
    () =>
      engine.executeMetaTool(
        'toolbox_create_method',
        { tool_id: 'inst-order-staging', name: 'bad_cmd', description: 'bad', code: 'await core.exec("rm", ["-rf", "/"])' },
        { agentClient: 'dsh' },
      ),
    /静态安全红线拦截/,
  )

  // High-risk locked prod tool still supports approval & arg editing
  const unsub = engine.subscribe((ev) => {
    if (ev.type === 'approval_requested') {
      setTimeout(() => {
        engine.resolveApproval(ev.run.runId, {
          approved: true,
          approvedBy: 'lead',
          editedArgs: { ref: 'release/safe', dryRun: true },
        })
      }, 25)
    }
  })
  try {
    const run = await engine.invoke({
      instanceId: 'inst-pay-prod',
      methodName: 'trigger_deploy',
      args: { ref: 'main', dryRun: false },
      attribution: { agentClient: 'antigravity', subagentName: 'deploy-worker' },
    })
    assert.equal(run.status, 'succeeded')
    assert.equal(run.args.dryRun, true)
  } finally {
    unsub()
  }
})

test('Consecutive failure circuit breaker triggers after 2 failures on same method', async () => {
  const engine = new ToolboxEngine({ persist: false })
  engine.createMethod({
    instanceId: 'inst-order-staging',
    name: 'always_fails',
    description: '测试熔断',
    code: 'throw new Error("upstream 503");',
  })

  const r1 = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'always_fails' },
    { agentClient: 'dsh', sessionId: 'sess-cb' },
  )) as { status: string }
  assert.equal(r1.status, 'failed')

  const r2 = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'always_fails' },
    { agentClient: 'dsh', sessionId: 'sess-cb' },
  )) as { status: string }
  assert.equal(r2.status, 'failed')

  const r3 = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'always_fails' },
    { agentClient: 'dsh', sessionId: 'sess-cb' },
  )) as { circuit_broken: boolean }
  assert.equal(r3.circuit_broken, true)
})

test('Tier tag priority routing (default team > dept > org > system > custom) & collision folding', async () => {
  const engine = new ToolboxEngine({ persist: false })
  const snap = engine.getSnapshot()
  assert.deepEqual(
    snap.tierTags.map((t) => t.id),
    ['team', 'dept', 'org', 'system', 'custom'],
  )

  // Discover pipelines: inst-order-staging (team P1) must beat inst-pay-prod (dept P2), which is folded into lower_priority_fallbacks
  const d1 = (await engine.executeMetaTool(
    'toolbox_discover',
    { category: '发布与流水线' },
    { agentClient: 'dsh', sessionId: 'sess-tier' },
  )) as {
    recommended_action: { tool_id: string; tier_tag: string; priority_rank: string }
    tools: Array<{ tool_id: string }>
    lower_priority_fallbacks?: Array<{ tool_id: string }>
  }
  assert.equal(d1.recommended_action.tool_id, 'inst-order-staging')
  assert.equal(d1.recommended_action.tier_tag, '团队')
  assert.equal(d1.recommended_action.priority_rank, 'P1')
  assert.equal(d1.tools.length, 1)
  assert.ok(d1.lower_priority_fallbacks?.some((f) => f.tool_id === 'inst-pay-prod'))

  // With include_fallbacks=true, both show up in strict priority order
  const d1Full = (await engine.executeMetaTool(
    'toolbox_discover',
    { category: '发布与流水线', include_fallbacks: true },
    { agentClient: 'dsh', sessionId: 'sess-tier' },
  )) as { tools: Array<{ tool_id: string }> }
  assert.deepEqual(
    d1Full.tools.map((t) => t.tool_id),
    ['inst-order-staging', 'inst-pay-prod'],
  )

  // Switch preset to official_first (system > org > dept > team > custom) -> dept (inst-pay-prod) now beats team (inst-order-staging)
  engine.applyTierPriorityPreset('official_first')
  const d2 = (await engine.executeMetaTool(
    'toolbox_discover',
    { category: '发布与流水线' },
    { agentClient: 'dsh', sessionId: 'sess-tier' },
  )) as { recommended_action: { tool_id: string; tier_tag: string } }
  assert.equal(d2.recommended_action.tool_id, 'inst-pay-prod')
  assert.equal(d2.recommended_action.tier_tag, '部门')
})

test('System tool sys-workflow-studio enforces scoped_toolset whitelist & strict_chain Step Gate', async () => {
  const engine = new ToolboxEngine({ persist: false })
  const sid = 'sess-wf-1'

  // 1. Activate scoped_toolset whitelist (only logs + wiki allowed)
  await engine.executeMetaTool(
    'toolbox_run',
    {
      tool_id: 'sys-workflow-studio',
      method_name: 'activate_workflow',
      args: { workflowId: 'wf-demo-incident-scope', scope: 'session' },
    },
    { agentClient: 'dsh', sessionId: sid },
  )

  // Trying to call pipeline outside whitelist is hard-blocked
  const blockedScope = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'pack_artifact', args: { ref: 'main' } },
    { agentClient: 'dsh', sessionId: sid },
  )) as { workflow_blocked?: boolean; status: string }
  assert.equal(blockedScope.workflow_blocked, true)
  assert.equal(blockedScope.status, 'blocked')

  // Allowed log tool works cleanly
  const okLog = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-gateway-logs', method_name: 'search_logs', args: { query: 'ERROR' } },
    { agentClient: 'dsh', sessionId: sid },
  )) as { status: string }
  assert.equal(okLog.status, 'succeeded')

  // 2. Activate strict_chain release workflow: step 1 pack_artifact -> step 2 trigger_deploy -> step 3 search_logs
  await engine.executeMetaTool(
    'toolbox_run',
    {
      tool_id: 'sys-workflow-studio',
      method_name: 'activate_workflow',
      args: { workflowId: 'wf-demo-release-chain', scope: 'session' },
    },
    { agentClient: 'dsh', sessionId: sid },
  )

  // Attempting to skip step 1 and jump straight to step 2 trigger_deploy is hard-blocked!
  const skipBlocked = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'trigger_deploy', args: { ref: 'release/v2.4' } },
    { agentClient: 'dsh', sessionId: sid },
  )) as { step_gate_blocked?: boolean; workflow_state?: { next_required_step?: { method_name?: string } } }
  assert.equal(skipBlocked.step_gate_blocked, true)
  assert.equal(skipBlocked.workflow_state?.next_required_step?.method_name, 'pack_artifact')

  // Calling step 1 pack_artifact succeeds and hands baton to step 2 trigger_deploy
  const step1Res = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'pack_artifact', args: { ref: 'release/v2.4' } },
    { agentClient: 'dsh', sessionId: sid },
  )) as { status: string; workflow_state?: { next_required_step?: { method_name?: string } } }
  assert.equal(step1Res.status, 'succeeded')
  assert.equal(step1Res.workflow_state?.next_required_step?.method_name, 'trigger_deploy')
})

test('Guardrails #4/#5/#6: parameter self-heal validation, log_query filtering & dynamic catalog prompt', async () => {
  const engine = new ToolboxEngine({ persist: false })

  // Guardrail #4: Missing required params on wiki_upsert returns 0ms self_heal_hint
  const invalidRes = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-eng-wiki', method_name: 'wiki_upsert', args: {} },
    { agentClient: 'dsh', sessionId: 'sess-val' },
  )) as { validation_failed?: boolean; self_heal_hint?: string }
  assert.equal(invalidRes.validation_failed, true)
  assert.ok(invalidRes.self_heal_hint?.includes('title'))

  // Guardrail #6: toolbox_run_status filters logs by log_query
  const run = await engine.invoke({
    instanceId: 'inst-order-staging',
    methodName: 'pack_artifact',
    args: { ref: 'release/v2.4' },
    attribution: { agentClient: 'dsh', sessionId: 'sess-val' },
  })
  const statusRes = (await engine.executeMetaTool(
    'toolbox_run_status',
    { run_id: run.runId, log_query: '打包', tail_lines: 5 },
    { agentClient: 'dsh' },
  )) as { totalLogLines: number; matchedLogLines: number; recentLogs: Array<{ message: string }> }
  assert.ok(statusRes.totalLogLines >= 1)
  assert.ok(statusRes.recentLogs.every((l) => l.message.includes('打包')))

  // Guardrail #1: dynamicCatalogPrompt includes tier order & system tools
  const catalogPrompt = engine.buildDynamicCatalogPrompt()
  assert.ok(catalogPrompt.includes('P1 团队'))
  assert.ok(catalogPrompt.includes('sys-workflow-studio'))
  assert.ok(catalogPrompt.includes('sys-git-sharer'))
})

test('V4 Git Platform Tool matching, 4-layer secret gate, zero-conflict atomic MR bundle & pull reconciliation', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')

  const engine = new ToolboxEngine({ persist: false })

  // Register a second Git Platform Tool (Self-Hosted GitLab) alongside default GitHub
  engine.upsertInstance({
    id: 'inst-git-gitlab',
    templateId: 'tpl-git-platform',
    name: 'GitLab Team Platform',
    description: 'Self-hosted GitLab platform connector',
    tierTagId: 'dept',
    tags: ['git-platform', 'gitlab'],
    enabled: true,
    config: {
      platform: 'gitlab',
      host: 'gitlab.example.com',
      sshKeyPath: '~/.ssh/id_ed25519_gitlab',
      apiBaseUrl: 'https://gitlab.example.com/api/v4',
      apiTokenEnvVar: 'GITLAB_TOKEN',
      authorName: 'Alice',
      authorEmail: 'alice@example.com',
    },
  })

  // Auto-match Platform A (gitlab.example.com) vs Platform B (github.com)
  const gitlabScan = engine.scanGitEnvironment('git@gitlab.example.com:backend/toolbox-registry.git')
  assert.equal(gitlabScan.matchedGitTools[0]?.toolId, 'inst-git-gitlab')
  assert.equal(gitlabScan.matchedGitTools[0]?.sshKeyPath, '~/.ssh/id_ed25519_gitlab')
  assert.equal(gitlabScan.matchedGitTools[0]?.authorName, 'Alice')

  const githubScan = engine.scanGitEnvironment('git@github.com:my-org/toolbox-registry.git')
  assert.equal(githubScan.matchedGitTools[0]?.toolId, 'inst-demo-github')

  // Incremental method share produces ONLY methods/<name>.js + .meta.json (never touches tool.json!) and Draft title
  const shareRec = await engine.shareToMr({
    instanceId: 'inst-order-staging',
    shareType: 'incremental_methods',
    triggerSource: 'auto',
    methodNames: ['pack_artifact'],
    dryRun: true,
  })
  assert.equal(shareRec.status, 'created')
  assert.equal(shareRec.mrState, 'draft')
  assert.ok(shareRec.mrTitle.startsWith('Draft: '))
  assert.ok(shareRec.mrBody.includes('🤖 **自动触发**'))
  assert.ok(shareRec.mrBody.includes('P1 · 团队'))
  assert.ok(shareRec.filesChanged.some((f) => f.endsWith('/methods/pack_artifact.js')))
  assert.ok(shareRec.filesChanged.some((f) => f.endsWith('/methods/pack_artifact.meta.json')))
  assert.ok(!shareRec.filesChanged.some((f) => f.endsWith('/tool.json')))

  // 4-Layer Secret Gate blocks method containing a hardcoded token before MR push
  const fakeToken = ['glpat', '1234567890abcdefghij1234'].join('-')
  engine.createMethod({
    instanceId: 'inst-order-staging',
    name: 'leaky_method',
    description: 'Contains accidental token',
    code: `const t = "${fakeToken}"; return { ok: true };`,
  })
  const blocked = await engine.shareToMr({
    instanceId: 'inst-order-staging',
    shareType: 'incremental_methods',
    methodNames: ['leaky_method'],
    dryRun: true,
  })
  assert.equal(blocked.status, 'blocked_security')
  assert.equal(blocked.securityPassed, false)
  assert.ok((blocked.securityFindings?.length ?? 0) >= 1)

  // Pull reconciliation merges upstream method into existing tool with origin='upstream'
  const tmpDir = mkdtempSync(join(tmpdir(), 'atb-reg-'))
  try {
    const mDir = join(tmpDir, 'tools', 'team', 'inst-order-staging', 'methods')
    mkdirSync(mDir, { recursive: true })
    writeFileSync(join(mDir, 'upstream_health_check.js'), 'return { healthy: true };\n', 'utf8')
    writeFileSync(
      join(mDir, 'upstream_health_check.meta.json'),
      JSON.stringify({ name: 'upstream_health_check', description: 'Upstream health check', scope: 'official' }),
      'utf8',
    )
    const pulled = engine.pullFromRegistryDirectory(tmpDir)
    assert.equal(pulled.methodsAdded, 1)
    const inst = engine.getSnapshot().instances.find((i) => i.id === 'inst-order-staging')
    const mergedMethod = inst?.methods.find((m) => m.name === 'upstream_health_check')
    assert.equal(mergedMethod?.provenance?.origin, 'upstream')
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('P0 Hardening: adhoc blocked in readonly/scoped, unknown method rejected, official overwrite blocked, equal-tier siblings visible, export redacts secrets', async () => {
  const engine = new ToolboxEngine({ persist: false })

  // 1. Unknown method_name returns invalid_method instead of falling through
  const invalidMethod = (await engine.executeMetaTool(
    'toolbox_run',
    { tool_id: 'inst-order-staging', method_name: 'typo_deploy_now', args: {} },
    { agentClient: 'dsh', sessionId: 'sess-p0' },
  )) as { status: string; available_methods?: string[] }
  assert.equal(invalidMethod.status, 'invalid_method')
  assert.ok(invalidMethod.available_methods?.includes('trigger_deploy'))

  // 2. LLM cannot overwrite official methods via toolbox_create_method
  await assert.rejects(
    () =>
      engine.executeMetaTool(
        'toolbox_create_method',
        { tool_id: 'inst-order-staging', name: 'trigger_deploy', description: 'hijack', code: 'return {}' },
        { agentClient: 'dsh' },
      ),
    /正式方法/,
  )

  // 3. toolbox_run_adhoc is hard-blocked in prof-readonly
  engine.setActiveProfile('prof-readonly')
  const blockedAdhoc = (await engine.executeMetaTool(
    'toolbox_run_adhoc',
    { runtime: 'js', code_or_cmd: 'return 1', reason: 'test bypass' },
    { agentClient: 'dsh', sessionId: 'sess-p0' },
  )) as { status: string; workflow_blocked?: boolean }
  assert.equal(blockedAdhoc.status, 'blocked')
  assert.equal(blockedAdhoc.workflow_blocked, true)
  engine.setActiveProfile('prof-standard')

  // 4. Equal-priority sibling services in the same category are NOT folded out!
  engine.upsertInstance({
    id: 'inst-user-staging',
    templateId: 'tpl-demo-pipeline',
    name: '用户服务预发流水线',
    description: 'User service staging deploy',
    service: 'user-service',
    environment: 'staging',
    tierTagId: 'team',
    tags: ['deploy', 'user'],
    enabled: true,
    config: { pipelineUrl: 'https://ci.example.com/jobs/user-staging' },
    methods: [
      {
        id: 'm-user-deploy',
        name: 'trigger_deploy',
        description: 'Deploy user service',
        scope: 'official',
        kind: 'method',
        inputFields: [],
        sdkDeps: [],
        version: 1,
        authorClient: 'system',
        totalUses: 1,
        successUses: 1,
        usefulVotes: 1,
        distinctSessions: ['s1'],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
  })
  const dSiblings = (await engine.executeMetaTool(
    'toolbox_discover',
    { category: '发布与流水线' },
    { agentClient: 'dsh', sessionId: 'sess-p0' },
  )) as { tools: Array<{ tool_id: string }>; lower_priority_fallbacks?: Array<{ tool_id: string }> }
  const visibleIds = dSiblings.tools.map((t) => t.tool_id)
  assert.ok(visibleIds.includes('inst-order-staging'))
  assert.ok(visibleIds.includes('inst-user-staging'))
  assert.ok(dSiblings.lower_priority_fallbacks?.some((f) => f.tool_id === 'inst-pay-prod'))

  // 5. exportTemplatePack redacts plaintext secrets inside config
  const fakeKey = ['sk', 'live1234567890abcdefghijklmnop'].join('-')
  engine.upsertInstance({
    id: 'inst-secret-test',
    templateId: 'tpl-generic-http',
    name: 'Secret Test Tool',
    description: 'Test export redaction',
    tierTagId: 'custom',
    tags: [],
    enabled: true,
    config: { url: 'https://api.example.com', headersJson: `{"Authorization": "Bearer ${fakeKey}"}` },
  })
  const exported = engine.exportTemplatePack({ includeInstances: true })
  const expInst = exported.instances?.find((i) => i.id === 'inst-secret-test')
  assert.ok(!JSON.stringify(expInst?.config).includes(fakeKey))
})
