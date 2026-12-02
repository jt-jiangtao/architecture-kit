import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collectArchitectureGraph,
  discoverModules,
  lintArchitectureDocs,
  resolveChangeContext,
  runBuiltinGateCheck,
  searchArchitecture
} from '@architecture-kit/analyzers'

async function createPolyglotRepo(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'arch-v2-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const put = async (file, text) => {
    await mkdir(join(root, file, '..'), { recursive: true })
    await writeFile(join(root, file), text)
  }

  await put('package.json', JSON.stringify({ name: 'demo-monorepo', private: true }))
  await put(
    'pnpm-workspace.yaml',
    "packages:\n  - 'apps/*'\n  - 'packages/*/*'\n  - 'plugins/*'\n  - '!apps/mobile'\n"
  )
  await put(
    'tsconfig.base.json',
    JSON.stringify({
      compilerOptions: { target: 'es2022', module: 'esnext', moduleResolution: 'bundler' }
    })
  )
  await put('.agents/skills/debug/example.ts', 'export const hiddenNoise = 1\n')
  await put('scripts/helper.ts', 'export const rootScript = 2\n')
  await put(
    'apps/mobile/package.json',
    JSON.stringify({ name: '@demo/mobile', exports: './index.ts' })
  )
  await put('apps/mobile/index.ts', 'export const excludedMobile = true\n')

  await put(
    'packages/plugins/plugin-contracts/package.json',
    JSON.stringify({
      name: '@demo/plugin-contracts',
      exports: { '.': './src/index.ts' }
    })
  )
  await put(
    'packages/plugins/plugin-contracts/ARCHITECTURE.md',
    '# Plugin Contracts\n\nDefines typed host-plugin capabilities and session view schemas.\n\n## Code Map\n\nSee [index](src/index.ts).\n'
  )
  await put(
    'packages/plugins/plugin-contracts/src/index.ts',
    'export interface PluginCapability {\n  id: string\n  mode?: "local" | "cloud"\n}\n/** Validates a plugin manifest payload. */\nexport function parseManifest(cap: PluginCapability): boolean { return Boolean(cap.id) }\n'
  )

  await put(
    'plugins/cli/package.json',
    JSON.stringify({
      name: '@demo/cli',
      dependencies: { '@demo/plugin-contracts': 'workspace:*' },
      exports: { './catalog': './src/catalog.ts' }
    })
  )
  await put(
    'plugins/cli/plugin.json',
    JSON.stringify({ id: 'cli', description: 'CLI execution plugin' })
  )
  await put(
    'plugins/cli/src/catalog.ts',
    'import type { PluginCapability } from "@demo/plugin-contracts"\nexport const cliCatalog: PluginCapability = { id: "cli", mode: "local" }\n'
  )

  await put(
    'apps/cli/package.json',
    JSON.stringify({
      name: '@demo/cli-runner',
      private: true,
      scripts: { build: 'go build ./...' }
    })
  )
  await put(
    'apps/cli/go.mod',
    'module github.com/demo/repo/apps/cli\n\ngo 1.24\n\nrequire (\n\tgithub.com/demo/repo/packages/agent/platform v0.0.0\n)\n'
  )
  await put(
    'apps/cli/main.go',
    'package main\n\nimport "github.com/demo/repo/packages/agent/platform/harness"\n\n// RunCLI launches the local command line host.\nfunc RunCLI() error {\n\t_ = harness.StartTurn\n\treturn nil\n}\n'
  )

  await put(
    'packages/communication/contracts-go/go.mod',
    'module github.com/demo/repo/packages/communication/contracts-go\n\ngo 1.24\n'
  )
  await put(
    'packages/communication/contracts-go/turn.go',
    'package contracts\n\n// TurnRequest represents one conversation turn payload.\ntype TurnRequest struct {\n\tThreadID string\n}\n'
  )

  await put(
    'packages/agent/platform/go.mod',
    'module github.com/demo/repo/packages/agent/platform\n\ngo 1.24\n\nrequire github.com/demo/repo/packages/communication/contracts-go v0.0.0\n'
  )
  await put(
    'packages/agent/platform/ARCHITECTURE.md',
    '# Go Agent Platform\n\nOwns the Eino turn harness, approval checkpoints, and appserver orchestration.\n'
  )
  await put(
    'packages/agent/platform/AGENTS.md',
    '# Platform Agent Rules\n\nKeep handler/service/model/data layers strict and restrict Uber Fx to bootstrap.\n'
  )
  await put(
    'packages/agent/platform/harness/ARCHITECTURE.md',
    '# Harness Loop\n\nExecutes turn steps and checkpoint recovery.\n'
  )
  await put(
    'packages/agent/platform/harness/turn.go',
    'package harness\n\n// StartTurn advances one model-tool turn.\nfunc StartTurn(threadID string) error {\n\treturn nil\n}\n'
  )

  await put(
    'apps/desktop/package.json',
    JSON.stringify({
      name: '@demo/desktop',
      private: true,
      main: 'out/main/index.js'
    })
  )
  await put(
    'apps/desktop/src/renderer/InternalWidget.tsx',
    'export interface InternalDesktopState { hidden: boolean }\n'
  )

  await put(
    'mcp-servers/onlyoffice/package.json',
    JSON.stringify({
      name: '@demo/onlyoffice-mcp',
      description: 'Standalone ONLYOFFICE MCP server',
      dependencies: { '@demo/plugin-contracts': 'workspace:*' },
      main: 'src/main.ts'
    })
  )
  await put(
    'mcp-servers/onlyoffice/AGENTS.md',
    '# ONLYOFFICE Rules\n\nRequire F3 review before host write.\n'
  )
  await put(
    'mcp-servers/onlyoffice/src/main.ts',
    'import type { PluginCapability } from "@demo/plugin-contracts"\nexport function startServer(c?: PluginCapability): void { void c }\n'
  )

  await put(
    'AGENTS.md',
    '# Global Agent Rules\n\nFollow explicit DI and strict module boundaries.\n'
  )
  await put(
    'docs/adr/0001-polyglot-runtime.md',
    '---\nstatus: accepted\n---\n# Use Go Harness with TypeScript Workbench\n\nIsolates long-running turn loops in Go while keeping UI contracts in TypeScript.\n'
  )
  await put(
    'config/quality/layers.mjs',
    `export const layeredArchitecture = [
  {
    name: 'architecture/plugins-isolated',
    files: ['plugins/*/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^electron$', message: 'Plugins must stay isolated in sandbox and never import electron or host internals.' }] }
      ]
    }
  },
  {
    name: 'architecture/presentation-pure',
    files: ['packages/**/presentation/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^inversify$', message: 'Presentation components cannot import DI containers or fetch directly.' }] }
      ]
    }
  }
];\n`
  )

  const gateConfig = {
    enabled: true,
    defaultProfile: 'presubmit',
    checks: [
      {
        id: 'layers',
        group: 'ts',
        required: true,
        profiles: ['local', 'presubmit', 'ci'],
        kind: 'builtin',
        builtin: 'layers',
        options: { configFile: 'config/quality/layers.mjs', exportName: 'layeredArchitecture' }
      },
      {
        id: 'go-arch-boundaries',
        group: 'guards',
        required: true,
        profiles: ['local', 'presubmit'],
        kind: 'builtin',
        builtin: 'go-arch-boundaries',
        options: { directories: ['apps/cli', 'packages/agent/platform'] }
      }
    ]
  }

  return { root, put, gateConfig }
}

test('polyglot discovery, TS/Go extraction, slug collision disambiguation, and non-git/dirty resilience', async (t) => {
  const { root, gateConfig } = await createPolyglotRepo(t)
  const discovered = await discoverModules(root, '.architecture-kit')

  assert.equal(
    discovered.some((m) => m.name === '@demo/mobile'),
    false
  )
  assert.equal(
    discovered.some((m) => m.dir === '.'),
    false
  )
  assert.equal(
    discovered.some((m) => m.sources.some((s) => s.includes('.agents'))),
    false
  )

  const ids = discovered.map((m) => m.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.includes('apps-cli'))
  assert.ok(ids.includes('plugins-cli'))
  assert.ok(ids.includes('agent-platform'))
  assert.ok(ids.includes('onlyoffice-mcp'))

  const { graph } = await collectArchitectureGraph(root, { gate: gateConfig })
  assert.equal(graph.schemaVersion, 2)
  assert.equal(graph.revision, 'uncommitted')
  assert.equal(graph.dirty, true)

  const desktop = graph.modules.find((m) => m.id === 'desktop')
  assert.ok(desktop)
  assert.equal(desktop.hasPublicExports, false)
  assert.deepEqual(desktop.apis, [])
  assert.equal(
    graph.types.some((tp) => tp.name === 'InternalDesktopState'),
    false
  )

  const contracts = graph.modules.find((m) => m.id === 'plugin-contracts')
  assert.ok(contracts)
  assert.equal(contracts.title, 'Plugin Contracts')
  assert.match(contracts.summary, /Defines typed host-plugin capabilities/)
  assert.ok(
    contracts.apis.some(
      (a) => a.name === 'parseManifest' && a.summary.includes('Validates a plugin manifest')
    )
  )
  assert.deepEqual(contracts.usedBy, ['onlyoffice-mcp', 'plugins-cli'])

  const capType = graph.types.find((tp) => tp.name === 'PluginCapability')
  assert.ok(capType)
  assert.deepEqual(capType.fields.find((f) => f.path === 'mode')?.values, ['"local"', '"cloud"'])
  assert.ok(capType.referencedBy.some((r) => r.name === 'parseManifest'))

  const goPlatform = graph.modules.find((m) => m.id === 'agent-platform')
  assert.ok(goPlatform)
  assert.ok(
    goPlatform.apis.some(
      (a) => a.name === 'StartTurn' && a.summary.includes('advances one model-tool turn')
    )
  )
  assert.deepEqual(goPlatform.dependsOn, ['communication-contracts-go'])
  assert.deepEqual(goPlatform.usedBy, ['apps-cli'])
  assert.ok(goPlatform.documents.includes('packages/agent/platform/harness/ARCHITECTURE.md'))
  assert.equal(goPlatform.agentsDoc, 'packages/agent/platform/AGENTS.md')

  assert.equal(graph.decisions.length, 1)
  assert.equal(graph.decisions[0].id, '0001-polyglot-runtime')
  assert.equal(graph.decisions[0].status, 'accepted')

  execFileSync('git', ['init', '-q'], { cwd: root })
  execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:demo/repo.git'], { cwd: root })
  execFileSync('git', ['add', '.'], { cwd: root })
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@e.co', 'commit', '-qm', 'init'], {
    cwd: root
  })
  await writeFile(
    join(root, 'plugins/cli/src/catalog.ts'),
    readFileSync(join(root, 'plugins/cli/src/catalog.ts'), 'utf8') + '\n'
  )
  const dirtyRun = await collectArchitectureGraph(root, { gate: gateConfig })
  assert.equal(dirtyRun.graph.dirty, true)
  assert.notEqual(dirtyRun.graph.revision, 'uncommitted')
})

test('resolveChangeContext binds module, consumers, and layer rules for planned non-existent paths and search ranks exact hits first', async (t) => {
  const { root, put, gateConfig } = await createPolyglotRepo(t)
  await put(
    'packages/workbench/features/package.json',
    JSON.stringify({ name: '@demo/workbench-features', description: 'Shared workbench features' })
  )
  const { graph } = await collectArchitectureGraph(root, { gate: gateConfig })

  const ctx = await resolveChangeContext({
    root,
    paths: [
      'packages/workbench/features/src/chat/presentation/NewApprovalCard.tsx',
      'plugins/cli/src/catalog.ts'
    ],
    graph,
    gate: gateConfig
  })
  assert.deepEqual(
    ctx.modules.map((m) => m.id),
    ['plugins-cli', 'workbench-features']
  )
  assert.ok(ctx.applicableRules.some((r) => r.id === 'architecture/presentation-pure'))
  assert.ok(ctx.applicableRules.some((r) => r.id === 'architecture/plugins-isolated'))
  assert.ok(ctx.verifyCommands.includes('pnpm exec architecture-kit gate run --only layers'))
  assert.deepEqual(ctx.modules.find((m) => m.id === 'plugins-cli')?.exportedSymbolsInMatchedPaths, [
    'cliCatalog'
  ])

  // Live resolveChangeContext (without pre-built graph) still extracts TS exported symbols on matched modules
  const liveCtx = await resolveChangeContext({
    root,
    paths: ['plugins/cli/src/catalog.ts'],
    gate: gateConfig
  })
  assert.deepEqual(
    liveCtx.modules.find((m) => m.id === 'plugins-cli')?.exportedSymbolsInMatchedPaths,
    ['cliCatalog']
  )

  await assert.rejects(
    resolveChangeContext({ root, paths: ['../outside.ts'], graph }),
    /escapes repository root/
  )

  const searchRes = searchArchitecture(graph, { query: 'PluginCapability' })
  assert.ok(searchRes.total >= 1)
  assert.equal(searchRes.hits[0].id.split('#').at(-1), 'PluginCapability')
})

test('lintArchitectureDocs enforces all 7 hygiene rules while ignoring code fences and inline code links', async (t) => {
  const { root, put } = await createPolyglotRepo(t)

  await put(
    'packages/plugins/plugin-contracts/ARCHITECTURE.md',
    [
      '# Plugin Contracts',
      '',
      'Defines host contracts. Inline `[notALink](missing-inline.ts)` and `openspec/changes/` are code.',
      '',
      '```ts',
      '// [alsoCode](missing-in-fence.ts)',
      '// ACT-999 inside code example is ignored',
      '```',
      '',
      'Valid link: [source](src/index.ts).'
    ].join('\n')
  )
  await put('apps/cli/cmd/demo/main.go', 'package main\nfunc main() {}\n')
  await put('apps/cli/cmd/demo/ARCHITECTURE.md', '# Demo CLI Binary\n\nOwns flag parsing.\n')
  await put('packages/agent/platform/storage/data/store.go', 'package data\ntype Store struct{}\n')
  await put(
    'packages/agent/platform/storage/ARCHITECTURE.md',
    '# Platform Storage\n\nOwns SQLite & Postgres persistence adapters.\n'
  )
  await put('mcp-servers/onlyoffice/native/macos/Package.swift', '// swift-tools-version: 5.9\n')
  await put(
    'mcp-servers/onlyoffice/native/macos/ARCHITECTURE.md',
    '# Native macOS Helper\n\nOwns AXUIElement bridge.\n'
  )

  const cleanRes = await lintArchitectureDocs(root)
  assert.equal(cleanRes.ok, true, JSON.stringify(cleanRes.findings))

  await put('plugins/cli/README.architecture-kit.md', '# Legacy')
  await put('packages/plugins/plugin-contracts/src/toast/ARCHITECTURE.md', '# Leaf Sprawl')
  await put(
    'packages/empty-lib/package.json',
    JSON.stringify({ name: '@demo/empty-lib', exports: './index.ts' })
  )
  await put('packages/empty-lib/index.ts', 'export const x = 1\n')
  await put(
    'apps/cli/ARCHITECTURE.md',
    [
      '# CLI',
      '',
      'ACT-189 completed; see [missing](does-not-exist.go) and artifacts/test-reports/run.json.',
      ...Array.from({ length: 205 }, (_, i) => `Detail line ${i}`)
    ].join('\n')
  )
  await put(
    'mcp-servers/onlyoffice/AGENTS.md',
    Array.from({ length: 125 }, (_, i) => `Line ${i}`).join('\n')
  )

  const failingRes = await lintArchitectureDocs(root, '.architecture-kit', {
    requirePublicPackageSummary: true
  })
  assert.equal(failingRes.ok, false)
  const ruleIds = new Set(failingRes.findings.map((f) => f.ruleId))
  assert.ok(ruleIds.has('legacy-doc-filename'))
  assert.ok(ruleIds.has('no-leaf-component-doc-sprawl'))
  assert.ok(ruleIds.has('no-changelog-sludge'))
  assert.ok(ruleIds.has('broken-doc-code-link'))
  assert.ok(ruleIds.has('architecture-doc-line-budget'))
  assert.ok(ruleIds.has('agents-doc-line-budget'))
  assert.ok(ruleIds.has('public-module-missing-summary'))

  const gateRes = await runBuiltinGateCheck(
    root,
    'architecture-docs',
    undefined,
    new AbortController().signal
  )
  assert.equal(gateRes.ok, false)
  assert.equal(gateRes.exitCode, 1)
})

test('plugin AST extraction, nearest sub-architecture context, reference suite generation, and error-correcting doc checks', async (t) => {
  const { root, put, gateConfig } = await createPolyglotRepo(t)

  // Add native plugin with catalog.ts (imported limits + helper + map + cloud connector) and session-renderer plugin
  await put(
    'plugins/memory/package.json',
    JSON.stringify({ name: '@demo/memory-plugin', description: 'Memory plugin' })
  )
  await put(
    'plugins/memory/plugin.json',
    JSON.stringify({
      id: 'memory',
      version: '1.0.0',
      providesTo: ['local'],
      placement: { locations: ['local-workspace'], preferred: 'local-workspace' },
      activation: ['onTool:tools/local/memory/write'],
      requires: ['host.storage.workspace'],
      contributions: [{ kind: 'tool', id: 'tools/local/memory/write', modelName: 'memory-write' }],
      contextProviders: [{ id: 'memory.index', kinds: ['memory'], maxOutputBytes: 16384 }]
    })
  )
  await put(
    'plugins/memory/src/limits.ts',
    'export const MEM_LIMITS = { maxBody: 65536 } as const\n'
  )
  await put(
    'plugins/memory/src/catalog.ts',
    [
      'import { MEM_LIMITS } from "./limits.js"',
      'function makeReadTool() {',
      '  return {',
      '    id: "tools/local/memory/read",',
      '    modelName: "memory-read",',
      '    version: 1,',
      '    description: "Search memory entries.",',
      '    inputSchema: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 512 } }, required: ["query"] },',
      '    risk: "low",',
      '    sideEffects: { filesystem: "read", network: false },',
      '    timeoutMs: 15000',
      '  }',
      '}',
      'export const catalog = {',
      '  tools: [',
      '    makeReadTool(),',
      '    {',
      '      id: "tools/local/memory/write",',
      '      modelName: "memory-write",',
      '      description: "Write memory topic.",',
      '      inputSchema: {',
      '        type: "object",',
      '        properties: {',
      '          action: { type: "string", enum: ["create", "delete"] },',
      '          body: { type: "string", maxLength: MEM_LIMITS.maxBody }',
      '        },',
      '        required: ["action"]',
      '      },',
      '      risk: "medium",',
      '      timeoutMs: 15000',
      '    }',
      '  ],',
      '  skills: []',
      '}'
    ].join('\n')
  )
  await put('plugins/memory/skills/memory-guide/SKILL.md', '# Memory Skill\n')

  await put(
    'plugins/session-stats/package.json',
    JSON.stringify({ name: '@demo/session-stats', description: 'Session stats renderer' })
  )
  await put(
    'plugins/session-stats/session-renderer.json',
    JSON.stringify({
      id: 'session-stats',
      version: '1.0.0',
      renderer: 'statistics.v1',
      localizations: { 'zh-CN': { name: '统计', description: '按轮次统计耗时' } }
    })
  )
  await put('plugins/session-stats/ui/contribution.ts', 'export const statsView = true\n')

  const { graph } = await collectArchitectureGraph(root, { gate: gateConfig })
  const memMod = graph.modules.find((m) => m.id === 'memory-plugin')
  assert.ok(memMod?.pluginDetails)
  assert.equal(memMod.pluginDetails.kind, 'native-plugin')
  assert.deepEqual(memMod.pluginDetails.requires, ['host.storage.workspace'])
  assert.deepEqual(memMod.pluginDetails.skills, ['plugins/memory/skills/memory-guide/SKILL.md'])
  assert.equal(memMod.pluginDetails.tools.length, 2)
  const writeTool = memMod.pluginDetails.tools.find((tl) => tl.id === 'tools/local/memory/write')
  assert.ok(writeTool)
  assert.equal(writeTool.properties.find((p) => p.name === 'body')?.constraints, 'maxLength=65536')

  const statsMod = graph.modules.find((m) => m.id === 'session-stats')
  assert.ok(statsMod?.pluginDetails)
  assert.equal(statsMod.pluginDetails.kind, 'session-renderer')
  assert.equal(statsMod.pluginDetails.sessionViews[0]?.id, 'statistics.v1')

  // Nearest sub-architecture doc resolution in resolveChangeContext
  const subCtx = await resolveChangeContext({
    root,
    paths: ['packages/agent/platform/harness/service/turn.go'],
    graph,
    gate: gateConfig
  })
  assert.equal(
    subCtx.modules[0]?.architectureDoc,
    'packages/agent/platform/harness/ARCHITECTURE.md'
  )
  assert.ok(subCtx.modules[0]?.documents.includes('packages/agent/platform/ARCHITECTURE.md'))

  // Error-correcting doc linter checks
  await put(
    'README.md',
    [
      '# Demo Repo',
      '',
      'Valid line ref: `apps/cli/main.go:1-5`, glob `apps/*`, placeholder `plugins/<name>/src/catalog.ts`, local secret `config/secrets/local.env`.',
      'Historical note: 旧路径 `apps/legacy-removed/index.ts` 已下线。',
      'Broken path claim: see `apps/cli/nonexistent-handler.go` and ticket ACT-99 in README.'
    ].join('\n')
  )

  const strictCheck = await lintArchitectureDocs(root, '.architecture-kit', {
    requireAllModuleArchitectureDocs: true,
    verifyInlineCodePaths: true,
    checkReadmeSludge: true,
    referenceDocsDir: 'docs/architecture/reference'
  })
  assert.equal(strictCheck.ok, false)
  const ruleIds = new Set(strictCheck.findings.map((f) => f.ruleId))
  assert.ok(ruleIds.has('missing-module-architecture-doc'))
  assert.ok(ruleIds.has('broken-inline-code-path'))
  assert.ok(ruleIds.has('no-changelog-sludge'))
  assert.ok(ruleIds.has('stale-reference-doc'))
  assert.equal(
    strictCheck.findings.some(
      (f) => f.ruleId === 'broken-inline-code-path' && f.message.includes('legacy-removed')
    ),
    false
  )
  assert.equal(
    strictCheck.findings.some(
      (f) => f.ruleId === 'broken-inline-code-path' && f.message.includes('main.go')
    ),
    false
  )

  // Fix missing ARCHITECTURE.md files & README errors, configure root docsPolicy, run CLI generate + gate run
  const discovered = await discoverModules(root, '.architecture-kit')
  for (const m of discovered) {
    const archRel = `${m.dir}/ARCHITECTURE.md`
    try {
      readFileSync(join(root, archRel))
    } catch {
      await put(archRel, `# ${m.id}\n\nArchitecture summary for ${m.name}.\n`)
    }
  }
  await put('README.md', '# Demo Repo\n\nEntrypoint at `apps/cli/main.go:1-5`.\n')
  await put(
    'config/quality/kit-gates.json',
    JSON.stringify({
      enabled: true,
      defaultProfile: 'local',
      checks: [
        {
          id: 'architecture-docs',
          group: 'guards',
          required: true,
          profiles: ['local'],
          kind: 'builtin',
          builtin: 'architecture-docs'
        }
      ]
    })
  )
  await put(
    'architecture-kit.config.json',
    JSON.stringify({
      schemaVersion: 1,
      storage: { root: '.architecture-kit', output: 'output' },
      gate: 'config/quality/kit-gates.json',
      docsPolicy: {
        requireAllModuleArchitectureDocs: true,
        verifyInlineCodePaths: true,
        checkReadmeSludge: true,
        referenceDocsDir: 'docs/architecture/reference'
      }
    })
  )

  const cliBin = join(process.cwd(), 'bin/architecture-kit.mjs')
  execFileSync(process.execPath, [cliBin, 'architecture', 'generate'], { cwd: root })

  const cleanCheck = await lintArchitectureDocs(root, '.architecture-kit', {
    requireAllModuleArchitectureDocs: true,
    verifyInlineCodePaths: true,
    checkReadmeSludge: true,
    referenceDocsDir: 'docs/architecture/reference'
  })
  assert.equal(cleanCheck.ok, true, JSON.stringify(cleanCheck.findings))

  // Verify gate run --only architecture-docs honors root docsPolicy and catches drift after source mutation
  execFileSync(
    process.execPath,
    [cliBin, 'gate', 'run', '--only', 'architecture-docs', '--profile', 'local'],
    { cwd: root }
  )
  await put(
    'plugins/memory/src/limits.ts',
    'export const MEM_LIMITS = { maxBody: 131072 } as const\n'
  )
  assert.throws(() =>
    execFileSync(
      process.execPath,
      [cliBin, 'gate', 'run', '--only', 'architecture-docs', '--profile', 'local'],
      { cwd: root, stdio: 'pipe' }
    )
  )
})
