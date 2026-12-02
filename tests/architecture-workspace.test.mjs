import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { current, markCurrent } from '@architecture-kit/runtime'
import { initDocs } from '@architecture-kit/dev-server'

test('workspace initDocs preserves handwritten README unless force is set and current resolves only complete rounds', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'architecture-entry-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'packages/sdk'), { recursive: true })
  await writeFile(join(root, 'packages/sdk/ARCHITECTURE.md'), '# SDK\n\nCore contract.\n')

  const config = {
    schemaVersion: 1,
    root,
    inputPaths: [],
    storage: { root: '.records', output: 'out' },
    flows: {
      architecture: {
        enabled: true,
        outputs: ['module-index', 'source-index'],
        docsPolicy: {
          maxArchitectureLines: 200,
          maxLayer2AgentsLines: 120,
          maxRootAgentsLines: 250,
          forbidPatterns: [],
          requirePublicPackageSummary: false
        },
        modules: [
          {
            id: 'sdk',
            c4Id: 'sdk',
            name: '@demo/sdk',
            kind: 'ts',
            domain: 'packages',
            dir: 'packages/sdk',
            manifest: 'packages/sdk/package.json',
            entry: 'packages/sdk/src/index.ts',
            entries: ['packages/sdk/src/index.ts'],
            tsconfig: 'tsconfig.json',
            hasPublicExports: true,
            documents: ['packages/sdk/ARCHITECTURE.md'],
            sources: ['packages/sdk/src/index.ts']
          }
        ]
      }
    }
  }
  const file = join(root, 'config.json')
  await initDocs(config, file)
  const entry = join(root, 'docs/architecture/README.md')
  const generated = await readFile(entry, 'utf8')
  assert.match(generated, /architecture mcp/)
  assert.match(generated, /architecture context/)
  assert.match(generated, /@demo\/sdk/)

  await writeFile(entry, 'team notes')
  await initDocs(config, file)
  assert.equal(await readFile(entry, 'utf8'), 'team notes')

  await initDocs(config, file, { force: true })
  assert.match(await readFile(entry, 'utf8'), /@demo\/sdk/)

  const base = join(root, '.records/architecture')
  const round = { runId: 'test', roundId: '001-generate' }
  const dir = join(base, 'test/001-generate')
  await mkdir(join(dir, 'out/site'), { recursive: true })
  await writeFile(join(dir, 'run.json'), '{"status":"complete"}')
  await markCurrent(config, round)
  assert.equal((await current(config)).version, 'test/001-generate')
  await writeFile(join(dir, 'run.json'), '{"status":"incomplete"}')
  await assert.rejects(current(config), /Incomplete/)
  await writeFile(join(base, 'current.json'), '{"runId":"../bad","roundId":"001-generate"}')
  await assert.rejects(current(config), /Invalid/)
})

test('two stdio MCP clients follow published v2 rounds and serve all 7 architecture tools', async (t) => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const root = await realpath(await mkdtemp(join(tmpdir(), 'architecture-mcp-v2-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const config = { root, storage: { root: '.records', output: 'out' } }
  await writeFile(
    join(root, 'architecture-kit.config.json'),
    JSON.stringify({
      schemaVersion: 1,
      storage: config.storage,
      profile: 'action-driver'
    })
  )

  const clients = await Promise.all(
    [1, 2].map(async (n) => {
      const client = new Client({ name: 'test-' + n, version: '1' })
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [
          new URL('../bin/architecture-kit.mjs', import.meta.url).pathname,
          'architecture',
          'mcp'
        ],
        cwd: root
      })
      await client.connect(transport)
      t.after(() => client.close())
      return client
    })
  )

  const makeGraph = (rev) => ({
    schemaVersion: 2,
    mode: 'commit',
    revision: rev,
    dirty: false,
    domains: [
      { id: 'packages', c4Id: 'domain_packages', title: 'Packages', moduleIds: ['pkg-a', 'pkg-b'] }
    ],
    modules: [
      {
        id: 'pkg-a',
        c4Id: 'pkg_a',
        name: '@demo/pkg-a',
        title: 'Package A',
        kind: 'ts',
        domain: 'packages',
        dir: 'packages/pkg-a',
        manifest: 'packages/pkg-a/package.json',
        summary: 'Core contracts',
        hasPublicExports: true,
        subpaths: [],
        apis: [
          {
            id: '@demo/pkg-a#dup',
            name: 'dup',
            kind: 'function',
            signature: 'function dup(): void',
            summary: 'Duplicate test export',
            file: 'packages/pkg-a/src/a.ts',
            line: 1,
            sourceUrl: 'packages/pkg-a/src/a.ts#L1'
          }
        ],
        typeIds: ['packages/pkg-a/src/a.ts#ModelRequest'],
        dependsOn: [],
        usedBy: ['pkg-b'],
        rules: [
          {
            id: 'architecture/contracts-pure',
            kind: 'layer',
            source: 'config/quality/layers.mjs',
            patterns: ['packages/pkg-a/**/*.ts'],
            summary: 'Contracts must remain UI-free.',
            verifyCommand: 'pnpm exec architecture-kit gate run --only layers'
          }
        ],
        verifyCommands: ['pnpm exec architecture-kit gate run --only layers'],
        architectureDoc: 'packages/pkg-a/ARCHITECTURE.md',
        documents: ['packages/pkg-a/ARCHITECTURE.md']
      },
      {
        id: 'pkg-b',
        c4Id: 'pkg_b',
        name: '@demo/pkg-b',
        title: 'Package B',
        kind: 'ts',
        domain: 'packages',
        dir: 'packages/pkg-b',
        manifest: 'packages/pkg-b/package.json',
        summary: 'Consumer feature',
        hasPublicExports: true,
        subpaths: [],
        apis: [
          {
            id: '@demo/pkg-b#dup',
            name: 'dup',
            kind: 'function',
            signature: 'function dup(): void',
            summary: 'Second duplicate',
            file: 'packages/pkg-b/src/b.ts',
            line: 1,
            sourceUrl: 'packages/pkg-b/src/b.ts#L1'
          }
        ],
        typeIds: [],
        dependsOn: ['pkg-a'],
        usedBy: [],
        rules: [],
        verifyCommands: [],
        documents: []
      }
    ],
    relations: [{ from: 'pkg-b', to: 'pkg-a', kinds: ['import'] }],
    types: [
      {
        id: 'packages/pkg-a/src/a.ts#ModelRequest',
        moduleId: 'pkg-a',
        name: 'ModelRequest',
        summary: 'Request payload',
        file: 'packages/pkg-a/src/a.ts',
        line: 3,
        character: 0,
        kind: 'InterfaceDeclaration',
        group: '',
        route: '/types/pkg-a/ModelRequest',
        fields: [
          {
            path: 'parameters.intensity',
            optional: true,
            text: '"low" | "high"',
            values: ['"low"', '"high"'],
            links: []
          }
        ],
        referencedBy: []
      }
    ],
    documents: [
      {
        id: 'doc:packages/pkg-a/ARCHITECTURE.md',
        moduleId: 'pkg-a',
        kind: 'architecture',
        file: 'packages/pkg-a/ARCHITECTURE.md',
        route: '/docs/packages/pkg-a/ARCHITECTURE',
        title: 'Package A Architecture',
        summary: 'Core contracts',
        lineCount: 3,
        headings: [],
        body: '# Package A Architecture\n\nCore contracts.\n'
      }
    ],
    decisions: [
      {
        id: '0001-contracts',
        title: 'Pure Contracts',
        status: 'accepted',
        file: 'docs/adr/0001-contracts.md',
        route: '/adr/0001-contracts',
        summary: 'Keep contracts free of host deps.',
        body: '# Pure Contracts\n'
      }
    ],
    rules: [
      {
        id: 'architecture/presentation-pure',
        kind: 'eslint-layer',
        source: 'config/quality/layers.mjs',
        patterns: ['packages/**/presentation/**/*.{ts,tsx}'],
        summary: 'Presentation components must stay pure.',
        verifyCommand: 'pnpm lint'
      }
    ],
    modelDsl: 'specification { element component }\n'
  })

  for (const roundId of ['001-generate', '002-generate']) {
    const dir = join(root, '.records/architecture/shared', roundId)
    const site = join(dir, 'out/site')
    await mkdir(site, { recursive: true })
    await writeFile(join(dir, 'run.json'), '{"status":"complete"}')
    await writeFile(join(site, 'architecture.graph.json'), JSON.stringify(makeGraph(roundId)))
    await markCurrent(config, { runId: 'shared', roundId })

    for (const client of clients) {
      const ctx = await client.callTool({
        name: 'get_change_context',
        arguments: { paths: ['packages/pkg-a/src/new-contract.ts'] }
      })
      assert.equal(ctx.structuredContent.version, 'shared/' + roundId)
      assert.equal(ctx.structuredContent.value.modules[0].id, 'pkg-a')
      assert.deepEqual(ctx.structuredContent.value.modules[0].usedBy, ['pkg-b'])
      assert.equal(ctx.structuredContent.value.applicableRules[0].id, 'architecture/contracts-pure')
    }
  }

  const client = clients[0]
  const toolList = await client.listTools()
  assert.deepEqual(toolList.tools.map((t) => t.name).sort(), [
    'get_change_context',
    'get_module',
    'list_modules',
    'lookup_symbol',
    'lookup_type',
    'read_doc',
    'search_architecture'
  ])

  const ambig = await client.callTool({ name: 'lookup_symbol', arguments: { id: 'dup' } })
  assert.equal(ambig.isError, true)
  assert.match(ambig.content[0].text, /Ambiguous symbol/)

  const exactSym = await client.callTool({ name: 'lookup_symbol', arguments: { id: 'pkg-a#dup' } })
  assert.equal(exactSym.isError, undefined)
  assert.equal(exactSym.structuredContent.value.module.id, 'pkg-a')

  const typeField = await client.callTool({
    name: 'lookup_type',
    arguments: { id: 'ModelRequest.parameters.intensity' }
  })
  assert.equal(typeField.isError, undefined)
  assert.deepEqual(typeField.structuredContent.value.values, ['"low"', '"high"'])

  const docRes = await client.callTool({ name: 'read_doc', arguments: { id: 'pkg-a' } })
  assert.equal(docRes.structuredContent.value.title, 'Package A Architecture')

  const missingModDoc = await client.callTool({ name: 'read_doc', arguments: { id: 'pkg-b' } })
  assert.equal(missingModDoc.isError, true)
  assert.match(missingModDoc.content[0].text, /has no ARCHITECTURE\.md/)

  const plannedSubdirCtx = await client.callTool({
    name: 'get_change_context',
    arguments: { paths: ['packages/pkg-b/src/presentation/View.tsx'] }
  })
  assert.ok(
    plannedSubdirCtx.structuredContent.value.applicableRules.some(
      (r) => r.id === 'architecture/presentation-pure'
    )
  )

  const modRes = await client.callTool({ name: 'get_module', arguments: { id: '@demo/pkg-a' } })
  assert.equal(modRes.structuredContent.value.relations.length, 1)

  const searchRes = await client.callTool({
    name: 'search_architecture',
    arguments: { query: 'Pure Contracts', kind: 'adr' }
  })
  assert.equal(searchRes.structuredContent.value.hits[0].id, '0001-contracts')
})
