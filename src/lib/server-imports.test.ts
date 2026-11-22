/// <reference types="bun" />
/**
 * Vercel runs `middleware.ts` and `api/*.ts` on Node, converting each file to JavaScript on its own (no bundling).
 * package.json has "type": "module", so Node needs every relative import to name its file: `./geo.js`, not `./geo`.
 * An extensionless import crashed production on 17 Nov (500 MIDDLEWARE_INVOCATION_FAILED and
 * FUNCTION_INVOCATION_FAILED). This walks the server entry points and everything they import from this repo.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '../..')
// api/ and its subfolders (api/cron/ingest.ts), without tests.
const ENTRIES = ['middleware.ts', ...readdirSync(join(ROOT, 'api'), { recursive: true }).map(String)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => `api/${f}`)]
// Value imports and re-exports; `import type` is erased and never loaded at runtime.
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/gm

// Package imports (value imports only), to catch browser-only libraries reaching server code.
const PACKAGE = /^\s*(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'".][^'"]*)['"]/gm
const BROWSER_ONLY = ['react', 'react-dom', 'wagmi', 'connectkit', 'sonner', '@tanstack/react-query']

/** Bad relative imports, and every repo file reached from the entry points. */
function walk(): { bad: { file: string; spec: string }[]; files: string[] } {
  const bad: { file: string; spec: string }[] = []
  const seen = new Set<string>()
  const queue = ENTRIES.map((e) => join(ROOT, e))
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      if (!spec.endsWith('.js')) { bad.push({ file: relative(ROOT, file), spec }); continue }
      const target = resolve(dirname(file), spec.replace(/\.js$/, '.ts'))
      if (existsSync(target)) queue.push(target)
    }
  }
  return { bad, files: [...seen] }
}

describe('server code loads on Vercel', () => {
  test('finds the nested cron route', () => {
    expect(ENTRIES).toContain('api/cron/ingest.ts')
  })
  test('every relative import reachable from middleware.ts and api/ ends in .js', () => {
    expect(walk().bad).toEqual([])
  })
  test('covers the rooms function and the server code it reaches', () => {
    expect(ENTRIES).toContain('api/rooms.ts')
    const reached = walk().files.map((f) => relative(ROOT, f))
    for (const f of ['src/lib/rooms-server.ts', 'src/lib/rooms.ts', 'src/lib/store.ts', 'src/lib/bankr.ts', 'src/lib/geo.ts']) expect(reached).toContain(f)
  })
  test('covers the community-coin functions (nested authorize route, metadata) and the server code they reach', () => {
    expect(ENTRIES).toContain('api/community/authorize.ts')
    expect(ENTRIES).toContain('api/coin-metadata.ts')
    const reached = walk().files.map((f) => relative(ROOT, f))
    for (const f of ['src/lib/community-server.ts', 'src/lib/community.ts', 'src/lib/rooms.ts', 'src/lib/geo.ts', 'src/lib/store.ts']) expect(reached).toContain(f)
  })
  test('server code loads the Launch SDK only from its own entry points, lazily', () => {
    // `@bankr/launch-sdk/server` holds the signing helpers; only community-server.ts may load it, and only on demand, so
    // the rooms GET never pays for the SDK. Type-only imports are erased.
    const SDK = /^\s*(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]@bankr\/launch-sdk[^'"]*['"]/m
    const bad = walk().files.filter((f) => SDK.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))
    expect(bad).toEqual([])
  })
  test('server code imports no browser-only packages and reads no Vite env', () => {
    const bad: string[] = []
    for (const file of walk().files) {
      const src = readFileSync(file, 'utf8')
      for (const [, pkg] of src.matchAll(PACKAGE)) if (BROWSER_ONLY.includes(pkg)) bad.push(`${relative(ROOT, file)}: ${pkg}`)
      // Comments may mention it (bankr.ts says it has none); strip them before looking.
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      if (code.includes('import.meta.env')) bad.push(`${relative(ROOT, file)}: import.meta.env`)
    }
    expect(bad).toEqual([])
  })
})
