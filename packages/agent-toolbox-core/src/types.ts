export type DriverType = 'http' | 'mcp' | 'cli' | 'workflow' | 'mock' | 'system'

export type RiskLevel = 'low' | 'medium' | 'high'

export type FieldType =
  | 'string'
  | 'url'
  | 'select'
  | 'number'
  | 'boolean'
  | 'secret_ref'
  | 'textarea'
  | 'json'

export interface FieldSchema {
  key: string
  label: string
  type: FieldType
  required?: boolean
  defaultValue?: unknown
  placeholder?: string
  description?: string
  options?: Array<{ label: string; value: string }>
}

export interface HttpPollConfig {
  urlTemplate: string
  method?: 'GET' | 'POST'
  intervalMs?: number
  maxAttempts?: number
  statusPath: string
  doneValues: string[]
  failValues: string[]
  progressPath?: string
  stepPath?: string
  logPath?: string
}

export interface HttpDriverConfig {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  urlTemplate: string
  headers?: Record<string, string>
  bodyTemplate?: string
  timeoutMs?: number
  responsePath?: string
  externalUrlTemplate?: string
  poll?: HttpPollConfig
}

export interface CliDriverConfig {
  command: string
  argsTemplate: string[]
  cwdTemplate?: string
  timeoutMs?: number
}

export interface McpDriverConfig {
  transport: 'streamable-http' | 'stdio'
  endpointTemplate: string
  toolNameTemplate: string
  headers?: Record<string, string>
}

export interface WorkflowStepConfig {
  id: string
  label: string
  instanceId: string
  methodName?: string
  argsTemplate?: Record<string, unknown>
}

export interface WorkflowDriverConfig {
  steps: WorkflowStepConfig[]
}

export interface MockStageConfig {
  step: string
  durationMs: number
  log: string
  progress: number
}

export interface MockDriverConfig {
  scenario: 'pipeline' | 'logs' | 'wiki' | 'custom'
  stages?: MockStageConfig[]
  externalUrlTemplate?: string
}

export interface SystemDriverConfig {
  systemToolId: 'sys-pack-builder' | 'sys-workflow-studio' | 'sys-git-sharer'
}

export type DriverConfig =
  | { type: 'http'; http: HttpDriverConfig }
  | { type: 'cli'; cli: CliDriverConfig }
  | { type: 'mcp'; mcp: McpDriverConfig }
  | { type: 'workflow'; workflow: WorkflowDriverConfig }
  | { type: 'mock'; mock: MockDriverConfig }
  | { type: 'system'; system: SystemDriverConfig }

export interface TierTagConfig {
  id: string
  label: string
  color: string
  description?: string
  builtIn?: boolean
}

export type ConcurrencyPolicy = 'parallel' | 'exclusive_by_service'

export type WorkflowMode = 'strict_chain' | 'scoped_toolset' | 'priority_only'

export type HostToolPolicy = 'relaxed' | 'prefer_toolbox' | 'strict_sandbox'

export interface WorkflowChainStep {
  id: string
  label: string
  instanceId: string
  methodName?: string
  /** When true, pause chain after this step so the Agent inspects output and invokes the next step via Step Gate. */
  agentDecisionAfter?: boolean
  guidance?: string
  defaultArgs?: Record<string, unknown>
}

export interface ToolboxWorkflow {
  id: string
  name: string
  description: string
  mode: WorkflowMode
  steps: WorkflowChainStep[]
  allowedInstanceIds: string[]
  allowedTierTagIds: string[]
  allowedTags: string[]
  priorityInstanceIds: string[]
  priorityTierTagIds: string[]
  hostToolPolicy: HostToolPolicy
  isDemo?: boolean
  createdAt: string
  updatedAt: string
}

export interface ActiveWorkflowSessionState {
  workflowId: string
  sessionId: string
  currentStepIndex: number
  completedStepIds: string[]
  activatedAt: string
  updatedAt: string
}

export type MethodScope = 'official' | 'staging' | 'archived'
export type MethodKind = 'method' | 'sdk_helper'

export interface AssetProvenance {
  origin: 'local' | 'upstream'
  contentHash?: string
  sharedAt?: string
  syncedAt?: string
  lastMrUrl?: string
}

export interface PromotionPolicy {
  enabled: boolean
  /** 'auto' promotes immediately on threshold hit (zero human wait); 'manual_review' marks ready for review. */
  mode: 'auto' | 'manual_review'
  minUsefulUses: number
  minDistinctSessions: number
  minSuccessRate: number
  staleExpireDays: number
  /** When true, real agent successful runs automatically count as useful (+1). */
  autoCountOnSuccess: boolean
}

export type GitPlatformType = 'github' | 'gitlab' | 'gitea' | 'generic'

export interface SshConfigEntry {
  hostAlias: string
  hostName: string
  user?: string
  port?: number
  identityFile?: string
  keyExists: boolean
  sourceFile: string
}

export interface GitIdentityCandidate {
  id: string
  label: string
  name: string
  email: string
  source: string
}

export interface MatchedGitToolInfo {
  toolId: string
  toolName: string
  platform: GitPlatformType
  host: string
  sshKeyPath?: string
  apiBaseUrl?: string
  apiTokenEnvVar?: string
  apiTokenConfigured: boolean
  authorName?: string
  authorEmail?: string
  matchReason: string
}

export interface ShareTargetConfig {
  id: string
  name: string
  repoUrl: string
  baseBranch: string
  /** Preferred Git Platform Tool ID in Toolbox (auto-matched by repo hostname if omitted). */
  gitToolId?: string
  enabled: boolean
}

export interface SharePolicy {
  /** Global opt-in for automatic experience sharing triggers (individual tools can still override via shareEnabled). */
  autoTriggerEnabled: boolean
  /** Configurable MR state when auto-triggered: default 'draft' (Draft MR), optional 'ready'. */
  autoMrState: 'draft' | 'ready'
  /** Thresholds for automatically sharing a newly created tool. */
  newToolMinUses: number
  newToolMinSessions: number
  newToolMinSuccessRate: number
  /** Auto-share an incremental method/SDK when it promotes to official on a share-enabled tool. */
  autoShareOnMethodPromote: boolean
  /** Active target registry ID from shareTargets. */
  activeTargetId: string
}

export interface ShareRecord {
  id: string
  shareType: 'new_tool' | 'incremental_methods'
  triggerSource: 'auto' | 'manual'
  mrState: 'draft' | 'ready'
  status: 'queued' | 'created' | 'updated' | 'blocked_security' | 'failed'
  targetId: string
  targetRepoUrl: string
  gitToolId?: string
  gitToolName?: string
  authorLabel?: string
  instanceId: string
  instanceName: string
  tierTagLabel: string
  methodNames: string[]
  sdkHelperNames: string[]
  branchName: string
  contentHash: string
  mrTitle: string
  mrBody: string
  mrUrl?: string
  filesChanged: string[]
  securityPassed: boolean
  securityFindings?: Array<{ file: string; line: number; rule: string; snippet: string }>
  error?: string
  createdAt: string
  updatedAt: string
}

export interface SdkPrimitive {
  name: string
  signature: string
  description: string
  example: string
  version: string
  scope: 'official' | 'staging'
  code?: string
  usedByMethods?: string[]
  distinctSessions?: string[]
  provenance?: AssetProvenance
}

export interface ToolMethod {
  id: string
  name: string
  description: string
  scope: MethodScope
  kind: MethodKind
  inputFields: FieldSchema[]
  /** JavaScript async function body executed inside the sandbox with { args, config, sdk, core, log, progress }. */
  code?: string
  sdkDeps: string[]
  version: number
  authorClient: string
  authorLabel?: string
  totalUses: number
  successUses: number
  usefulVotes: number
  distinctSessions: string[]
  lastUsedAt?: string
  promotedAt?: string
  provenance?: AssetProvenance
  createdAt: string
  updatedAt: string
}

export interface ToolRequires {
  env?: string[]
  bins?: string[]
}

export interface ToolTemplate {
  id: string
  name: string
  category: string
  icon?: string
  description: string
  driver: DriverType
  riskLevel: RiskLevel
  requiresApproval: boolean
  configFields: FieldSchema[]
  inputFields: FieldSchema[]
  driverConfig: DriverConfig
  examples: string[]
  isDemo?: boolean
  isSystem?: boolean
  createdAt: string
  updatedAt: string
}

export interface ToolInstance {
  id: string
  templateId: string
  name: string
  description: string
  service?: string
  environment?: string
  /** Single primary organizational tier tag determining global call priority (default: team > dept > org > system > custom). */
  tierTagId?: string
  /** Secondary free-form tags for filtering and workflow scoping. */
  tags: string[]
  /** Concurrency guard: 'exclusive_by_service' blocks simultaneous deploys/writes to the same service+env. */
  concurrencyPolicy?: ConcurrencyPolicy
  enabled: boolean
  /** Opt-in flag: allow this tool and its promoted methods to be shared via Git MR. */
  shareEnabled?: boolean
  /** Provenance tracking to prevent re-sharing pulled upstream assets. */
  provenance?: AssetProvenance
  /** System tools ship out of the box, show a [系统工具] badge, and cannot be deleted. */
  isSystem?: boolean
  /** Optional explicit lock: when true, requires human approval before execution. */
  highRiskLock?: boolean
  riskOverride?: RiskLevel
  requiresApprovalOverride?: boolean
  config: Record<string, unknown>
  requires?: ToolRequires
  /** Multi-method ecosystem per tool: official commands + staging incubator methods. */
  methods: ToolMethod[]
  /** Reusable Shared SDK primitives for agents to compose new methods safely. */
  sdkHelpers: SdkPrimitive[]
  /** Per-tool configurable auto-promotion policy (falls back to global policy). */
  promotionPolicy?: PromotionPolicy
  isDemo?: boolean
  createdAt: string
  updatedAt: string
}

export interface ToolboxProfile {
  id: string
  name: string
  description: string
  mode: 'readonly' | 'standard' | 'deploy' | 'custom'
  allowedTemplateIds: string[]
  allowedInstanceIds: string[]
  maxRiskLevel: RiskLevel
  requireApprovalForHighRisk: boolean
  requireApprovalForProd: boolean
  restrictHostTools: boolean
  maxExposedTools: number
}

export interface TemplatePack {
  schemaVersion: 1
  packId: string
  name: string
  description: string
  author?: string
  exportedAt: string
  templates: ToolTemplate[]
  instances?: ToolInstance[]
  profiles?: ToolboxProfile[]
  tierTags?: TierTagConfig[]
  workflows?: ToolboxWorkflow[]
}

export type ExecutionStatus =
  | 'queued'
  | 'awaiting_approval'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'rejected'
  | 'cancelled'

export interface ExecutionLogLine {
  timestamp: string
  level: 'info' | 'warn' | 'error' | 'debug'
  message: string
}

export interface AgentAttribution {
  agentClient: 'dsh' | 'antigravity' | 'mcp' | 'manual' | string
  agentLabel?: string
  taskTitle?: string
  sessionId?: string
  subagentName?: string
  callId?: string
  rootCallId?: string
  parentCallId?: string
}

export interface ExecutionStage {
  name: string
  status: 'pending' | 'running' | 'done' | 'failed'
}

export interface ExecutionRecord {
  runId: string
  attribution: AgentAttribution
  instanceId: string
  instanceName: string
  templateId: string
  templateName: string
  category: string
  driver: DriverType
  actionLabel?: string
  methodName?: string
  methodScope?: MethodScope | 'adhoc'
  service?: string
  environment?: string
  riskLevel: RiskLevel
  args: Record<string, unknown>
  status: ExecutionStatus
  progress: number
  currentStep: string
  stages: ExecutionStage[]
  logs: ExecutionLogLine[]
  externalUrl?: string
  output?: unknown
  shapedOutput?: unknown
  error?: string
  usefulFeedback?: boolean
  promotedToOfficial?: boolean
  approvalReason?: string
  approvedBy?: string
  startedAt: string
  updatedAt: string
  endedAt?: string
  durationMs?: number
}

export interface ApprovalDecision {
  approved: boolean
  approvedBy?: string
  editedArgs?: Record<string, unknown>
  reason?: string
}

export interface DoctorCheckItem {
  instanceId: string
  instanceName: string
  missingEnv: string[]
  missingBins: string[]
  ok: boolean
}

export interface PersistedToolboxState {
  schemaVersion: 1
  activeProfileId: string
  defaultPromotionPolicy: PromotionPolicy
  /** Ordered tier tags: index 0 has highest routing priority (P1). Default: team > dept > org > system > custom. */
  tierTags: TierTagConfig[]
  workflows: ToolboxWorkflow[]
  activeGlobalWorkflowId?: string | null
  sessionWorkflows: Record<string, ActiveWorkflowSessionState>
  /** Cross-process approval decisions written by Web UI / DSH and consumed by waiting MCP/agent processes. */
  approvalDecisions?: Record<string, ApprovalDecision>
  sharePolicy: SharePolicy
  shareTargets: ShareTargetConfig[]
  shareRecords: ShareRecord[]
  templates: ToolTemplate[]
  instances: ToolInstance[]
  profiles: ToolboxProfile[]
  runs: ExecutionRecord[]
}

export interface ToolboxSnapshot extends PersistedToolboxState {
  storagePath: string
  activeProfile: ToolboxProfile
  activeGlobalWorkflow: ToolboxWorkflow | null
  dynamicCatalogPrompt: string
  pendingApprovalsCount: number
  activeRunsCount: number
  pendingShareCount: number
  exposedMetaTools: ProjectedMetaTool[]
}

export interface ProjectedMetaTool {
  name: string
  description: string
  parameters: Record<
    string,
    {
      type: 'string' | 'number' | 'boolean' | 'object' | 'array'
      required?: boolean
      description: string
    }
  >
}

export type ToolboxEvent =
  | { type: 'snapshot'; snapshot: ToolboxSnapshot }
  | { type: 'run_updated'; run: ExecutionRecord }
  | { type: 'approval_requested'; run: ExecutionRecord }
