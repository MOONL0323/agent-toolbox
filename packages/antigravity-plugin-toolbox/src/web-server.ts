import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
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

const __dirname = dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.AGENT_TOOLBOX_PORT || 38420)
const host = '127.0.0.1'
const sessionToken = randomBytes(24).toString('hex')
const MAX_BODY_BYTES = Number(process.env.AGENT_TOOLBOX_MAX_BODY_BYTES || 1024 * 1024)

const engine = new ToolboxEngine()

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let aborted = false
    req.on('data', (c: Buffer) => {
      if (aborted) return
      total += c.length
      if (total > MAX_BODY_BYTES) {
        aborted = true
        reject(new Error(`Request body exceeds ${MAX_BODY_BYTES} bytes`))
        chunks.length = 0
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (aborted) return
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolveBody({})
      try {
        resolveBody(JSON.parse(raw) as Record<string, unknown>)
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

function isAuthorized(req: IncomingMessage, url: URL): boolean {
  const auth = req.headers.authorization ?? ''
  if (auth === `Bearer ${sessionToken}`) return true
  if (url.searchParams.get('token') === sessionToken) return true
  return false
}

function isSafeOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (origin && origin !== `http://${host}:${port}` && origin !== `http://localhost:${port}`) {
    return false
  }
  const fetchSite = req.headers['sec-fetch-site']
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false
  }
  return true
}

const HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Agent Toolbox — Universal Control Plane</title>
  <style>
    html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script>window.__AGENT_TOOLBOX_TOKEN__ = ${JSON.stringify(sessionToken)};</script>
  <script src="/app.js"></script>
</body>
</html>`

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${host}:${port}`)
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(HTML)
      return
    }

    if (req.method === 'GET' && url.pathname === '/app.js') {
      const bundle = readFileSync(resolve(__dirname, 'web-client.js'), 'utf8')
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' })
      res.end(bundle)
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/toolbox/events') {
      if (!isSafeOrigin(req) || !isAuthorized(req, url)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized' })
        return
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      })
      const write = (payload: unknown) => {
        res.write(`data: ${JSON.stringify(payload)}\n\n`)
      }
      write({ type: 'snapshot', snapshot: engine.getSnapshot() })
      const unsub = engine.subscribe((ev) => write(ev))
      const timer = setInterval(() => res.write(': keepalive\n\n'), 20000)
      req.on('close', () => {
        clearInterval(timer)
        unsub()
      })
      return
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/toolbox/')) {
      const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
      if (!isSafeOrigin(req) || !isAuthorized(req, url) || !contentType.includes('application/json')) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: invalid origin, token, or content-type' })
        return
      }
      const endpoint = url.pathname.slice('/api/toolbox/'.length)
      const body = await readBody(req)
      let value: unknown
      switch (endpoint) {
        case 'snapshot':
          value = engine.getSnapshot()
          break
        case 'upsertTemplate':
          value = engine.upsertTemplate(body.template as Omit<ToolTemplate, 'createdAt' | 'updatedAt'>)
          break
        case 'deleteTemplate':
          value = engine.deleteTemplate(String(body.templateId ?? ''))
          break
        case 'upsertInstance':
          value = engine.upsertInstance(body.instance as Omit<ToolInstance, 'createdAt' | 'updatedAt' | 'methods' | 'sdkHelpers'>)
          break
        case 'toggleInstance':
          value = engine.toggleInstance(String(body.instanceId ?? ''), Boolean(body.enabled))
          break
        case 'deleteInstance':
          value = engine.deleteInstance(String(body.instanceId ?? ''))
          break
        case 'setActiveProfile':
          value = engine.setActiveProfile(String(body.profileId ?? ''))
          break
        case 'upsertProfile':
          value = engine.upsertProfile(body.profile as ToolboxProfile)
          break
        case 'setTierTags':
          value = engine.setTierTags(body.tierTags as TierTagConfig[])
          break
        case 'upsertTierTag':
          value = engine.upsertTierTag(body.tag as TierTagConfig)
          break
        case 'deleteTierTag':
          value = engine.deleteTierTag(String(body.tagId ?? ''))
          break
        case 'applyTierPriorityPreset':
          value = engine.applyTierPriorityPreset(body.preset === 'official_first' ? 'official_first' : 'team_first')
          break
        case 'setInstanceTierTag':
          value = engine.setInstanceTierTag(String(body.instanceId ?? ''), String(body.tierTagId ?? ''))
          break
        case 'upsertWorkflow':
          value = engine.upsertWorkflow(body.workflow as Omit<ToolboxWorkflow, 'createdAt' | 'updatedAt'>)
          break
        case 'deleteWorkflow':
          value = engine.deleteWorkflow(String(body.workflowId ?? ''))
          break
        case 'activateWorkflow':
          value = engine.activateWorkflow(
            String(body.workflowId ?? ''),
            typeof body.sessionId === 'string' ? body.sessionId : undefined,
          )
          break
        case 'deactivateWorkflow':
          value = engine.deactivateWorkflow(typeof body.sessionId === 'string' ? body.sessionId : undefined)
          break
        case 'scanGitEnvironment':
          value = engine.scanGitEnvironment(typeof body.repoUrl === 'string' ? body.repoUrl : undefined)
          break
        case 'updateSharePolicy':
          value = engine.updateSharePolicy((body.patch ?? {}) as Partial<SharePolicy>)
          break
        case 'upsertShareTarget':
          value = engine.upsertShareTarget(body.target as ShareTargetConfig)
          break
        case 'deleteShareTarget':
          value = engine.deleteShareTarget(String(body.targetId ?? ''))
          break
        case 'toggleInstanceShare':
          value = engine.toggleInstanceShare(String(body.instanceId ?? ''), Boolean(body.shareEnabled))
          break
        case 'previewShare':
          value = engine.previewShare(body as unknown as ShareRequestInput)
          break
        case 'shareToMr':
          value = await engine.shareToMr(body as unknown as ShareRequestInput)
          break
        case 'pullFromRegistryDirectory':
          value = engine.pullFromRegistryDirectory(String(body.registryDir ?? ''))
          break
        case 'invoke':
          value = await engine.invoke({
            instanceId: String(body.instanceId ?? ''),
            methodName: typeof body.methodName === 'string' ? body.methodName : undefined,
            args: (body.args ?? {}) as Record<string, unknown>,
            attribution: (body.attribution ?? { agentClient: 'antigravity' }) as Partial<AgentAttribution>,
          })
          break
        case 'createMethod':
          value = engine.createMethod(body as unknown as CreateMethodInput)
          break
        case 'promoteMethod':
          value = engine.promoteMethod(String(body.instanceId ?? ''), String(body.methodId ?? ''))
          break
        case 'archiveMethod':
          value = engine.archiveMethod(String(body.instanceId ?? ''), String(body.methodId ?? ''))
          break
        case 'updatePromotionPolicy':
          value = engine.updatePromotionPolicy(
            typeof body.instanceId === 'string' ? body.instanceId : null,
            (body.patch ?? {}) as Partial<PromotionPolicy>,
          )
          break
        case 'cleanupStaleMethods':
          value = engine.cleanupStaleMethods(typeof body.instanceId === 'string' ? body.instanceId : undefined)
          break
        case 'submitFeedback':
          value = engine.submitFeedback(
            String(body.runId ?? ''),
            Boolean(body.useful),
            typeof body.note === 'string' ? body.note : undefined,
          )
          break
        case 'runDoctorCheck':
          value = engine.runDoctorCheck()
          break
        case 'resolveApproval':
          value = engine.resolveApproval(String(body.runId ?? ''), body.decision as ApprovalDecision)
          break
        case 'cancelRun':
          value = engine.cancelRun(String(body.runId ?? ''))
          break
        case 'clearRuns':
          engine.clearRuns()
          value = true
          break
        case 'exportPack':
          value = engine.exportTemplatePack(body as { name?: string; description?: string; includeInstances?: boolean })
          break
        case 'importPack':
          value = engine.importTemplatePack(body.pack as TemplatePack, body.mode === 'replace' ? 'replace' : 'merge')
          break
        case 'clearDemoItems':
          engine.clearDemoItems()
          value = true
          break
        case 'restoreDemoPack':
          engine.restoreDemoPack()
          value = true
          break
        default:
          sendJson(res, 404, { ok: false, error: `Unknown endpoint: ${endpoint}` })
          return
      }
      sendJson(res, 200, { ok: true, value })
      return
    }

    sendJson(res, 404, { ok: false, error: 'Not found' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (res.headersSent || res.writableEnded) return
    sendJson(res, message.startsWith('Request body exceeds') ? 413 : 400, { ok: false, error: message })
  }
})

server.listen(port, host, () => {
  console.log(`[agent-toolbox-ui] Control Plane listening at http://${host}:${port} (session-authenticated)`)
})
