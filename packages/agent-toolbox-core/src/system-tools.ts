import type { PromotionPolicy, SharePolicy, ShareTargetConfig, TierTagConfig, ToolInstance, ToolTemplate } from './types.js'

const SYS_NOW = '2026-12-11T00:00:00.000Z'

export const SYSTEM_PACK_BUILDER_TEMPLATE_ID = 'tpl-sys-pack-builder'
export const SYSTEM_PACK_BUILDER_INSTANCE_ID = 'sys-pack-builder'

export const SYSTEM_WORKFLOW_STUDIO_TEMPLATE_ID = 'tpl-sys-workflow-studio'
export const SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID = 'sys-workflow-studio'

export const SYSTEM_GIT_SHARER_TEMPLATE_ID = 'tpl-sys-git-sharer'
export const SYSTEM_GIT_SHARER_INSTANCE_ID = 'sys-git-sharer'

export const GIT_PLATFORM_TEMPLATE_ID = 'tpl-git-platform'

/** Default organizational tier priority order: Team (P1) > Dept (P2) > Platform/Org (P3) > System (P4) > Custom (P5). */
export const DEFAULT_TIER_TAGS: TierTagConfig[] = [
  {
    id: 'team',
    label: '团队',
    color: '#7c3aed',
    description: '团队专属封装（最贴近当前业务服务规范，默认 P1 最优先调用）',
    builtIn: true,
  },
  {
    id: 'dept',
    label: '部门',
    color: '#2563eb',
    description: '部门/业务线公共工具（同部门多服务共用）',
    builtIn: true,
  },
  {
    id: 'org',
    label: '组织平台',
    color: '#0891b2',
    description: '组织/基础架构中台通用工具',
    builtIn: true,
  },
  {
    id: 'system',
    label: '系统',
    color: '#4f46e5',
    description: '工具箱默认内置系统级元工具（孵化器、工作流编排器、经验共享中心）',
    builtIn: true,
  },
  {
    id: 'custom',
    label: '自定义',
    color: '#64748b',
    description: '个人或项目自定义工具标签（可自由调整优先级与新增标签）',
    builtIn: true,
  },
]

export const TIER_PRIORITY_PRESETS: Record<'team_first' | 'official_first', string[]> = {
  team_first: ['team', 'dept', 'org', 'system', 'custom'],
  official_first: ['system', 'org', 'dept', 'team', 'custom'],
}

export const DEFAULT_PROMOTION_POLICY: PromotionPolicy = {
  enabled: true,
  mode: 'auto',
  minUsefulUses: 5,
  minDistinctSessions: 3,
  minSuccessRate: 0.9,
  staleExpireDays: 14,
  autoCountOnSuccess: true,
}

export const DEFAULT_SHARE_TARGETS: ShareTargetConfig[] = [
  {
    id: 'target-github-main',
    name: '团队共享工具仓 (GitHub / Self-Hosted Git)',
    repoUrl: 'git@github.com:your-org/agent-toolbox-registry.git',
    baseBranch: 'main',
    enabled: true,
  },
]

export const DEFAULT_SHARE_POLICY: SharePolicy = {
  autoTriggerEnabled: true,
  autoMrState: 'draft',
  newToolMinUses: 5,
  newToolMinSessions: 2,
  newToolMinSuccessRate: 0.85,
  autoShareOnMethodPromote: true,
  activeTargetId: 'target-github-main',
}

export const SYSTEM_PACK_BUILDER_TEMPLATE: ToolTemplate = {
  id: SYSTEM_PACK_BUILDER_TEMPLATE_ID,
  name: '工具包孵化器 (系统工具)',
  category: '系统工具',
  icon: 'sparkles',
  description:
    '默认内置系统工具（暴露 /toolbox-build 命令）：根据接口文档/curl/脚本与真实任务需求，自动封装公共包 SDK 造轮子语句、生成标准工具包、跑通需求任务并输出结构化效果报告。',
  driver: 'system',
  riskLevel: 'low',
  requiresApproval: false,
  isSystem: true,
  configFields: [
    { key: 'defaultPackAuthor', label: '默认工具包作者标识', type: 'string', defaultValue: 'engineering-team' },
    { key: 'autoExtractSdk', label: '任务完成后自动二次提炼公共包 SDK 语句', type: 'boolean', defaultValue: true },
  ],
  inputFields: [
    {
      key: 'requirement',
      label: '用户需求任务描述',
      type: 'textarea',
      required: true,
      placeholder: '例如：接入团队 CI/CD 流水线接口，并顺手把 order-service 部署到 staging 看效果',
    },
    {
      key: 'sourceMaterial',
      label: '原始参考素材（API 文档 / curl / 脚本片段，可选）',
      type: 'textarea',
      placeholder: '粘贴接口文档、curl 命令或现有脚本...',
    },
  ],
  driverConfig: { type: 'system', system: { systemToolId: 'sys-pack-builder' } },
  examples: [
    'toolbox_run({ tool_id: "sys-pack-builder", method_name: "scaffold_pack", args: { name: "工单系统", category: "工单与审批", service: "ticket-api", baseUrl: "https://ticket.example.com", methods: [...] } })',
    'toolbox_run({ tool_id: "sys-pack-builder", method_name: "doctor_check", args: {} })',
  ],
  createdAt: SYS_NOW,
  updatedAt: SYS_NOW,
}

export const SYSTEM_PACK_BUILDER_INSTANCE: ToolInstance = {
  id: SYSTEM_PACK_BUILDER_INSTANCE_ID,
  templateId: SYSTEM_PACK_BUILDER_TEMPLATE_ID,
  name: '工具包孵化器',
  description:
    '系统内置默认工具（人类可直接输入 /toolbox-build 触发）：边完成真实业务需求，边自动抽离公共包 SDK 造轮子语句、沉淀标准工具包并输出效果报告。',
  service: 'agent-toolbox-system',
  environment: 'system',
  tierTagId: 'system',
  tags: ['system', 'builder', 'slash-command:/toolbox-build'],
  concurrencyPolicy: 'parallel',
  enabled: true,
  isSystem: true,
  highRiskLock: false,
  config: { defaultPackAuthor: 'engineering-team', autoExtractSdk: true },
  methods: [
    {
      id: 'sys-m-scaffold',
      name: 'scaffold_pack',
      description: '一键创建并注册标准工具包（含工具实例、首批正式方法、公共包 SDK 造轮子语句与依赖声明）',
      scope: 'official',
      kind: 'method',
      inputFields: [
        { key: 'name', label: '工具名称', type: 'string', required: true },
        { key: 'category', label: '所属分类', type: 'string', defaultValue: '自定义工程工具' },
        { key: 'service', label: '关联服务名', type: 'string' },
        { key: 'environment', label: '环境标识', type: 'string', defaultValue: 'staging' },
        { key: 'baseUrl', label: '基础地址 URL', type: 'url' },
        { key: 'description', label: '工具描述', type: 'string' },
        { key: 'methods', label: '首批方法数组 JSON', type: 'json' },
        { key: 'sdkHelpers', label: '公共包 SDK 语句数组 JSON', type: 'json' },
        { key: 'requiresEnv', label: '依赖环境变量名列表', type: 'json' },
      ],
      sdkDeps: ['sdk.registerTool', 'sdk.addSdkHelper'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-m-extract-sdk',
      name: 'extract_sdk_helpers',
      description: '将脚本或临时方法中的通用请求/鉴权/轮询/解析逻辑自动封装为工具的公共包 SDK 语句，供后续 Agent 造轮子复用',
      scope: 'official',
      kind: 'method',
      inputFields: [
        { key: 'targetToolId', label: '目标工具 ID', type: 'string', required: true },
        { key: 'helperName', label: '公共函数名', type: 'string', required: true },
        { key: 'signature', label: '调用签名', type: 'string', required: true },
        { key: 'description', label: '一句话用途', type: 'string', required: true },
        { key: 'example', label: '单行造轮子示例语句', type: 'string', required: true },
        { key: 'code', label: '函数实现代码', type: 'textarea', required: true },
        { key: 'promoteImmediate', label: '直接写入正式公共包', type: 'boolean', defaultValue: true },
      ],
      sdkDeps: ['sdk.addSdkHelper', 'sdk.validateCode'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-m-report',
      name: 'generate_effect_report',
      description: '汇总某工具包最近任务执行效果、沉淀的正式方法与公共包造轮子语句，自动生成结构化 Markdown 效果报告',
      scope: 'official',
      kind: 'method',
      inputFields: [
        { key: 'targetToolId', label: '目标工具 ID', type: 'string', required: true },
        { key: 'taskSummary', label: '本次完成的业务需求描述', type: 'string' },
      ],
      sdkDeps: ['sdk.renderReport'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-m-doctor',
      name: 'doctor_check',
      description: '对工具箱中所有工具执行本地环境预检（检查 requires 声明的环境变量与本机 CLI 命令是否就绪）',
      scope: 'official',
      kind: 'method',
      inputFields: [],
      sdkDeps: ['sdk.checkEnvironment'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
  ],
  sdkHelpers: [
    {
      name: 'registerTool',
      signature: 'sdk.registerTool(packSpec)',
      description: '向本地共享目录 ~/.agent-toolbox/ 注册标准化工具实例与方法集',
      example: 'await toolbox_run({ tool_id: "sys-pack-builder", method_name: "scaffold_pack", args: {...} })',
      version: 'v1.0.0',
      scope: 'official',
    },
    {
      name: 'addSdkHelper',
      signature: 'sdk.addSdkHelper(toolId, helperSpec)',
      description: '往指定工具的公共包 SDK 沉淀可复用的造轮子语句',
      example: 'await toolbox_run({ tool_id: "sys-pack-builder", method_name: "extract_sdk_helpers", args: {...} })',
      version: 'v1.0.0',
      scope: 'official',
    },
    {
      name: 'validateCode',
      signature: 'sdk.validateCode(source)',
      description: '毫秒级静态红线扫描与凭据脱敏校验',
      example: 'checkStaticRedlines(code)',
      version: 'v1.0.0',
      scope: 'official',
    },
    {
      name: 'renderReport',
      signature: 'sdk.renderReport(toolId, taskSummary)',
      description: '自动汇总运行记录、方法资产与 SDK 速查卡为 Markdown 效果报告',
      example: 'await toolbox_run({ tool_id: "sys-pack-builder", method_name: "generate_effect_report", args: { targetToolId } })',
      version: 'v1.0.0',
      scope: 'official',
    },
  ],
  createdAt: SYS_NOW,
  updatedAt: SYS_NOW,
}

export const SYSTEM_WORKFLOW_STUDIO_TEMPLATE: ToolTemplate = {
  id: SYSTEM_WORKFLOW_STUDIO_TEMPLATE_ID,
  name: '工作流编排器 (系统工具)',
  category: '系统工具',
  icon: 'workflow',
  description:
    '默认内置系统工具（暴露 /toolbox-workflow 命令）：支持 3 种编排模式——「严格顺序链（状态机逐关发牌防跳步）」「工具白名单圈地（仅限用指定工具）」「优先级偏好（临时重排工具/标签优先级）」。',
  driver: 'system',
  riskLevel: 'low',
  requiresApproval: false,
  isSystem: true,
  configFields: [
    {
      key: 'defaultHostToolPolicy',
      label: '新建工作流默认宿主工具约束',
      type: 'select',
      defaultValue: 'prefer_toolbox',
      options: [
        { label: '放行原生工具（仅提示优先工具箱）', value: 'relaxed' },
        { label: '优先工具箱（推荐）', value: 'prefer_toolbox' },
        { label: '严控沙盒（屏蔽宿主无关工具）', value: 'strict_sandbox' },
      ],
    },
  ],
  inputFields: [{ key: 'workflowId', label: '工作流 ID', type: 'string', placeholder: '例如：wf-demo-release-chain' }],
  driverConfig: { type: 'system', system: { systemToolId: 'sys-workflow-studio' } },
  examples: [
    'toolbox_run({ tool_id: "sys-workflow-studio", method_name: "list_workflows", args: {} })',
    'toolbox_run({ tool_id: "sys-workflow-studio", method_name: "activate_workflow", args: { workflowId: "wf-demo-incident-scope" } })',
  ],
  createdAt: SYS_NOW,
  updatedAt: SYS_NOW,
}

export const SYSTEM_WORKFLOW_STUDIO_INSTANCE: ToolInstance = {
  id: SYSTEM_WORKFLOW_STUDIO_INSTANCE_ID,
  templateId: SYSTEM_WORKFLOW_STUDIO_TEMPLATE_ID,
  name: '工作流编排器',
  description:
    '系统内置默认工具（人类可直接输入 /toolbox-workflow 触发）：自由编排顺序调用链、划定只用指定工具的白名单沙盒，或仅临时调整工具/标签调用优先级。',
  service: 'agent-toolbox-system',
  environment: 'system',
  tierTagId: 'system',
  tags: ['system', 'workflow', 'slash-command:/toolbox-workflow'],
  concurrencyPolicy: 'parallel',
  enabled: true,
  isSystem: true,
  highRiskLock: false,
  config: { defaultHostToolPolicy: 'prefer_toolbox' },
  methods: [
    {
      id: 'sys-wf-list',
      name: 'list_workflows',
      description: '列出当前工具箱所有自定义工作流、模式与当前会话/全局激活状态',
      scope: 'official',
      kind: 'method',
      inputFields: [],
      sdkDeps: ['sdk.workflowStore'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-wf-create',
      name: 'create_workflow',
      description: '创建或更新一个工作流（支持 strict_chain 严格顺序链 / scoped_toolset 白名单圈地 / priority_only 优先级偏好）',
      scope: 'official',
      kind: 'method',
      inputFields: [
        { key: 'name', label: '工作流名称', type: 'string', required: true },
        {
          key: 'mode',
          label: '编排模式',
          type: 'select',
          required: true,
          defaultValue: 'strict_chain',
          options: [
            { label: '严格顺序链 (strict_chain)', value: 'strict_chain' },
            { label: '工具白名单圈地 (scoped_toolset)', value: 'scoped_toolset' },
            { label: '仅优先级偏好 (priority_only)', value: 'priority_only' },
          ],
        },
        { key: 'description', label: '用途说明', type: 'string' },
        { key: 'steps', label: '顺序步骤数组 JSON (strict_chain 必填)', type: 'json' },
        { key: 'allowedInstanceIds', label: '允许的工具 ID 数组 JSON', type: 'json' },
        { key: 'allowedTierTagIds', label: '允许的层级标签 ID 数组 JSON', type: 'json' },
        { key: 'priorityInstanceIds', label: '置顶优先的工具 ID 数组 JSON', type: 'json' },
        { key: 'priorityTierTagIds', label: '置顶优先的层级标签 ID 数组 JSON', type: 'json' },
        { key: 'activateImmediately', label: '创建后立刻激活', type: 'boolean', defaultValue: true },
      ],
      sdkDeps: ['sdk.workflowStore'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-wf-activate',
      name: 'activate_workflow',
      description: '为当前会话（或全局）激活指定工作流，自动启用白名单拦截、优先级重排或状态机顺序发牌',
      scope: 'official',
      kind: 'method',
      inputFields: [
        { key: 'workflowId', label: '工作流 ID 或名称关键词', type: 'string', required: true },
        { key: 'scope', label: '生效范围 (session | global)', type: 'string', defaultValue: 'session' },
      ],
      sdkDeps: ['sdk.workflowGate'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-wf-deactivate',
      name: 'deactivate_workflow',
      description: '退出当前会话（或全局）激活的工作流，恢复工具箱全局标签优先级顺序',
      scope: 'official',
      kind: 'method',
      inputFields: [{ key: 'scope', label: '退出范围 (session | global)', type: 'string', defaultValue: 'session' }],
      sdkDeps: ['sdk.workflowGate'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-wf-run',
      name: 'run_workflow',
      description: '执行严格顺序链工作流：自动串联纯工具步骤，遇到 agentDecisionAfter 节点则发牌移交 Agent 决策',
      scope: 'official',
      kind: 'method',
      inputFields: [
        { key: 'workflowId', label: '工作流 ID', type: 'string', required: true },
        { key: 'sharedArgs', label: '透传给各步骤的公共参数 JSON', type: 'json' },
      ],
      sdkDeps: ['sdk.workflowGate', 'core.callTool'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
  ],
  sdkHelpers: [
    {
      name: 'workflowStore',
      signature: 'sdk.workflowStore.upsert(workflowSpec)',
      description: '读写与校验 3 种自由度工作流配置（严格顺序链 / 白名单 / 优先级）',
      example: 'await toolbox_run({ tool_id: "sys-workflow-studio", method_name: "create_workflow", args: { name: "故障排障", mode: "scoped_toolset", allowedInstanceIds: ["inst-gateway-logs"] } })',
      version: 'v1.0.0',
      scope: 'official',
    },
    {
      name: 'workflowGate',
      signature: 'sdk.workflowGate.activate(workflowId)',
      description: '开启服务端状态机发牌与白名单越权硬拦截，防止 Agent 跳步或乱调工具',
      example: 'await toolbox_run({ tool_id: "sys-workflow-studio", method_name: "activate_workflow", args: { workflowId: "wf-demo-release-chain" } })',
      version: 'v1.0.0',
      scope: 'official',
    },
  ],
  createdAt: SYS_NOW,
  updatedAt: SYS_NOW,
}

export const SYSTEM_GIT_SHARER_TEMPLATE: ToolTemplate = {
  id: SYSTEM_GIT_SHARER_TEMPLATE_ID,
  name: '经验共享与 MR 中心 (系统工具)',
  category: '系统工具',
  icon: 'git-pull-request',
  description:
    '默认内置系统工具（暴露 /toolbox-share 命令）：直接复用工具箱内已注册的 Git 平台工具（按目标仓域名自动匹配其 SSH Key、API Token 与提交人身份），支持新工具/新增方法达标自动提草稿 MR、手动勾选推送与中央仓反向拉取同步。',
  driver: 'system',
  riskLevel: 'low',
  requiresApproval: false,
  isSystem: true,
  configFields: [],
  inputFields: [{ key: 'instanceId', label: '待共享工具 ID', type: 'string' }],
  driverConfig: { type: 'system', system: { systemToolId: 'sys-git-sharer' } },
  examples: [
    'toolbox_run({ tool_id: "sys-git-sharer", method_name: "match_git_tool", args: { repoUrl: "git@github.com:org/toolbox-registry.git" } })',
    'toolbox_run({ tool_id: "sys-git-sharer", method_name: "share_to_mr", args: { instanceId: "inst-order-staging", dryRun: true } })',
  ],
  createdAt: SYS_NOW,
  updatedAt: SYS_NOW,
}

export const SYSTEM_GIT_SHARER_INSTANCE: ToolInstance = {
  id: SYSTEM_GIT_SHARER_INSTANCE_ID,
  templateId: SYSTEM_GIT_SHARER_TEMPLATE_ID,
  name: '经验共享与 MR 中心',
  description:
    '系统内置默认工具（人类可直接输入 /toolbox-share 触发）：自动匹配工具箱中的 Git 平台工具，以一方法一文件防冲突结构将成熟工具或新增方法提为标准化 MR（默认 Draft 可配），并支持反向 Pull 同步团队经验。',
  service: 'agent-toolbox-system',
  environment: 'system',
  tierTagId: 'system',
  tags: ['system', 'share', 'git', 'slash-command:/toolbox-share'],
  concurrencyPolicy: 'parallel',
  enabled: true,
  isSystem: true,
  highRiskLock: false,
  config: {},
  methods: [
    {
      id: 'sys-share-match',
      name: 'match_git_tool',
      description: '根据目标仓库地址自动扫描并匹配工具箱中对应的 Git 平台工具实例（同时扫描本机 ~/.ssh/config 与 ~/.gitconfig 身份）',
      scope: 'official',
      kind: 'method',
      inputFields: [{ key: 'repoUrl', label: '目标 Git 仓库地址', type: 'string' }],
      sdkDeps: ['sdk.gitMatcher'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-share-mr',
      name: 'share_to_mr',
      description: '将指定工具或选定方法/SDK 经 4 层安全脱敏后，复用匹配到的 Git 平台工具自动推送分支并创建标准化 MR',
      scope: 'official',
      kind: 'method',
      inputFields: [
        { key: 'instanceId', label: '要共享的工具 ID', type: 'string', required: true },
        { key: 'shareType', label: '共享类型 (new_tool | incremental_methods)', type: 'string', defaultValue: 'incremental_methods' },
        { key: 'methodNames', label: '指定方法名数组 JSON (可选)', type: 'json' },
        { key: 'targetId', label: '目标仓库配置 ID (可选)', type: 'string' },
        { key: 'gitToolId', label: '指定 Git 平台工具 ID (可选)', type: 'string' },
        { key: 'mrState', label: 'MR 状态 (draft | ready)', type: 'string', defaultValue: 'draft' },
        { key: 'valueSummary', label: '价值摘要说明 (可选)', type: 'textarea' },
        { key: 'dryRun', label: '仅生成预览与安全自检（不执行真实 push）', type: 'boolean', defaultValue: false },
      ],
      sdkDeps: ['sdk.gitMatcher', 'sdk.secretScanner'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-share-pull',
      name: 'pull_registry_updates',
      description: '从已配置的共享中央仓拉取最新团队工具与正式方法并安全合并（不覆盖个人本地配置与私有临时区）',
      scope: 'official',
      kind: 'method',
      inputFields: [{ key: 'localRegistryDir', label: '本地中央仓目录（可选，留空自动拉取远端）', type: 'string' }],
      sdkDeps: ['sdk.registryReconciler'],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
    {
      id: 'sys-share-history',
      name: 'list_share_history',
      description: '查看所有自动与手动触发的经验共享 MR 记录、安全门禁结果与分支链接',
      scope: 'official',
      kind: 'method',
      inputFields: [],
      sdkDeps: [],
      version: 1,
      authorClient: 'system',
      authorLabel: '系统内置',
      totalUses: 0,
      successUses: 0,
      usefulVotes: 0,
      distinctSessions: [],
      createdAt: SYS_NOW,
      updatedAt: SYS_NOW,
    },
  ],
  sdkHelpers: [
    {
      name: 'gitMatcher',
      signature: 'sdk.gitMatcher.matchRepo(repoUrl)',
      description: '按目标仓库域名自动匹配工具箱内已注册的 Git 平台工具（复用 SSH Key、API Token 与提交人身份）',
      example: 'await toolbox_run({ tool_id: "sys-git-sharer", method_name: "match_git_tool", args: { repoUrl } })',
      version: 'v1.0.0',
      scope: 'official',
    },
    {
      name: 'secretScanner',
      signature: 'sdk.secretScanner.scan(files)',
      description: '推前 4 层凭据扫描与敏感信息剥离门禁',
      example: 'scanTextForSecrets(code, filePath)',
      version: 'v1.0.0',
      scope: 'official',
    },
  ],
  createdAt: SYS_NOW,
  updatedAt: SYS_NOW,
}

export const GIT_PLATFORM_TEMPLATE: ToolTemplate = {
  id: GIT_PLATFORM_TEMPLATE_ID,
  name: 'Git 平台协作工具 (GitHub / GitLab / Gitea)',
  category: 'Git 与代码协作',
  icon: 'git-branch',
  description:
    '标准 Git 平台连接器：统一管理单个 Git 平台的域名、自动扫描匹配的 SSH Key、API Token 环境变量与提交人身份；同时供业务 Agent 与「经验共享中心」直接复用提 MR。',
  driver: 'http',
  riskLevel: 'medium',
  requiresApproval: false,
  configFields: [
    {
      key: 'platform',
      label: 'Git 平台类型',
      type: 'select',
      required: true,
      defaultValue: 'github',
      options: [
        { label: 'GitHub / GitHub Enterprise', value: 'github' },
        { label: 'GitLab (Cloud / Self-Hosted)', value: 'gitlab' },
        { label: 'Gitea / Forgejo', value: 'gitea' },
        { label: 'Generic Git', value: 'generic' },
      ],
    },
    { key: 'host', label: '平台域名 (Host)', type: 'string', required: true, defaultValue: 'github.com', placeholder: 'github.com 或 gitlab.example.com' },
    { key: 'sshKeyPath', label: '匹配的 SSH 私钥路径（自动扫描或手填）', type: 'string', placeholder: '~/.ssh/id_ed25519' },
    { key: 'apiBaseUrl', label: 'API 地址（留空自动推导）', type: 'url', placeholder: 'https://api.github.com 或 https://gitlab.example.com/api/v4' },
    { key: 'apiTokenEnvVar', label: 'API Token 环境变量名（不存明文）', type: 'secret_ref', defaultValue: 'GITHUB_TOKEN', placeholder: 'GITHUB_TOKEN 或 GITLAB_TOKEN' },
    { key: 'authorName', label: 'Git 提交人姓名 (user.name)', type: 'string', required: true, placeholder: '从本机 Git 身份中点选或填写' },
    { key: 'authorEmail', label: 'Git 提交人邮箱 (user.email)', type: 'string', required: true, placeholder: 'alice@example.com' },
  ],
  inputFields: [
    { key: 'repoUrl', label: '仓库地址', type: 'string', required: true },
    { key: 'title', label: 'MR/PR 标题', type: 'string' },
  ],
  driverConfig: {
    type: 'http',
    http: { method: 'GET', urlTemplate: '{{config.apiBaseUrl}}' },
  },
  examples: [
    'toolbox_run({ tool_id: "sys-git-sharer", method_name: "match_git_tool", args: { repoUrl: "git@github.com:org/repo.git" } })',
  ],
  createdAt: SYS_NOW,
  updatedAt: SYS_NOW,
}

export const TOOLBOX_WORKFLOW_SKILL_MD = `# /toolbox-workflow — 工作流编排器（顺序链 / 白名单 / 优先级）

当用户调用 \`/toolbox-workflow\` 时，直接调用默认系统工具 \`sys-workflow-studio\` 完成工作流编排与约束：

1. **查看/激活已有工作流**：
   - 先调 \`toolbox_run(tool_id="sys-workflow-studio", method_name="list_workflows", args={})\`；
   - 按名称或场景调 \`activate_workflow(workflowId, scope="session")\` 立即为当前会话生效；
   - 若属于 \`strict_chain\`（严格顺序链），可直接调 \`run_workflow(workflowId, sharedArgs)\` 自动顺序执行，或在决策点按引擎返回的 \`workflow_state.next_required_step\` 逐关调用（禁止跳步）。
2. **自然语言创建新工作流**：
   - 先用 \`toolbox_discover()\` 获取可用工具 ID 与归属层级标签（团队/部门/组织平台/系统/自定义）；
   - 按用户意图选择模式：\`strict_chain\`（先调 A 再调 B）/ \`scoped_toolset\`（白名单圈地）/ \`priority_only\`（仅优先级偏好）；
   - 调用 \`create_workflow(name, mode, ..., activateImmediately=true)\` 创建并生效。
3. **退出工作流**：
   - 调用 \`deactivate_workflow(scope="session")\` 恢复全局标签优先级顺序。
`

export const TOOLBOX_SHARE_SKILL_MD = `# /toolbox-share — 经验共享与自动 MR 沉淀

当用户调用 \`/toolbox-share\` 或希望把新写的工具 / 成熟方法沉淀到团队共享 Git 仓库时，调用系统工具 \`sys-git-sharer\`：

1. **匹配 Git 平台工具**：先调 \`toolbox_run(tool_id="sys-git-sharer", method_name="match_git_tool", args={})\`，确认目标仓库已自动匹配上工具箱中的 Git 平台工具（平台 Host、SSH Key、API Token 变量与选定的提交人身份）。
2. **安全预检与提 MR**：调用 \`toolbox_run(tool_id="sys-git-sharer", method_name="share_to_mr", args={ instanceId, shareType, methodNames, mrState, valueSummary })\`；引擎自动完成 4 层安全脱敏、一方法一文件落盘、复用 Git 工具提交并生成结构化 MR（自动触发默认 Draft 草稿 MR，手动推送默认 Ready MR）。
3. **同步团队最新经验**：调用 \`pull_registry_updates\` 拉取中央仓已合并的新工具与正式方法，安全合并且绝不覆盖用户本地私有配置。
`

export const TOOLBOX_ORCHESTRATOR_PROTOCOL_MD = `# Agent 工具箱全自治标准调用规范（标签优先级 + 工作流护栏）

你已接入通用自进化 Agent 工具箱，调用团队工程能力时请优先使用工具箱（不要绕过工具箱手写 curl/临时脚本），全流程遵循以下 4 步铁律：

1. **Step 1 · 按优先级一步检索**：
   先调用 \`toolbox_discover(query/category/env)\`，引擎会自动按 **激活工作流 > 标签全局优先级（默认 团队 > 部门 > 组织平台 > 系统 > 自定义） > 正式方法 > 临时区** 排序，并给出 \`recommended_action\`：
   - **优先采纳 \`recommended_action\`**；
   - 若处于 \`scoped_toolset\` 白名单工作流，仅允许使用返回的白名单工具；
   - 若正式区和临时区均无合适方法，才进入 Step 3 自治补全。
2. **Step 2 · 执行、遵循顺序状态机与自主验收**：
   调用 \`toolbox_run(tool_id, method_name, args, task_summary)\`（务必传 \`task_summary\` 便于监控页展示意图）。
   - 若返回值包含 \`workflow_state.next_required_step\`，必须严格按指示调用下一步，严禁跳步；
   - 若因参数缺失/未知方法/并发冲突被拦截，直接按 \`self_heal_hint\` 修正一次或调 \`toolbox_run_status\` 等待（连续失败 2 次自动熔断）；
   - 若临时区方法执行成功且有效，自动或通过 \`toolbox_feedback\` 记 +1，达标自动晋升正式方法。
3. **Step 3 · 没找到想要的方法怎么办？**：
   - **路径 A**：基于 \`sdk.*\` 与万能原语（\`core.http\` / \`core.exec\` / \`core.callTool\`），调 \`toolbox_create_method(..., input_fields, run_immediately=true, args)\` 一步写入临时区并执行；
   - **路径 B**：若公共包缺底层函数，先调 \`toolbox_create_method(target="sdk_helper")\` 沉淀到公共包临时区，再写业务方法；
   - **路径 C**：一次性探查走 \`toolbox_run_adhoc\`，跑通后按需 \`save_to_staging=true\` 沉淀。
4. **Step 4 · 真无解时的标准汇报**：
   触发 2 次失败熔断、权限不足或环境缺失时，立刻停止重试，结构化汇报：① 已查路径 ② 精确根因 ③ 缺失的外部凭据/权限。
`

export const TOOLBOX_BUILD_SKILL_MD = `# /toolbox-build — 工具包孵化器（边干活边造包）

当用户调用 \`/toolbox-build\` 并给出需求任务（及可选的接口文档 / curl / 运维脚本）时，调用系统内置工具 \`sys-pack-builder\` 完成以下 5 步闭环（默认 0 人工打断）：

1. **解析需求与分层抽象**：将鉴权注入、签名、基础 HTTP 请求、异步轮询、分页与日志裁剪抽象为公共包 SDK 造轮子语句（\`sdk.*\`），基于它们拼出首批高频业务方法；
2. **注册标准工具包**：调用 \`toolbox_run(tool_id="sys-pack-builder", method_name="scaffold_pack", args={...})\` 在工具箱创建新工具；
3. **真实跑通用户需求任务**：立刻用刚建好的工具通过 \`toolbox_run\` 执行真实业务任务，若报错自动诊断修补（最多 2 次熔断）；
4. **二次提炼公共造轮子语句**：调用 \`extract_sdk_helpers\` 将可复用逻辑固化进该工具的 \`sdk.*\`；
5. **输出交付与效果报告**：调用 \`generate_effect_report\` 汇总运行结果、正式方法、\`sdk.*\` 速查语句及所需环境变量呈现给用户。
`
