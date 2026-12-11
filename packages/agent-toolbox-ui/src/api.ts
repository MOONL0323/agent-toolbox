import type {
  AgentAttribution,
  ApprovalDecision,
  CreateMethodInput,
  DoctorCheckItem,
  ExecutionRecord,
  GitIdentityCandidate,
  MatchedGitToolInfo,
  PromotionPolicy,
  SharePayloadBundle,
  SharePolicy,
  ShareRecord,
  ShareRequestInput,
  ShareTargetConfig,
  SshConfigEntry,
  TemplatePack,
  TierTagConfig,
  ToolInstance,
  ToolMethod,
  ToolTemplate,
  ToolboxProfile,
  ToolboxSnapshot,
  ToolboxWorkflow,
} from '@agent-toolbox/core'

export interface GitEnvironmentScanResult {
  sshEntries: SshConfigEntry[]
  discoveredKeys: string[]
  gitIdentities: GitIdentityCandidate[]
  matchedGitTools: MatchedGitToolInfo[]
  allGitTools: MatchedGitToolInfo[]
}

export interface SharePreviewResult {
  target: ShareTargetConfig
  matchedGitTool: MatchedGitToolInfo | null
  candidateGitTools: MatchedGitToolInfo[]
  bundle: SharePayloadBundle
}

export interface ToolboxClientApi {
  getSnapshot(): Promise<ToolboxSnapshot>
  subscribe(onSnapshot: (snapshot: ToolboxSnapshot) => void, onRun?: (run: ExecutionRecord) => void): () => void
  upsertTemplate(template: Omit<ToolTemplate, 'createdAt' | 'updatedAt'> & { createdAt?: string }): Promise<ToolTemplate>
  deleteTemplate(templateId: string): Promise<boolean>
  upsertInstance(
    instance: Omit<ToolInstance, 'createdAt' | 'updatedAt' | 'methods' | 'sdkHelpers'> & {
      createdAt?: string
      methods?: ToolMethod[]
    },
  ): Promise<ToolInstance>
  toggleInstance(instanceId: string, enabled: boolean): Promise<ToolInstance>
  deleteInstance(instanceId: string): Promise<boolean>
  setActiveProfile(profileId: string): Promise<ToolboxProfile>
  upsertProfile(profile: ToolboxProfile): Promise<ToolboxProfile>
  setTierTags(tierTags: TierTagConfig[]): Promise<TierTagConfig[]>
  upsertTierTag(tag: TierTagConfig): Promise<TierTagConfig[]>
  deleteTierTag(tagId: string): Promise<boolean>
  applyTierPriorityPreset(preset: 'team_first' | 'official_first'): Promise<TierTagConfig[]>
  setInstanceTierTag(instanceId: string, tierTagId: string): Promise<ToolInstance>
  upsertWorkflow(workflow: Omit<ToolboxWorkflow, 'createdAt' | 'updatedAt'> & { createdAt?: string }): Promise<ToolboxWorkflow>
  deleteWorkflow(workflowId: string): Promise<boolean>
  activateWorkflow(workflowId: string, sessionId?: string): Promise<{ workflow: ToolboxWorkflow; scope: 'session' | 'global' }>
  deactivateWorkflow(sessionId?: string): Promise<boolean>
  scanGitEnvironment(repoUrl?: string): Promise<GitEnvironmentScanResult>
  updateSharePolicy(patch: Partial<SharePolicy>): Promise<SharePolicy>
  upsertShareTarget(target: ShareTargetConfig): Promise<ShareTargetConfig>
  deleteShareTarget(targetId: string): Promise<boolean>
  toggleInstanceShare(instanceId: string, shareEnabled: boolean): Promise<ToolInstance>
  previewShare(input: ShareRequestInput): Promise<SharePreviewResult>
  shareToMr(input: ShareRequestInput): Promise<ShareRecord>
  pullFromRegistryDirectory(registryDir: string): Promise<{ toolsAdded: number; methodsAdded: number; sdksAdded: number }>
  invoke(params: {
    instanceId: string
    methodName?: string
    args?: Record<string, unknown>
    attribution?: Partial<AgentAttribution>
  }): Promise<ExecutionRecord>
  createMethod(input: CreateMethodInput): Promise<{ method: ToolMethod; updatedExisting: boolean }>
  promoteMethod(instanceId: string, methodId: string): Promise<ToolMethod>
  archiveMethod(instanceId: string, methodId: string): Promise<ToolMethod>
  updatePromotionPolicy(instanceId: string | null, patch: Partial<PromotionPolicy>): Promise<PromotionPolicy>
  cleanupStaleMethods(instanceId?: string): Promise<{ archivedCount: number }>
  submitFeedback(runId: string, useful: boolean, note?: string): Promise<{ ok: boolean; promoted: boolean; reason: string }>
  runDoctorCheck(): Promise<DoctorCheckItem[]>
  resolveApproval(runId: string, decision: ApprovalDecision): Promise<boolean>
  cancelRun(runId: string): Promise<boolean>
  clearRuns(): Promise<void>
  exportPack(options?: { name?: string; description?: string; includeInstances?: boolean }): Promise<TemplatePack>
  importPack(pack: TemplatePack, mode?: 'merge' | 'replace'): Promise<{ templatesAdded: number; instancesAdded: number }>
  clearDemoItems(): Promise<void>
  restoreDemoPack(): Promise<void>
}
