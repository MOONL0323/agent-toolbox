import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type {
  GitIdentityCandidate,
  GitPlatformType,
  MatchedGitToolInfo,
  SshConfigEntry,
  ToolInstance,
  ToolTemplate,
} from './types.js'

export interface ParsedRepoUrl {
  raw: string
  host: string
  namespacePath: string
  repoSlug: string
  platform: GitPlatformType
  httpsBaseUrl: string
  apiBaseUrl: string
}

export function inferGitPlatform(host: string): GitPlatformType {
  const h = host.toLowerCase()
  if (h === 'github.com' || h.endsWith('.github.com') || h.includes('github')) return 'github'
  if (h.includes('gitlab')) return 'gitlab'
  if (h.includes('gitea') || h.includes('forgejo')) return 'gitea'
  return 'generic'
}

export function parseRepoUrl(rawUrl: string): ParsedRepoUrl | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  // Support local filesystem bare repos (e.g. /path/to/repo.git or file:///path/to/repo.git)
  if (trimmed.startsWith('/') || trimmed.startsWith('file://')) {
    const fsPath = trimmed.startsWith('file://') ? trimmed.slice('file://'.length) : trimmed
    const cleanPath = fsPath.replace(/\.git$/i, '').replace(/\/+$/, '')
    const segments = cleanPath.split('/').filter(Boolean)
    const repoSlug = segments[segments.length - 1] || 'toolbox-registry'
    return {
      raw: trimmed,
      host: 'localhost',
      namespacePath: cleanPath,
      repoSlug,
      platform: 'generic',
      httpsBaseUrl: `file://${cleanPath}`,
      apiBaseUrl: '',
    }
  }

  let host = ''
  let pathPart = ''

  // SCP-style SSH: git@host:owner/repo.git
  const scpMatch = trimmed.match(/^(?:[^@]+@)?([^:/\s]+):(.+)$/)
  if (scpMatch && !trimmed.includes('://')) {
    host = scpMatch[1]
    pathPart = scpMatch[2]
  } else {
    try {
      const parsed = new URL(trimmed)
      host = parsed.hostname
      pathPart = parsed.pathname.replace(/^\/+/, '')
    } catch {
      return null
    }
  }

  const cleanPath = pathPart.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '')
  const segments = cleanPath.split('/').filter(Boolean)
  const repoSlug = segments[segments.length - 1] || 'toolbox-registry'
  const platform = inferGitPlatform(host)
  const httpsBaseUrl = `https://${host}`
  const apiBaseUrl =
    platform === 'github'
      ? host.toLowerCase() === 'github.com'
        ? 'https://api.github.com'
        : `https://${host}/api/v3`
      : platform === 'gitlab'
        ? `https://${host}/api/v4`
        : platform === 'gitea'
          ? `https://${host}/api/v1`
          : `https://${host}/api`

  return {
    raw: trimmed,
    host,
    namespacePath: cleanPath,
    repoSlug,
    platform,
    httpsBaseUrl,
    apiBaseUrl,
  }
}

function expandHome(filePath: string, home: string): string {
  if (filePath.startsWith('~/')) return join(home, filePath.slice(2))
  if (filePath === '~') return home
  return filePath
}

function parseSshConfigFile(filePath: string, home: string, visited: Set<string>): SshConfigEntry[] {
  const abs = resolve(expandHome(filePath, home))
  if (visited.has(abs) || !existsSync(abs)) return []
  visited.add(abs)

  const content = readFileSync(abs, 'utf8')
  const entries: SshConfigEntry[] = []
  let currentAliases: string[] = []
  let current: Partial<SshConfigEntry> = {}

  const flush = () => {
    for (const alias of currentAliases) {
      if (!alias || alias === '*') continue
      const identity = current.identityFile ? expandHome(current.identityFile, home) : undefined
      entries.push({
        hostAlias: alias,
        hostName: current.hostName || alias,
        user: current.user,
        port: current.port,
        identityFile: identity,
        keyExists: identity ? existsSync(identity) : false,
        sourceFile: abs,
      })
    }
    currentAliases = []
    current = {}
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line) continue
    const match = line.match(/^(\S+)[\s=]+(.+)$/)
    if (!match) continue
    const key = match[1].toLowerCase()
    const val = match[2].trim().replace(/^["']|["']$/g, '')

    if (key === 'include') {
      const incPath = expandHome(val, home)
      if (!incPath.includes('*') && existsSync(incPath)) {
        entries.push(...parseSshConfigFile(incPath, home, visited))
      }
      continue
    }

    if (key === 'host') {
      flush()
      currentAliases = val.split(/\s+/).filter(Boolean)
    } else if (key === 'hostname') {
      current.hostName = val
    } else if (key === 'user') {
      current.user = val
    } else if (key === 'port') {
      const p = Number(val)
      if (!Number.isNaN(p)) current.port = p
    } else if (key === 'identityfile') {
      current.identityFile = val
    }
  }
  flush()
  return entries
}

/** Scans ~/.ssh/config (and fallback standard ~/.ssh/id_* keys) for host-specific SSH profiles. */
export function scanLocalSshConfigs(homeDir = homedir()): {
  entries: SshConfigEntry[]
  discoveredKeys: string[]
} {
  const sshDir = join(homeDir, '.ssh')
  const entries = parseSshConfigFile(join(sshDir, 'config'), homeDir, new Set())
  const discoveredKeys: string[] = []
  if (existsSync(sshDir)) {
    try {
      for (const name of readdirSync(sshDir)) {
        if (
          (name.startsWith('id_') || name.endsWith('_ed25519') || name.endsWith('_rsa')) &&
          !name.endsWith('.pub')
        ) {
          discoveredKeys.push(join(sshDir, name))
        }
      }
    } catch {
      // ignore permission error on ~/.ssh
    }
  }
  return { entries, discoveredKeys }
}

/** Matches the best SSH config entries for a target Git host (e.g. distinguishes Platform A vs Platform B). */
export function matchSshForHost(targetHost: string, entries: SshConfigEntry[]): SshConfigEntry[] {
  const h = targetHost.trim().toLowerCase()
  if (!h) return []
  const exact = entries.filter(
    (e) => e.hostAlias.toLowerCase() === h || e.hostName.toLowerCase() === h,
  )
  if (exact.length > 0) return exact
  return entries.filter(
    (e) =>
      h.includes(e.hostAlias.toLowerCase()) ||
      e.hostName.toLowerCase().includes(h) ||
      h.includes(e.hostName.toLowerCase()),
  )
}

function parseGitConfigUser(filePath: string, home: string): {
  user?: { name?: string; email?: string }
  includes: Array<{ path: string; condition?: string }>
} {
  const abs = resolve(expandHome(filePath, home))
  if (!existsSync(abs)) return { includes: [] }
  const content = readFileSync(abs, 'utf8')
  let section = ''
  let condition = ''
  let name: string | undefined
  let email: string | undefined
  const includes: Array<{ path: string; condition?: string }> = []

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/[;#].*$/, '').trim()
    if (!line) continue
    const secMatch = line.match(/^\[([^\s\]]+)(?:\s+"([^"]+)")?\]$/)
    if (secMatch) {
      section = secMatch[1].toLowerCase()
      condition = secMatch[2] ?? ''
      continue
    }
    const kv = line.match(/^([^=\s]+)\s*=\s*(.+)$/)
    if (!kv) continue
    const k = kv[1].toLowerCase()
    const v = kv[2].trim().replace(/^["']|["']$/g, '')
    if (section === 'user') {
      if (k === 'name') name = v
      else if (k === 'email') email = v
    } else if ((section === 'include' || section === 'includeif') && k === 'path') {
      includes.push({ path: v, condition: condition || undefined })
    }
  }

  return {
    user: name || email ? { name, email } : undefined,
    includes,
  }
}

/** Scans ~/.gitconfig (including includeIf conditional identities) so users can pick their exact commit author. */
export function scanLocalGitIdentities(homeDir = homedir()): GitIdentityCandidate[] {
  const results: GitIdentityCandidate[] = []
  const seen = new Set<string>()
  const rootFile = join(homeDir, '.gitconfig')
  const parsed = parseGitConfigUser(rootFile, homeDir)

  const pushIdentity = (name: string | undefined, email: string | undefined, label: string, source: string) => {
    if (!name && !email) return
    const key = `${name ?? ''}::${email ?? ''}`.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    results.push({
      id: `git-id-${results.length + 1}`,
      label,
      name: name ?? 'Developer',
      email: email ?? 'dev@example.com',
      source,
    })
  }

  if (parsed.user) {
    pushIdentity(parsed.user.name, parsed.user.email, '全局默认 Git 身份 (~/.gitconfig)', rootFile)
  }

  for (const inc of parsed.includes) {
    const incParsed = parseGitConfigUser(inc.path, homeDir)
    if (incParsed.user) {
      pushIdentity(
        incParsed.user.name,
        incParsed.user.email,
        inc.condition ? `条件身份 (${inc.condition})` : `引入配置 (${inc.path})`,
        inc.path,
      )
    }
  }

  return results
}

/**
 * Matches registered Git Platform Tools in Toolbox against a target repository URL.
 * Zero duplicated SSH/Token/Author configs: experience sharing directly reuses the matched Git Tool!
 */
export function matchGitToolsForRepo(
  repoUrl: string,
  instances: ToolInstance[],
  templates: ToolTemplate[],
): {
  parsedRepo: ParsedRepoUrl | null
  matchedTools: MatchedGitToolInfo[]
  allGitTools: MatchedGitToolInfo[]
} {
  const parsedRepo = parseRepoUrl(repoUrl)
  const gitInstances = instances.filter((inst) => {
    if (!inst.enabled) return false
    const tpl = templates.find((t) => t.id === inst.templateId)
    return (
      inst.templateId === 'tpl-git-platform' ||
      inst.tags.includes('git-platform') ||
      (tpl?.category === 'Git 与代码协作')
    )
  })

  const toInfo = (inst: ToolInstance, matchReason: string): MatchedGitToolInfo => {
    const host = String(inst.config.host ?? '').trim() || 'github.com'
    const platform = (String(inst.config.platform ?? '') || inferGitPlatform(host)) as GitPlatformType
    const apiTokenEnvVar = typeof inst.config.apiTokenEnvVar === 'string' ? inst.config.apiTokenEnvVar.trim() : ''
    return {
      toolId: inst.id,
      toolName: inst.name,
      platform,
      host,
      sshKeyPath: typeof inst.config.sshKeyPath === 'string' && inst.config.sshKeyPath.trim() ? inst.config.sshKeyPath.trim() : undefined,
      apiBaseUrl: typeof inst.config.apiBaseUrl === 'string' && inst.config.apiBaseUrl.trim() ? inst.config.apiBaseUrl.trim() : undefined,
      apiTokenEnvVar: apiTokenEnvVar || undefined,
      apiTokenConfigured: Boolean(apiTokenEnvVar && process.env[apiTokenEnvVar]),
      authorName: typeof inst.config.authorName === 'string' && inst.config.authorName.trim() ? inst.config.authorName.trim() : undefined,
      authorEmail: typeof inst.config.authorEmail === 'string' && inst.config.authorEmail.trim() ? inst.config.authorEmail.trim() : undefined,
      matchReason,
    }
  }

  const allGitTools = gitInstances.map((i) => toInfo(i, '工具箱已注册 Git 平台工具'))
  if (!parsedRepo) {
    return { parsedRepo: null, matchedTools: [], allGitTools }
  }

  const targetHost = parsedRepo.host.toLowerCase()
  const matchedTools: MatchedGitToolInfo[] = []
  for (const inst of gitInstances) {
    const instHost = String(inst.config.host ?? '').trim().toLowerCase()
    const instPlatform = String(inst.config.platform ?? '').trim().toLowerCase()
    if (instHost && instHost === targetHost) {
      matchedTools.unshift(toInfo(inst, `精确匹配仓库域名 ${parsedRepo.host}`))
    } else if (instHost && (targetHost.includes(instHost) || instHost.includes(targetHost))) {
      matchedTools.push(toInfo(inst, `域名关联匹配 (${instHost} ↔ ${parsedRepo.host})`))
    } else if (instPlatform && instPlatform === parsedRepo.platform && parsedRepo.platform !== 'generic') {
      matchedTools.push(toInfo(inst, `平台类型匹配 (${parsedRepo.platform})`))
    }
  }

  return { parsedRepo, matchedTools, allGitTools }
}
