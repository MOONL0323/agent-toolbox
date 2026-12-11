import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(__dirname, '..')
const outDir = resolve(pkgRoot, 'lib')

mkdirSync(outDir, { recursive: true })

await build({
  entryPoints: [resolve(pkgRoot, 'src/mcp-server.ts')],
  outfile: resolve(outDir, 'mcp-server.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  banner: { js: '#!/usr/bin/env node' },
  external: ['node:*'],
})

await build({
  entryPoints: [resolve(pkgRoot, 'src/web-server.ts')],
  outfile: resolve(outDir, 'web-server.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  banner: { js: '#!/usr/bin/env node' },
  external: ['node:*'],
})

await build({
  entryPoints: [resolve(pkgRoot, 'src/web-client.tsx')],
  outfile: resolve(outDir, 'web-client.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
})

console.log('[antigravity-plugin-toolbox] Built mcp-server.js, web-server.js, and web-client.js cleanly.')
