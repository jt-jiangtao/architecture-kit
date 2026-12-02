import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, realpath, symlink, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectArchitectureGraph, discoverModules, typeCatalog } from '@architecture-kit/analyzers'

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'multi-entry-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const put = async (file, text) => {
    await mkdir(join(root, file, '..'), { recursive: true })
    await writeFile(join(root, file), text)
  }
  await put('pnpm-workspace.yaml', "packages: ['packages/*', 'apps/*']")
  await put('tsconfig.json', '{"compilerOptions":{"target":"esnext"}}')
  return {
    root,
    put,
    discover: () =>
      discoverModules(root, '.store', async (file) => {
        await realpath(join(root, file))
        return file
      })
  }
}

test('subpath and wildcard roots, conditional deduplication, application roots and ancestor config', async (t) => {
  const { root, put, discover } = await fixture(t)
  await put(
    'packages/ui/package.json',
    JSON.stringify({
      name: '@demo/ui',
      exports: {
        './button': { types: './src/button.ts', default: './src/button.ts' },
        './parts/*': './src/parts/*/index.ts',
        './theme.css': './theme.css'
      }
    })
  )
  for (const file of [
    'src/button.ts',
    'src/parts/a/index.ts',
    'src/parts/nested/b/index.ts',
    'src/private.ts',
    'src/ambient.d.ts'
  ]) {
    await put('packages/ui/' + file, 'export interface Value { enabled: boolean }')
  }
  await put('apps/demo/package.json', '{"name":"demo"}')
  await put('apps/demo/main.ts', 'export const app = true')
  await put('apps/demo/tsconfig.json', '{}')
  await put('outside.ts', 'export const outside = true')
  await mkdir(join(root, 'packages/ui/src/parts/linked'))
  await symlink(join(root, 'outside.ts'), join(root, 'packages/ui/src/parts/linked/index.ts'))
  const entries = await discover()
  assert.equal(entries.length, 2)
  assert.equal(entries[0].id, 'demo')
  assert.equal(entries[0].hasPublicExports, false)
  assert.deepEqual(entries[0].entries, ['apps/demo/main.ts'])
  assert.equal(entries[0].tsconfig, 'apps/demo/tsconfig.json')
  assert.equal(entries[1].id, 'ui')
  assert.equal(entries[1].hasPublicExports, true)
  assert.deepEqual(entries[1].entries, [
    'packages/ui/src/button.ts',
    'packages/ui/src/parts/a/index.ts',
    'packages/ui/src/parts/nested/b/index.ts'
  ])
  assert.equal(entries[1].tsconfig, 'tsconfig.json')
  assert.deepEqual(await discover(), entries)
})

test('style-only packages keep an empty public root set', async (t) => {
  const { put, discover } = await fixture(t)
  await put(
    'packages/tokens/package.json',
    '{"name":"tokens","exports":{"./theme.css":"./theme.css"}}'
  )
  await put('packages/tokens/theme.css', ':root { --radius: 4px }')
  const [entry] = await discover()
  assert.deepEqual(entry.entries, [])
  assert.equal(entry.entry, 'packages/tokens/package.json')
})

test('explicit invalid exports do not fall back to private sources', async (t) => {
  const { put, discover } = await fixture(t)
  await put('packages/ui/package.json', '{"name":"ui","exports":{"./missing":"./absent.ts"}}')
  await put('packages/ui/private.ts', 'export const privateValue = 1')
  await assert.rejects(discover(), /ui exports.*absent.ts/)
})

test('type catalog reads secondary roots and matches colliding names by declaration location', async (t) => {
  const { root, put } = await fixture(t)
  await put('packages/ui/a.ts', 'export interface Value { first: string }')
  await put('packages/ui/b.ts', 'export interface Value { second: boolean }')
  const entry = {
    id: 'ui',
    manifest: 'packages/ui/package.json',
    entry: 'packages/ui/a.ts',
    entries: ['packages/ui/a.ts', 'packages/ui/b.ts'],
    tsconfig: 'tsconfig.json'
  }
  const pages = typeCatalog(
    root,
    [entry],
    [
      [
        { name: 'Value', file: 'packages/ui/a.ts', line: 1 },
        { name: 'Value', file: 'packages/ui/b.ts', line: 1 }
      ]
    ]
  )
  assert.deepEqual(
    pages.map((page) => page.id),
    ['packages/ui/a.ts#Value', 'packages/ui/b.ts#Value']
  )
  assert.deepEqual(
    pages.map((page) => page.fields.map((field) => field.path)),
    [['first'], ['second']]
  )
})

test('in-process collector deduplicates re-exported declarations and disambiguates multi-subpath name collisions', async (t) => {
  const { root, put } = await fixture(t)
  await put(
    'packages/ui/package.json',
    JSON.stringify({
      name: '@demo/ui',
      exports: {
        './a': './a.ts',
        './alias': './alias.ts',
        './b': './b.ts'
      }
    })
  )
  await put(
    'packages/ui/a.ts',
    '/** Runs first. */\nexport function first(): string { return "ok" }\nexport interface SharedName { a: number }'
  )
  await put('packages/ui/alias.ts', 'export { first } from "./a"')
  await put(
    'packages/ui/b.ts',
    'export interface Secondary { enabled: boolean }\nexport interface SharedName { b: string }'
  )
  const { graph } = await collectArchitectureGraph(root, { preview: true })
  const mod = graph.modules.find((m) => m.id === 'ui')
  assert.ok(mod)
  assert.equal(mod.apis.filter((a) => a.name === 'first').length, 1)
  assert.equal(mod.apis.find((a) => a.name === 'first')?.summary, 'Runs first.')
  assert.equal(mod.apis.filter((a) => a.name === 'SharedName').length, 2)
  assert.equal(new Set(mod.apis.map((a) => a.id)).size, mod.apis.length)
})

test('shared tsconfig.base is resolved when present and falls back cleanly when absent', async (t) => {
  const { root, put, discover } = await fixture(t)
  await put('packages/ui/package.json', '{"name":"ui","exports":"./index.ts"}')
  await put('packages/ui/index.ts', 'export const value = true')
  await rename(join(root, 'tsconfig.json'), join(root, 'tsconfig.base.json'))
  assert.equal((await discover())[0].tsconfig, 'tsconfig.base.json')
  await rm(join(root, 'tsconfig.base.json'))
  assert.equal((await discover())[0].tsconfig, '')
  const { graph } = await collectArchitectureGraph(root, { preview: true })
  assert.equal(graph.modules[0].apis[0].name, 'value')
})

test('exact and more specific exports mask wildcard sources, including null exclusions', async (t) => {
  const { put, discover } = await fixture(t)
  await put(
    'packages/ui/package.json',
    JSON.stringify({
      name: 'ui',
      exports: {
        './*': './src/*.ts',
        './foo': './override.ts',
        './private/*': null,
        './special/*': './specific/*.ts'
      }
    })
  )
  for (const file of [
    'src/foo.ts',
    'src/visible.ts',
    'src/private/hidden.ts',
    'src/special/item.ts',
    'specific/item.ts',
    'override.ts'
  ]) {
    await put('packages/ui/' + file, 'export const value = 1')
  }
  assert.deepEqual((await discover())[0].entries, [
    'packages/ui/override.ts',
    'packages/ui/specific/item.ts',
    'packages/ui/src/visible.ts'
  ])
})
