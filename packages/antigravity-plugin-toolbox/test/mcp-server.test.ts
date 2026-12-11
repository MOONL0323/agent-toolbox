import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

test('antigravity MCP stdio server answers initialize, tools/list (6 tools), and toolbox_discover with sys-pack-builder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-toolbox-mcp-'))
  const child = spawn(process.execPath, [resolve(__dirname, '../lib/mcp-server.js')], {
    env: { ...process.env, AGENT_TOOLBOX_HOME: dir, AGENT_TOOLBOX_CLIENT: 'antigravity' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  const responses: Array<Record<string, unknown>> = []
  let buf = ''
  const nextMessage = () =>
    new Promise<Record<string, unknown>>((resolveMsg) => {
      const check = () => {
        const idx = buf.indexOf('\n')
        if (idx >= 0) {
          const line = buf.slice(0, idx)
          buf = buf.slice(idx + 1)
          const parsed = JSON.parse(line) as Record<string, unknown>
          responses.push(parsed)
          resolveMsg(parsed)
          return true
        }
        return false
      }
      if (check()) return
      const onData = (chunk: Buffer) => {
        buf += chunk.toString('utf8')
        if (check()) child.stdout.off('data', onData)
      }
      child.stdout.on('data', onData)
    })

  try {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`)
    const initRes = (await nextMessage()) as { result: { serverInfo: { name: string } } }
    assert.equal(initRes.result.serverInfo.name, 'agent-toolbox')

    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`)
    const listRes = (await nextMessage()) as { result: { tools: Array<{ name: string }> } }
    assert.equal(listRes.result.tools.length, 6)

    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'toolbox_discover', arguments: {} },
      })}\n`,
    )
    const callRes = (await nextMessage()) as { result: { content: Array<{ text: string }> } }
    const payload = JSON.parse(callRes.result.content[0].text) as {
      totalMatched: number
      tools: Array<{ tool_id: string; isSystem: boolean }>
    }
    assert.ok(payload.totalMatched >= 6)
    assert.ok(payload.tools.some((t) => t.tool_id === 'sys-pack-builder' && t.isSystem))
  } finally {
    child.kill('SIGTERM')
    rmSync(dir, { recursive: true, force: true })
  }
})
