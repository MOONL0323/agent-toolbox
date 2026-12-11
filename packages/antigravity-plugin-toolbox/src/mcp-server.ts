import { createInterface } from 'node:readline'
import { ToolboxEngine } from '@agent-toolbox/core'

interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

const engine = new ToolboxEngine()
const agentClient = process.env.AGENT_TOOLBOX_CLIENT || 'antigravity'

function send(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

function toJsonSchema(parameters: ReturnType<ToolboxEngine['getProjectedMetaTools']>[number]['parameters']) {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [key, spec] of Object.entries(parameters)) {
    properties[key] =
      spec.type === 'object'
        ? { type: 'object', additionalProperties: true, description: spec.description }
        : { type: spec.type, description: spec.description }
    if (spec.required) required.push(key)
  }
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

async function handleRequest(req: JsonRpcRequest): Promise<void> {
  const { id, method, params } = req
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return
  }
  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'agent-toolbox', version: '0.1.0' },
          instructions: engine.buildDynamicCatalogPrompt(process.env.AGENT_TOOLBOX_SESSION_ID),
        },
      })
      return
    }

    if (method === 'tools/list') {
      const tools = engine.getProjectedMetaTools().map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: toJsonSchema(t.parameters),
      }))
      send({ jsonrpc: '2.0', id, result: { tools } })
      return
    }

    if (method === 'tools/call') {
      const name = String(params?.name ?? '')
      const args = (params?.arguments ?? {}) as Record<string, unknown>
      const result = await engine.executeMetaTool(name, args, {
        agentClient,
        sessionId: process.env.AGENT_TOOLBOX_SESSION_ID,
      })
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }],
        },
      })
      return
    }

    if (id !== undefined && id !== null) {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      })
    }
  } catch (err) {
    if (id !== undefined && id !== null) {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
      })
    }
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  try {
    const req = JSON.parse(trimmed) as JsonRpcRequest
    void handleRequest(req)
  } catch (err) {
    process.stderr.write(`[agent-toolbox-mcp] Invalid JSON: ${String(err)}\n`)
  }
})
