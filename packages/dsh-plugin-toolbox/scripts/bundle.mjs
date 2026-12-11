import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(__dirname, '..')
const outDir = resolve(pkgRoot, 'lib')

mkdirSync(outDir, { recursive: true })

// 1. Self-contained Node host bundle (embeds @agent-toolbox/core so colleagues need zero extra installs)
await build({
  entryPoints: [resolve(pkgRoot, 'src/index.ts')],
  outfile: resolve(outDir, 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  sourcemap: true,
  external: [
    '@deepseek-ai/*',
    'node:*',
  ],
})

// 2. DSH Browser client bundle in exact lazy CJS factory format (embeds @agent-toolbox/ui, externalizes React + DSH platform)
await build({
  entryPoints: [resolve(pkgRoot, 'src/client/index.tsx')],
  outfile: resolve(outDir, 'client.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  sourcemap: true,
  external: [
    'react',
    'react/jsx-runtime',
    'react-dom',
    'react-dom/client',
    '@deepseek-ai/*',
  ],
  banner: {
    js: 'window.__ModuleLoader__.load({id:"dsh-plugin-toolbox",factory:require=>{var module={exports:{}};var exports=module.exports;',
  },
  footer: {
    js: ';return module.exports}});',
  },
})

console.log('[dsh-plugin-toolbox] Built lib/index.js and lib/client.js cleanly.')
