import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const bin = fileURLToPath(new URL('../bin/architecture-kit.mjs', import.meta.url))

test('CLI architecture check, context (published + zero-config), init-docs --force, and generate work end-to-end', async (t) => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'kit-arch-cli-')))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' })

  await mkdir(join(cwd, 'packages/core/src'), { recursive: true })
  await mkdir(join(cwd, 'apps/web/src'), { recursive: true })
  await writeFile(join(cwd, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n  - 'apps/*'\n")
  await writeFile(
    join(cwd, 'tsconfig.base.json'),
    JSON.stringify({
      compilerOptions: { target: 'es2022', module: 'esnext', moduleResolution: 'bundler' }
    })
  )
  await writeFile(
    join(cwd, 'packages/core/package.json'),
    JSON.stringify({ name: '@demo/core', exports: { '.': './src/index.ts' } })
  )
  await writeFile(
    join(cwd, 'packages/core/ARCHITECTURE.md'),
    '# Core Domain\n\nProvides pure domain contracts.\n\nSee [index](src/index.ts).\n'
  )
  await writeFile(
    join(cwd, 'packages/core/src/index.ts'),
    '/** Core entity ID. */\nexport type EntityId = string\n'
  )
  await writeFile(
    join(cwd, 'apps/web/package.json'),
    JSON.stringify({ name: '@demo/web', dependencies: { '@demo/core': 'workspace:*' } })
  )
  await writeFile(
    join(cwd, 'apps/web/src/app.ts'),
    'import type { EntityId } from "@demo/core"\nexport const rootId: EntityId = "1"\n'
  )

  // 1. Zero-config fallback (no architecture-kit.config.json yet!)
  const zeroCheck = run('architecture', 'check', '--json')
  assert.equal(zeroCheck.status, 0, zeroCheck.stderr)
  assert.equal(JSON.parse(zeroCheck.stdout).ok, true)

  const zeroCtx = run('architecture', 'context', 'packages/core/src/new-file.ts', '--json')
  assert.equal(zeroCtx.status, 0, zeroCtx.stderr)
  const parsedZeroCtx = JSON.parse(zeroCtx.stdout)
  assert.equal(parsedZeroCtx.modules[0].id, 'core')
  assert.deepEqual(parsedZeroCtx.modules[0].usedBy, ['web'])

  // 2. Init config + architecture generate --json + published context lookup
  assert.equal(run('init').status, 0)
  assert.equal(run('architecture', 'check', '--force').status, 2)

  const gen = run('architecture', 'generate', '--json')
  assert.equal(gen.status, 0, gen.stderr)
  const receipt = JSON.parse(gen.stdout)
  assert.equal(receipt.status, 'complete')

  const pointer = JSON.parse(
    await readFile(join(cwd, '.architecture-kit/architecture/current.json'), 'utf8')
  )
  const siteDir = join(
    cwd,
    '.architecture-kit/architecture',
    pointer.runId,
    pointer.roundId,
    'output/site'
  )
  const portalHtml = await readFile(join(siteDir, 'index.html'), 'utf8')
  const cardMd = await readFile(join(siteDir, 'agent/modules/core.md'), 'utf8')
  assert.match(portalHtml, /Core Domain/)
  assert.match(cardMd, /Used By \(1\):\*\* `web`/)

  const mdCtx = run('architecture', 'context', 'packages/core/src/index.ts')
  assert.equal(mdCtx.status, 0, mdCtx.stderr)
  assert.match(mdCtx.stdout, /Pre-Edit Architecture Context/)
  assert.match(mdCtx.stdout, /`EntityId`/)

  // 3. Introduce legacy *.architecture-kit.md -> architecture check exits 1
  await writeFile(join(cwd, 'packages/core/README.architecture-kit.md'), '# Legacy\n')
  const badCheck = run('architecture', 'check', '--json')
  assert.equal(badCheck.status, 1)
  assert.equal(JSON.parse(badCheck.stdout).ok, false)
})
