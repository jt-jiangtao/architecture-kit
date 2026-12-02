import { relative, sep } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import * as z from 'zod/v4'
import type { ArchitectureGraph } from '@architecture-kit/core-ir'
import type { GateConfig, ResolvedConfig } from '@architecture-kit/ports'
import { resolveChangeContext, searchArchitecture } from '@architecture-kit/analyzers'
import { current, readGraph } from '@architecture-kit/runtime'

function normalizeLookupId(raw: string): string {
  return raw.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')
}

export async function serveMcp(
  config: Pick<ResolvedConfig, 'root' | 'storage'> & { gate?: GateConfig | undefined },
  signal: AbortSignal,
  kitVersion = '0.0.0'
) {
  const server = new McpServer({
    name: 'architecture-kit',
    version: kitVersion
  })

  let cached:
    | {
        version: string
        snapshot: Awaited<ReturnType<typeof current>>
        graph: ArchitectureGraph
      }
    | undefined

  async function loadGraph() {
    const currentSnap = await current(config)
    if (cached && cached.version === currentSnap.version) return cached
    const { snapshot, graph } = await readGraph(config)
    cached = { version: snapshot.version, snapshot, graph }
    return cached
  }

  function ok(
    snapshot: Awaited<ReturnType<typeof current>>,
    graph: ArchitectureGraph,
    value: unknown,
    includeSite = false
  ) {
    const result = {
      version: snapshot.version,
      revision: graph.revision,
      ...(includeSite
        ? { mode: graph.mode, site: relative(config.root, snapshot.site).split(sep).join('/') }
        : {}),
      value
    }
    return {
      structuredContent: result,
      content: [{ type: 'text' as const, text: JSON.stringify(result) }]
    }
  }

  function err(message: string) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: message }]
    }
  }

  server.registerTool(
    'get_change_context',
    {
      description:
        'Resolve owning modules, downstream consumers, applicable architecture/layer guardrails, scoped docs, and verification commands for one or more repo-relative file paths before editing.',
      inputSchema: { paths: z.array(z.string().min(1)).min(1) },
      annotations: { readOnlyHint: true }
    },
    async ({ paths }) => {
      try {
        const { snapshot, graph } = await loadGraph()
        const ctx = await resolveChangeContext({
          root: config.root,
          storageRoot: config.storage.root,
          paths,
          graph,
          ...(config.gate ? { gate: config.gate } : {})
        })
        return ok(snapshot, graph, ctx, true)
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
  )

  server.registerTool(
    'search_architecture',
    {
      description:
        'Search modules, public APIs, types, architecture docs, ADRs, and guardrail rules by keyword.',
      inputSchema: {
        query: z.string().min(1),
        kind: z.enum(['all', 'module', 'api', 'type', 'doc', 'adr', 'rule']).optional(),
        limit: z.number().int().min(1).max(50).optional()
      },
      annotations: { readOnlyHint: true }
    },
    async ({ query, kind, limit }) => {
      try {
        const { snapshot, graph } = await loadGraph()
        return ok(
          snapshot,
          graph,
          searchArchitecture(graph, {
            query,
            ...(kind !== undefined ? { kind } : {}),
            ...(limit !== undefined ? { limit } : {})
          })
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
  )

  server.registerTool(
    'list_modules',
    {
      description: 'List discovered modules grouped by architectural domain.',
      inputSchema: { domain: z.string().optional() },
      annotations: { readOnlyHint: true }
    },
    async ({ domain }) => {
      try {
        const { snapshot, graph } = await loadGraph()
        const items = graph.modules
          .filter((m) => !domain || m.domain === domain)
          .map((m) => ({
            id: m.id,
            name: m.name,
            title: m.title,
            kind: m.kind,
            domain: m.domain,
            dir: m.dir,
            summary: m.summary,
            apiCount: m.apis.length,
            typeCount: m.typeIds.length,
            usedByCount: m.usedBy.length,
            ...(m.architectureDoc ? { architectureDoc: m.architectureDoc } : {}),
            route: `/modules/${m.id}/index.html`,
            agentCard: `agent/modules/${m.id}.md`
          }))
        return ok(snapshot, graph, items)
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
  )

  server.registerTool(
    'get_module',
    {
      description:
        'Read a module (its APIs, subpaths, upstream/downstream relations, guardrails, and verification commands) by module ID, package/Go module name, or directory.',
      inputSchema: { id: z.string().min(1) },
      annotations: { readOnlyHint: true }
    },
    async ({ id }) => {
      try {
        const { snapshot, graph } = await loadGraph()
        const clean = normalizeLookupId(id)
        const found = graph.modules.find(
          (m) => m.id === clean || m.name === clean || m.dir === clean
        )
        if (!found) return err(`No match for module: ${id}`)
        const relations = graph.relations.filter((r) => r.from === found.id || r.to === found.id)
        return ok(
          snapshot,
          graph,
          {
            module: found,
            relations,
            documentation: `/modules/${found.id}/index.html`,
            agentCard: `agent/modules/${found.id}.md`
          },
          true
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
  )

  server.registerTool(
    'read_doc',
    {
      description:
        'Read an ARCHITECTURE.md, AGENTS.md, system guide, or ADR by repository path, ADR ID, or module ID/name.',
      inputSchema: { id: z.string().min(1) },
      annotations: { readOnlyHint: true }
    },
    async ({ id }) => {
      try {
        const { snapshot, graph } = await loadGraph()
        const clean = normalizeLookupId(id)
        const mod = graph.modules.find((m) => m.id === clean || m.name === clean || m.dir === clean)
        const doc =
          graph.documents.find(
            (d) =>
              d.file === clean ||
              d.id === clean ||
              d.file === `${clean}/ARCHITECTURE.md` ||
              d.file === `${clean}/AGENTS.md` ||
              (mod?.architectureDoc && d.file === mod.architectureDoc)
          ) ?? graph.decisions.find((adr) => adr.id === clean)
        if (doc) return ok(snapshot, graph, doc)
        if (mod) return err(`Module ${mod.id} has no ARCHITECTURE.md`)
        return err(`No documentation match for: ${id}`)
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
  )

  server.registerTool(
    'lookup_symbol',
    {
      description:
        'Look up an exported TS or Go symbol by name, package#name, or moduleId#name; optionally filter by source file.',
      inputSchema: { id: z.string().min(1), file: z.string().optional() },
      annotations: { readOnlyHint: true }
    },
    async ({ id, file }) => {
      try {
        const { snapshot, graph } = await loadGraph()
        const normalizedFile = file !== undefined ? normalizeLookupId(file) : undefined
        const matches: Array<{
          api: ArchitectureGraph['modules'][number]['apis'][number]
          module: Pick<
            ArchitectureGraph['modules'][number],
            'id' | 'name' | 'dir' | 'summary' | 'rules' | 'verifyCommands'
          >
        }> = []

        for (const m of graph.modules) {
          for (const api of m.apis) {
            const idMatch =
              api.id === id ||
              api.name === id ||
              `${m.id}#${api.name}` === id ||
              `${m.name}#${api.name}` === id
            if (idMatch && (!normalizedFile || api.file === normalizedFile)) {
              matches.push({
                api,
                module: {
                  id: m.id,
                  name: m.name,
                  dir: m.dir,
                  summary: m.summary,
                  rules: m.rules,
                  verifyCommands: m.verifyCommands
                }
              })
            }
          }
        }
        if (matches.length === 0) return err(`No match for symbol: ${id}`)
        if (matches.length > 1) {
          return err(`Ambiguous symbol: ${matches.map((m) => m.api.id).join(', ')}`)
        }
        return ok(snapshot, graph, matches[0], true)
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
  )

  server.registerTool(
    'lookup_type',
    {
      description:
        'Look up an exported TypeScript type or nested field, e.g. PluginCapability.mode.',
      inputSchema: { id: z.string().min(1), field: z.string().optional() },
      annotations: { readOnlyHint: true }
    },
    async ({ id, field }) => {
      try {
        const { snapshot, graph } = await loadGraph()
        const exact = graph.types.find((t) => t.id === id)
        const [short, ...parts] = id.split('.')
        const matches = exact ? [exact] : graph.types.filter((t) => t.name === short)
        if (matches.length > 1) {
          return err(`Ambiguous type: ${matches.map((t) => t.id).join(', ')}`)
        }
        const tp = matches[0]
        const fieldPath = field ?? parts.join('.')
        const foundField = tp?.fields.find((item) => item.path === fieldPath)
        const value =
          tp &&
          (fieldPath
            ? foundField && {
                ...foundField,
                owner: tp.id,
                moduleId: tp.moduleId,
                file: tp.file,
                line: tp.line,
                href: `${tp.route}.html#${encodeURIComponent('field-' + foundField.path)}`
              }
            : tp)
        if (!value) return err(`No match for type: ${id}`)
        return ok(snapshot, graph, value)
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
  )

  const transport = new StdioServerTransport()
  const done = new Promise<void>((resolveDone) => {
    server.server.onclose = resolveDone
    process.stdin.once('end', () => void server.close())
    signal.addEventListener('abort', () => void server.close(), { once: true })
  })
  await server.connect(transport)
  await done
}
