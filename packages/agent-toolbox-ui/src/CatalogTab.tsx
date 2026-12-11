import { useMemo, useState } from 'react'
import type {
  ConcurrencyPolicy,
  DriverType,
  FieldSchema,
  RiskLevel,
  TemplatePack,
  TierTagConfig,
  ToolInstance,
  ToolTemplate,
  ToolboxSnapshot,
} from '@agent-toolbox/core'
import type { ToolboxClientApi } from './api.js'

interface CatalogTabProps {
  snapshot: ToolboxSnapshot
  api: ToolboxClientApi
  onOpenToolDetail: (instanceId: string) => void
  onOpenAddInstance: (templateId?: string) => void
  onEditInstance: (instance: ToolInstance) => void
  onOpenCreateTemplate: () => void
  onOpenPackModal: () => void
  onOpenTierModal: () => void
  onRunInstance: (instanceId: string) => void
}

const RISK_TEXT: Record<RiskLevel, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
}

export function CatalogTab({
  snapshot,
  api,
  onOpenToolDetail,
  onOpenAddInstance,
  onEditInstance,
  onOpenCreateTemplate,
  onOpenPackModal,
  onOpenTierModal,
  onRunInstance,
}: CatalogTabProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL')
  const [selectedTierFilter, setSelectedTierFilter] = useState<string>('ALL')
  const [search, setSearch] = useState('')

  const tierRankMap = useMemo(() => {
    const map = new Map<string, { rank: number; tag: TierTagConfig }>()
    snapshot.tierTags.forEach((tag, idx) => {
      map.set(tag.id, { rank: idx + 1, tag })
    })
    return map
  }, [snapshot.tierTags])

  const categories = useMemo(() => {
    const map = new Map<string, number>()
    for (const tpl of snapshot.templates) {
      map.set(tpl.category, map.get(tpl.category) ?? 0)
    }
    for (const inst of snapshot.instances) {
      const tpl = snapshot.templates.find((t) => t.id === inst.templateId)
      const cat = tpl?.category ?? '未分类'
      map.set(cat, (map.get(cat) ?? 0) + 1)
    }
    return Array.from(map.entries())
  }, [snapshot.templates, snapshot.instances])

  const filteredInstances = useMemo(() => {
    const kw = search.trim().toLowerCase()
    const list = snapshot.instances.filter((inst) => {
      const tpl = snapshot.templates.find((t) => t.id === inst.templateId)
      if (selectedCategory !== 'ALL' && (tpl?.category ?? '未分类') !== selectedCategory) return false
      const effTierId = inst.tierTagId || (inst.isSystem ? 'system' : 'custom')
      if (selectedTierFilter !== 'ALL' && effTierId !== selectedTierFilter) return false
      if (!kw) return true
      const tierLabel = tierRankMap.get(effTierId)?.tag.label ?? ''
      const hay = `${inst.name} ${inst.description} ${inst.service ?? ''} ${inst.environment ?? ''} ${tpl?.name ?? ''} ${tierLabel}`.toLowerCase()
      return hay.includes(kw)
    })
    return [...list].sort((a, b) => {
      if (Boolean(a.isSystem) !== Boolean(b.isSystem)) return a.isSystem ? -1 : 1
      const ra = tierRankMap.get(a.tierTagId || 'custom')?.rank ?? 99
      const rb = tierRankMap.get(b.tierTagId || 'custom')?.rank ?? 99
      return ra - rb
    })
  }, [snapshot.instances, snapshot.templates, selectedCategory, selectedTierFilter, search, tierRankMap])

  return (
    <div className="atb-catalog-grid">
      <div className="atb-cat-rail">
        <button
          type="button"
          className="atb-cat-item"
          data-active={selectedCategory === 'ALL'}
          onClick={() => setSelectedCategory('ALL')}
        >
          <span>全部工具实例</span>
          <span>{snapshot.instances.length}</span>
        </button>
        {categories.map(([cat, count]) => (
          <button
            key={cat}
            type="button"
            className="atb-cat-item"
            data-active={selectedCategory === cat}
            onClick={() => setSelectedCategory(cat)}
          >
            <span>{cat}</span>
            <span>{count}</span>
          </button>
        ))}

        <div className="atb-rail-divider" />
        <button type="button" className="atb-cat-item" onClick={onOpenTierModal}>
          <span>标签与调用优先级</span>
        </button>
        <button type="button" className="atb-cat-item" onClick={onOpenCreateTemplate}>
          <span>+ 自定义工具模板</span>
        </button>
        <button type="button" className="atb-cat-item" onClick={onOpenPackModal}>
          <span>导入 / 导出模板包</span>
        </button>
      </div>

      <div>
        {snapshot.instances.some((i) => i.isDemo) ? (
          <div
            className="atb-row"
            style={{
              marginBottom: 12,
              padding: '8px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              background: 'var(--atb-bg-subtle)',
            }}
          >
            <span className="atb-hint" style={{ fontSize: 12 }}>
              当前包含 <strong>DEMO</strong> 示例工具，可用于试跑体验；准备接入你自己的团队工具时可一键清空示例数据（系统内置工具将自动保留）。
            </span>
            <button
              type="button"
              className="atb-btn atb-btn-sm"
              onClick={() => {
                if (window.confirm('确认清空全部 DEMO 示例工具与模板？（系统内置工具与你的自定义工具会完整保留）')) {
                  void api.clearDemoItems()
                }
              }}
            >
              一键清空示例数据
            </button>
          </div>
        ) : null}

        {snapshot.activeGlobalWorkflow ? (
          <div
            className="atb-row"
            style={{
              marginBottom: 12,
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              borderColor: '#7c3aed',
              background: 'var(--atb-bg-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
              <strong>当前激活工作流：{snapshot.activeGlobalWorkflow.name}</strong>
              <span className="atb-count-pill">
                {snapshot.activeGlobalWorkflow.mode === 'strict_chain'
                  ? '严格顺序链'
                  : snapshot.activeGlobalWorkflow.mode === 'scoped_toolset'
                    ? '白名单圈地'
                    : '优先级偏好'}
              </span>
              <span className="atb-hint">{snapshot.activeGlobalWorkflow.description}</span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="atb-btn atb-btn-sm"
                onClick={() => onOpenToolDetail('sys-workflow-studio')}
              >
                切换工作流
              </button>
              <button
                type="button"
                className="atb-btn atb-btn-sm atb-btn-ghost"
                onClick={() => api.deactivateWorkflow()}
              >
                退出
              </button>
            </div>
          </div>
        ) : null}

        <div
          className="atb-row"
          style={{
            marginBottom: 12,
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="atb-hint" style={{ fontSize: 12 }}>
              调用优先级：
            </span>
            <button
              type="button"
              className="atb-btn atb-btn-sm"
              style={{
                padding: '2px 8px',
                fontSize: 12,
                fontWeight: selectedTierFilter === 'ALL' ? 700 : 400,
              }}
              onClick={() => setSelectedTierFilter('ALL')}
            >
              全部
            </button>
            {snapshot.tierTags.map((tag, idx) => (
              <button
                key={tag.id}
                type="button"
                onClick={() => setSelectedTierFilter(selectedTierFilter === tag.id ? 'ALL' : tag.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 9px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: selectedTierFilter === tag.id ? `2px solid ${tag.color}` : '1px solid var(--atb-border)',
                  background: selectedTierFilter === tag.id ? tag.color : 'transparent',
                  color: selectedTierFilter === tag.id ? '#fff' : 'var(--atb-text)',
                }}
                title={`${tag.description ?? tag.label}（点击按此标签筛选）`}
              >
                <span style={{ opacity: 0.75 }}>P{idx + 1}</span>
                <span>{tag.label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="atb-btn atb-btn-sm" onClick={onOpenTierModal}>
            调整优先级 / 新增标签
          </button>
        </div>

        <div className="atb-toolbar" style={{ marginBottom: 14 }}>
          <input
            className="atb-input"
            style={{ flex: '1 1 220px', minWidth: 180 }}
            placeholder="搜索服务名、实例名称、环境..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="atb-toolbar-group">
            <span className="atb-hint">已注册 {snapshot.templates.length} 类标准模板</span>
            <button type="button" className="atb-btn atb-btn-sm atb-btn-primary" onClick={() => onOpenAddInstance()}>
              + 添加工具实例
            </button>
          </div>
        </div>

        <div className="atb-list">
          {filteredInstances.length === 0 ? (
            <div className="atb-empty">
              该分类下还没有配置工具实例。点击右上角「+ 添加工具实例」按模板快速录入。
            </div>
          ) : (
            filteredInstances.map((inst) => {
              const tpl = snapshot.templates.find((t) => t.id === inst.templateId)
              const effectiveRisk = inst.riskOverride ?? tpl?.riskLevel ?? 'low'
              const tierInfo = tierRankMap.get(inst.tierTagId || (inst.isSystem ? 'system' : 'custom'))
              return (
                <div key={inst.id} className="atb-row">
                  <div className="atb-row-top">
                    <div className="atb-row-main">
                      <label className="atb-switch" aria-label={`启停 ${inst.name}`}>
                        <input
                          type="checkbox"
                          checked={inst.enabled}
                          onChange={(e) => api.toggleInstance(inst.id, e.target.checked)}
                        />
                        <span className="atb-switch-slider" />
                      </label>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="atb-row-title-btn"
                            onClick={() => onOpenToolDetail(inst.id)}
                            title="进入该工具的全屏详情页（查看活跃 Agent、正式方法、公共包与临时区）"
                          >
                            {inst.name}
                          </button>
                          {tierInfo ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                padding: '1px 8px',
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 600,
                                color: '#fff',
                                backgroundColor: tierInfo.tag.color,
                              }}
                              title={`归属层级标签：${tierInfo.tag.label}（全局调用优先级 P${tierInfo.rank}）`}
                            >
                              P{tierInfo.rank} {tierInfo.tag.label}
                            </span>
                          ) : null}
                          {inst.isSystem ? <span className="atb-count-pill">系统工具</span> : null}
                          {inst.isDemo ? <span className="atb-count-pill">DEMO</span> : null}
                          {inst.shareEnabled ? <span className="atb-count-pill">已开启共享</span> : null}
                          {inst.tags.includes('slash-command:/toolbox-build') ? (
                            <span className="atb-code">/toolbox-build</span>
                          ) : null}
                          {inst.tags.includes('slash-command:/toolbox-workflow') ? (
                            <span className="atb-code">/toolbox-workflow</span>
                          ) : null}
                          {inst.tags.includes('slash-command:/toolbox-share') ? (
                            <span className="atb-code">/toolbox-share</span>
                          ) : null}
                        </div>
                        <div className="atb-hint">{inst.description}</div>
                      </div>
                    </div>

                    <div className="atb-toolbar-group">
                      <button
                        type="button"
                        className="atb-btn atb-btn-sm"
                        onClick={() => onOpenToolDetail(inst.id)}
                      >
                        详情 →
                      </button>
                      <button
                        type="button"
                        className="atb-btn atb-btn-sm"
                        disabled={!inst.enabled}
                        onClick={() => onRunInstance(inst.id)}
                      >
                        试跑
                      </button>
                      <button type="button" className="atb-btn atb-btn-sm" onClick={() => onEditInstance(inst)}>
                        配置
                      </button>
                      {!inst.isSystem ? (
                        <button
                          type="button"
                          className="atb-btn atb-btn-sm atb-btn-ghost"
                          onClick={() => {
                            if (window.confirm(`确认删除工具实例「${inst.name}」吗？`)) {
                              void api.deleteInstance(inst.id)
                            }
                          }}
                        >
                          删除
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="atb-meta-line">
                    <span>模板：{tpl?.name ?? inst.templateId}</span>
                    <span>
                      正式方法 {inst.methods.filter((m) => m.scope === 'official').length} · 临时区{' '}
                      {inst.methods.filter((m) => m.scope === 'staging').length}
                    </span>
                    {inst.service ? <span>服务：{inst.service}</span> : null}
                    {inst.environment ? <span>环境：{inst.environment}</span> : null}
                    <span>{RISK_TEXT[effectiveRisk]}</span>
                    {inst.highRiskLock ? <span>极高危锁</span> : null}
                    <span className="atb-code">{inst.id}</span>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

interface InstanceModalProps {
  templates: ToolTemplate[]
  tierTags: TierTagConfig[]
  initialInstance?: ToolInstance | null
  initialTemplateId?: string
  onClose: () => void
  onSave: (
    instance: Omit<ToolInstance, 'createdAt' | 'updatedAt' | 'methods' | 'sdkHelpers'> & { createdAt?: string },
  ) => Promise<void>
}

export function InstanceFormModal({
  templates,
  tierTags,
  initialInstance,
  initialTemplateId,
  onClose,
  onSave,
}: InstanceModalProps) {
  const [templateId, setTemplateId] = useState(
    initialInstance?.templateId ?? initialTemplateId ?? templates[0]?.id ?? '',
  )
  const selectedTemplate = templates.find((t) => t.id === templateId) ?? templates[0]

  const [name, setName] = useState(initialInstance?.name ?? '')
  const [description, setDescription] = useState(initialInstance?.description ?? '')
  const [service, setService] = useState(initialInstance?.service ?? '')
  const [environment, setEnvironment] = useState(initialInstance?.environment ?? 'staging')
  const [tierTagId, setTierTagId] = useState(
    initialInstance?.tierTagId ?? (initialInstance?.isSystem ? 'system' : tierTags[0]?.id ?? 'team'),
  )
  const [concurrencyPolicy, setConcurrencyPolicy] = useState<ConcurrencyPolicy>(
    initialInstance?.concurrencyPolicy ?? 'parallel',
  )
  const [riskOverride, setRiskOverride] = useState<string>(initialInstance?.riskOverride ?? '')
  const [approvalMode, setApprovalMode] = useState<'inherit' | 'always' | 'never'>(
    initialInstance?.requiresApprovalOverride === true
      ? 'always'
      : initialInstance?.requiresApprovalOverride === false
        ? 'never'
        : 'inherit',
  )
  const [config, setConfig] = useState<Record<string, unknown>>(() => {
    if (initialInstance) return { ...initialInstance.config }
    const defaults: Record<string, unknown> = {}
    for (const f of selectedTemplate?.configFields ?? []) {
      if (f.defaultValue !== undefined) defaults[f.key] = f.defaultValue
    }
    return defaults
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const handleTemplateChange = (nextId: string) => {
    setTemplateId(nextId)
    const nextTpl = templates.find((t) => t.id === nextId)
    const defaults: Record<string, unknown> = {}
    for (const f of nextTpl?.configFields ?? []) {
      if (f.defaultValue !== undefined) defaults[f.key] = f.defaultValue
    }
    setConfig(defaults)
  }

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('请填写工具实例名称')
      return
    }
    for (const f of selectedTemplate?.configFields ?? []) {
      if (f.required && (config[f.key] === undefined || String(config[f.key]).trim() === '')) {
        setError(`请填写必填配置项：${f.label}`)
        return
      }
    }
    setError(null)
    setSaving(true)
    try {
      await onSave({
        id: initialInstance?.id ?? '',
        templateId: selectedTemplate.id,
        name: name.trim(),
        description: description.trim() || `${selectedTemplate.name} 实例`,
        service: service.trim() || undefined,
        environment: environment.trim() || undefined,
        tierTagId,
        concurrencyPolicy,
        tags: initialInstance?.tags ?? [selectedTemplate.driver],
        enabled: initialInstance?.enabled ?? true,
        riskOverride: riskOverride ? (riskOverride as RiskLevel) : undefined,
        requiresApprovalOverride:
          approvalMode === 'always' ? true : approvalMode === 'never' ? false : undefined,
        config,
        isDemo: false,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="atb-modal-backdrop" onClick={onClose}>
      <div className="atb-modal" onClick={(e) => e.stopPropagation()}>
        <div className="atb-modal-head">
          <h2 className="atb-modal-title">{initialInstance ? '编辑工具实例' : '按标准模板添加工具'}</h2>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="atb-modal-body">
          <div className="atb-field">
            <label className="atb-label">选择工具标准模板</label>
            <select
              className="atb-select"
              value={templateId}
              disabled={Boolean(initialInstance)}
              onChange={(e) => handleTemplateChange(e.target.value)}
            >
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  [{tpl.category}] {tpl.name} ({tpl.driver})
                </option>
              ))}
            </select>
            {selectedTemplate ? <span className="atb-hint">{selectedTemplate.description}</span> : null}
          </div>

          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">实例名称 *</label>
              <input
                className="atb-input"
                placeholder="例如：用户中心预发流水线"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="atb-field">
              <label className="atb-label">关联服务名</label>
              <input
                className="atb-input"
                placeholder="例如：user-service"
                value={service}
                onChange={(e) => setService(e.target.value)}
              />
            </div>
          </div>

          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">环境标识</label>
              <select className="atb-select" value={environment} onChange={(e) => setEnvironment(e.target.value)}>
                <option value="dev">dev (开发)</option>
                <option value="staging">staging (预发)</option>
                <option value="prod">prod (生产)</option>
                <option value="shared">shared (公共)</option>
              </select>
            </div>
            <div className="atb-field">
              <label className="atb-label">审批策略</label>
              <select
                className="atb-select"
                value={approvalMode}
                onChange={(e) => setApprovalMode(e.target.value as 'inherit' | 'always' | 'never')}
              >
                <option value="inherit">继承模板与场景策略</option>
                <option value="always">每次调用强制人工审批</option>
                <option value="never">免审批自动放行</option>
              </select>
            </div>
          </div>

          <div className="atb-field">
            <label className="atb-label">用途说明（帮助 AI 准确识别何时调用）</label>
            <input
              className="atb-input"
              placeholder="简短说明该工具负责什么业务场景"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">归属层级标签（决定 Agent 优先调用顺序）</label>
              <select className="atb-select" value={tierTagId} onChange={(e) => setTierTagId(e.target.value)}>
                {tierTags.map((t, idx) => (
                  <option key={t.id} value={t.id}>
                    P{idx + 1} · {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="atb-field">
              <label className="atb-label">并发防撞策略</label>
              <select
                className="atb-select"
                value={concurrencyPolicy}
                onChange={(e) => setConcurrencyPolicy(e.target.value as ConcurrencyPolicy)}
              >
                <option value="parallel">允许并行（查询/日志/只读推荐）</option>
                <option value="exclusive_by_service">同服务互斥防撞（部署/变更推荐）</option>
              </select>
            </div>
          </div>

          <div className="atb-field">
            <label className="atb-label">风险等级覆写（可选）</label>
            <select className="atb-select" value={riskOverride} onChange={(e) => setRiskOverride(e.target.value)}>
              <option value="">继承模板默认 ({selectedTemplate?.riskLevel ?? 'low'})</option>
              <option value="low">low (只读/低风险)</option>
              <option value="medium">medium (测试/中风险)</option>
              <option value="high">high (生产/高风险)</option>
            </select>
          </div>

          {selectedTemplate && selectedTemplate.configFields.length > 0 ? (
            <>
              <div className="atb-rail-divider" />
              <div className="atb-label" style={{ fontWeight: 600 }}>
                模板专属配置项（{selectedTemplate.name}）
              </div>
              {selectedTemplate.configFields.map((field: FieldSchema) => (
                <div key={field.key} className="atb-field">
                  <label className="atb-label">
                    {field.label}
                    {field.required ? ' *' : ''}
                  </label>
                  {field.type === 'select' ? (
                    <select
                      className="atb-select"
                      value={String(config[field.key] ?? field.defaultValue ?? '')}
                      onChange={(e) => setConfig({ ...config, [field.key]: e.target.value })}
                    >
                      {(field.options ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : field.type === 'textarea' || field.type === 'json' ? (
                    <textarea
                      className="atb-textarea"
                      placeholder={field.placeholder}
                      value={String(config[field.key] ?? '')}
                      onChange={(e) => setConfig({ ...config, [field.key]: e.target.value })}
                    />
                  ) : field.type === 'boolean' ? (
                    <label className="atb-switch">
                      <input
                        type="checkbox"
                        checked={Boolean(config[field.key])}
                        onChange={(e) => setConfig({ ...config, [field.key]: e.target.checked })}
                      />
                      <span className="atb-switch-slider" />
                    </label>
                  ) : (
                    <input
                      className="atb-input"
                      type={field.type === 'number' ? 'number' : 'text'}
                      placeholder={field.placeholder}
                      value={String(config[field.key] ?? '')}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          [field.key]: field.type === 'number' ? Number(e.target.value) : e.target.value,
                        })
                      }
                    />
                  )}
                  {field.description ? <span className="atb-hint">{field.description}</span> : null}
                </div>
              ))}
            </>
          ) : null}

          {error ? <div className="atb-hint" style={{ color: 'var(--atb-error)' }}>{error}</div> : null}
        </div>

        <div className="atb-modal-foot">
          <button type="button" className="atb-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="atb-btn atb-btn-primary" disabled={saving} onClick={handleSubmit}>
            {saving ? '保存中...' : '保存工具实例'}
          </button>
        </div>
      </div>
    </div>
  )
}

interface TemplateBuilderModalProps {
  onClose: () => void
  onSave: (tpl: Omit<ToolTemplate, 'createdAt' | 'updatedAt'>) => Promise<void>
}

export function TemplateBuilderModal({ onClose, onSave }: TemplateBuilderModalProps) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState('自定义内部工具')
  const [driver, setDriver] = useState<DriverType>('http')
  const [riskLevel, setRiskLevel] = useState<RiskLevel>('medium')
  const [requiresApproval, setRequiresApproval] = useState(false)
  const [description, setDescription] = useState('')
  const [urlTemplate, setUrlTemplate] = useState('{{config.endpointUrl}}')
  const [method, setMethod] = useState<'GET' | 'POST'>('POST')
  const [command, setCommand] = useState('bash')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const handleCreate = async () => {
    if (!name.trim()) {
      setError('请填写模板名称')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const driverConfig: ToolTemplate['driverConfig'] =
        driver === 'http'
          ? { type: 'http', http: { method, urlTemplate, timeoutMs: 15000 } }
          : driver === 'cli'
            ? { type: 'cli', cli: { command, argsTemplate: ['{{args.param}}'], timeoutMs: 30000 } }
            : driver === 'mcp'
              ? { type: 'mcp', mcp: { transport: 'streamable-http', endpointTemplate: '{{config.endpointUrl}}', toolNameTemplate: '{{config.toolName}}' } }
              : driver === 'workflow'
                ? { type: 'workflow', workflow: { steps: [] } }
                : { type: 'mock', mock: { scenario: 'custom' } }

      const configFields: FieldSchema[] =
        driver === 'cli'
          ? [
              { key: 'command', label: '命令', type: 'string', required: true, defaultValue: command },
              { key: 'argsTemplate', label: '参数数组 JSON', type: 'json', defaultValue: '["{{args.param}}"]' },
            ]
          : driver === 'mcp'
            ? [
                { key: 'endpointUrl', label: 'MCP Streamable-HTTP 地址', type: 'url', required: true },
                { key: 'toolName', label: '远程 MCP 工具名', type: 'string', required: true },
              ]
            : [
                { key: 'endpointUrl', label: '目标接口 / 链接 URL', type: 'url', required: true },
                { key: 'headersJson', label: '请求头 JSON（支持 ${ENV_VAR}）', type: 'json', defaultValue: '{}' },
              ]

      await onSave({
        id: '',
        name: name.trim(),
        category: category.trim() || '自定义内部工具',
        description: description.trim() || `自定义 ${driver.toUpperCase()} 工具标准模板`,
        driver,
        riskLevel,
        requiresApproval,
        configFields,
        inputFields: [{ key: 'param', label: '调用参数', type: 'string', placeholder: '输入参数' }],
        driverConfig,
        examples: [],
        isDemo: false,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="atb-modal-backdrop" onClick={onClose}>
      <div className="atb-modal" onClick={(e) => e.stopPropagation()}>
        <div className="atb-modal-head">
          <h2 className="atb-modal-title">新建自定义工具标准模板</h2>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="atb-modal-body">
          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">模板名称 *</label>
              <input className="atb-input" placeholder="如：内部工单审批系统" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="atb-field">
              <label className="atb-label">所属分类</label>
              <input className="atb-input" value={category} onChange={(e) => setCategory(e.target.value)} />
            </div>
          </div>

          <div className="atb-field-row">
            <div className="atb-field">
              <label className="atb-label">底层通用驱动</label>
              <select className="atb-select" value={driver} onChange={(e) => setDriver(e.target.value as DriverType)}>
                <option value="http">HTTP / REST / Webhook 驱动</option>
                <option value="cli">本地 CLI / 脚本驱动</option>
                <option value="mcp">远程 MCP 包装驱动</option>
                <option value="workflow">多工具编排工作流驱动</option>
                <option value="mock">本地模拟演示驱动</option>
              </select>
            </div>
            <div className="atb-field">
              <label className="atb-label">默认风险等级</label>
              <select className="atb-select" value={riskLevel} onChange={(e) => setRiskLevel(e.target.value as RiskLevel)}>
                <option value="low">low (低风险只读)</option>
                <option value="medium">medium (中风险变更)</option>
                <option value="high">high (高风险生产)</option>
              </select>
            </div>
          </div>

          {driver === 'http' ? (
            <div className="atb-field-row">
              <div className="atb-field">
                <label className="atb-label">默认 HTTP Method</label>
                <select className="atb-select" value={method} onChange={(e) => setMethod(e.target.value as 'GET' | 'POST')}>
                  <option value="POST">POST</option>
                  <option value="GET">GET</option>
                </select>
              </div>
              <div className="atb-field">
                <label className="atb-label">URL 模板</label>
                <input className="atb-input" value={urlTemplate} onChange={(e) => setUrlTemplate(e.target.value)} />
              </div>
            </div>
          ) : null}

          {driver === 'cli' ? (
            <div className="atb-field">
              <label className="atb-label">默认可执行命令</label>
              <input className="atb-input" value={command} onChange={(e) => setCommand(e.target.value)} />
            </div>
          ) : null}

          <div className="atb-field">
            <label className="atb-label">模板说明</label>
            <input className="atb-input" placeholder="同事选择此模板时看到的指引说明" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)} />
            <span className="atb-label">默认所有实例调用前都需要人工审批</span>
          </label>

          {error ? <div className="atb-hint" style={{ color: 'var(--atb-error)' }}>{error}</div> : null}
        </div>
        <div className="atb-modal-foot">
          <button type="button" className="atb-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="atb-btn atb-btn-primary" disabled={saving} onClick={handleCreate}>
            创建标准模板
          </button>
        </div>
      </div>
    </div>
  )
}

interface PackModalProps {
  api: ToolboxClientApi
  onClose: () => void
}

export function TemplatePackModal({ api, onClose }: PackModalProps) {
  const [packText, setPackText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handleExport = async () => {
    setBusy(true)
    try {
      const pack = await api.exportPack({ name: '团队工具箱模板包', includeInstances: false })
      setPackText(JSON.stringify(pack, null, 2))
      setMessage('已导出当前所有已脱敏的标准模板、标签优先级与工作流，可发给团队成员一键导入。')
    } finally {
      setBusy(false)
    }
  }

  const handleImport = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const parsed = JSON.parse(packText) as TemplatePack
      const res = await api.importPack(parsed, 'merge')
      setMessage(`导入成功：新增 ${res.templatesAdded} 个模板，${res.instancesAdded} 个实例。`)
    } catch (err) {
      setMessage(`导入失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="atb-modal-backdrop" onClick={onClose}>
      <div className="atb-modal" onClick={(e) => e.stopPropagation()}>
        <div className="atb-modal-head">
          <h2 className="atb-modal-title">团队模板包导入 / 导出</h2>
          <button type="button" className="atb-btn atb-btn-sm atb-btn-ghost" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="atb-modal-body">
          <div className="atb-hint">
            只需 1 位成员配好标准模板并导出 JSON，团队其他成员装完插件粘贴导入即可开箱即用（敏感凭据自动剥离）。
          </div>
          <div className="atb-toolbar-group">
            <button type="button" className="atb-btn atb-btn-sm" disabled={busy} onClick={handleExport}>
              导出当前模板包
            </button>
            <button
              type="button"
              className="atb-btn atb-btn-sm"
              disabled={busy}
              onClick={async () => {
                await api.clearDemoItems()
                setMessage('已清理全部示例模板与实例，工具箱已就绪迎接你的真实工具。')
              }}
            >
              清空示例数据
            </button>
            <button
              type="button"
              className="atb-btn atb-btn-sm"
              disabled={busy}
              onClick={async () => {
                await api.restoreDemoPack()
                setMessage('已恢复 Starter 示例模板包。')
              }}
            >
              恢复演示包
            </button>
          </div>
          <textarea
            className="atb-textarea"
            style={{ minHeight: 220 }}
            placeholder="点击「导出当前模板包」生成 JSON，或直接粘贴同事分享的模板包 JSON..."
            value={packText}
            onChange={(e) => setPackText(e.target.value)}
          />
          {message ? <div className="atb-hint" style={{ color: 'var(--atb-accent)' }}>{message}</div> : null}
        </div>
        <div className="atb-modal-foot">
          <button type="button" className="atb-btn" onClick={onClose}>
            关闭
          </button>
          <button type="button" className="atb-btn atb-btn-primary" disabled={busy || !packText.trim()} onClick={handleImport}>
            合并导入模板包
          </button>
        </div>
      </div>
    </div>
  )
}
