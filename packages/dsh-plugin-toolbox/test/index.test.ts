import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Context, Service } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import * as toolboxPlugin from '../lib/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

class MockToolsService extends Service {
  readonly registered = new Map<string, ToolDefinition>()
  restriction: { allow?: string[]; deny?: string[] } | null = null

  constructor(ctx: Context) {
    super(ctx, 'tools')
  }

  register(definition: ToolDefinition): () => void {
    return this.ctx.effect(() => {
      this.registered.set(definition.name, definition)
      return () => {
        this.registered.delete(definition.name)
      }
    })
  }

  restrict(policy: { allow?: string[]; deny?: string[] }): () => void {
    this.restriction = policy
    return () => {
      this.restriction = null
    }
  }
}

test('dsh-plugin-toolbox registers 6 autonomous meta-tools, exposes sys-pack-builder, and unwinds cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-toolbox-test-'))
  const ctx = new Context()
  try {
    await ctx.plugin(MockToolsService).await()
    const fiber = ctx.plugin(toolboxPlugin, {
      storagePath: join(dir, 'state.json'),
      enableHostRestriction: true,
    })
    await fiber.await()

    const mockTools = (ctx as unknown as { tools: MockToolsService }).tools
    const names = Array.from(mockTools.registered.keys()).sort()
    assert.deepEqual(names, [
      'toolbox_create_method',
      'toolbox_discover',
      'toolbox_feedback',
      'toolbox_run',
      'toolbox_run_adhoc',
      'toolbox_run_status',
    ])

    const discoverTool = mockTools.registered.get('toolbox_discover') as unknown as {
      execute: (args: Record<string, unknown>, exec: { signal: AbortSignal }) => Promise<string>
    }
    assert.ok(discoverTool)
    const raw = await discoverTool.execute({}, { signal: new AbortController().signal })
    const parsed = JSON.parse(raw) as { totalMatched: number; tools: Array<{ tool_id: string; isSystem: boolean }> }
    assert.ok(parsed.totalMatched >= 6)
    assert.ok(parsed.tools.some((t) => t.tool_id === 'sys-pack-builder' && t.isSystem))

    await fiber.dispose()
    assert.equal(mockTools.registered.size, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('client bundle matches DSH lazy CJS ModuleLoader contract and externalizes react', () => {
  const clientJs = readFileSync(resolve(__dirname, '../lib/client.js'), 'utf8')
  assert.ok(clientJs.startsWith('window.__ModuleLoader__.load({id:"dsh-plugin-toolbox",factory:require=>{'))
  assert.ok(clientJs.includes('require("react")'))
  assert.ok(clientJs.includes('require("react/jsx-runtime")'))
})
