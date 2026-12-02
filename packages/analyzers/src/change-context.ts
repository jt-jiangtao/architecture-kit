import { realpath } from 'node:fs/promises'
import { isAbsolute, posix, win32 } from 'node:path'
import {
  compareStrings,
  type ArchitectureGraph,
  type ArchitectureSearchHit,
  type ArchitectureSearchKind,
  type ArchitectureSearchResult,
  type ChangeContextModule,
  type ChangeContextResult
} from '@architecture-kit/core-ir'
import type { GateConfig } from '@architecture-kit/ports'
import { collectArchitectureGraph } from './architecture-collector.js'
import { discoverModules } from './discover.js'
import { loadRepositoryRules, matchRulesForPaths } from './rule-binder.js'

export function normalizeQueryRepoPath(rawPath: string): string {
  const trimmed = rawPath.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')
  if (
    !trimmed ||
    trimmed.includes('\0') ||
    isAbsolute(trimmed) ||
    Boolean(win32.parse(trimmed).root)
  ) {
    throw new Error(`Invalid target path (expected repo-relative path): ${rawPath}`)
  }
  const normalized = posix.normalize(trimmed)
  if (normalized === '..' || normalized.startsWith('../') || normalized.split('/').includes('..')) {
    throw new Error(`Target path escapes repository root: ${rawPath}`)
  }
  return normalized
}

export async function resolveChangeContext(options: {
  root: string
  storageRoot?: string | undefined
  paths: readonly string[]
  graph?: ArchitectureGraph | undefined
  gate?: GateConfig | undefined
}): Promise<ChangeContextResult> {
  if (options.paths.length === 0) {
    throw new Error('resolveChangeContext requires one or more repo-relative paths')
  }
  const root = await realpath(options.root)
  const normalizedPaths = [...new Set(options.paths.map(normalizeQueryRepoPath))].sort(
    compareStrings
  )

  let graph = options.graph
  if (!graph) {
    const storageRoot = options.storageRoot ?? '.architecture-kit'
    const discovered = await discoverModules(root, storageRoot)
    const sortedDiscovered = [...discovered].sort(
      (a, b) =>
        (b.dir === '.' ? 0 : b.dir.length) - (a.dir === '.' ? 0 : a.dir.length) ||
        compareStrings(a.id, b.id)
    )
    const apiModuleIds = new Set<string>()
    for (const targetPath of normalizedPaths) {
      const owner = sortedDiscovered.find((m) =>
        m.dir === '.' ? true : targetPath === m.dir || targetPath.startsWith(m.dir + '/')
      )
      if (owner) apiModuleIds.add(owner.id)
    }
    const collected = await collectArchitectureGraph(root, {
      modules: discovered,
      storageRoot,
      ...(options.gate ? { gate: options.gate } : {}),
      preview: true,
      skipTypeExtraction: true,
      apiModuleIds
    })
    graph = collected.graph
  }

  // Merge graph-persisted rules with live gate rules (in case gate config changed or graph was loaded without gate)
  const liveRules = options.gate
    ? await loadRepositoryRules(root, options.gate, graph.documents)
    : []
  const ruleMap = new Map((graph.rules ?? []).map((r) => [r.id, r]))
  for (const m of graph.modules) {
    for (const r of m.rules) ruleMap.set(r.id, r)
  }
  for (const r of liveRules) ruleMap.set(r.id, r)
  for (const doc of graph.documents) {
    if (doc.kind === 'agents' && doc.file !== 'AGENTS.md') {
      const dir = posix.dirname(doc.file)
      const id = `agents:${dir}`
      if (!ruleMap.has(id)) {
        ruleMap.set(id, {
          id,
          kind: 'agents-md',
          source: doc.file,
          patterns: [`${dir}/**`],
          summary: doc.summary || doc.title,
          verifyCommand: 'pnpm exec architecture-kit architecture check'
        })
      }
    }
  }
  const allRules = [...ruleMap.values()].sort((a, b) => compareStrings(a.id, b.id))

  // Sort modules deepest-dir-first so nested packages own their subtree before ancestor packages
  const sortedModules = [...graph.modules].sort(
    (a, b) =>
      (b.dir === '.' ? 0 : b.dir.length) - (a.dir === '.' ? 0 : a.dir.length) ||
      compareStrings(a.id, b.id)
  )

  const moduleMatches = new Map<string, string[]>()
  const unmappedPaths: string[] = []

  for (const targetPath of normalizedPaths) {
    const owner = sortedModules.find((m) =>
      m.dir === '.' ? true : targetPath === m.dir || targetPath.startsWith(m.dir + '/')
    )
    if (!owner) {
      unmappedPaths.push(targetPath)
      continue
    }
    const list = moduleMatches.get(owner.id) ?? []
    list.push(targetPath)
    moduleMatches.set(owner.id, list)
  }

  const matchedModules: ChangeContextModule[] = [...moduleMatches.entries()]
    .map(([modId, paths]): ChangeContextModule => {
      const mod = graph!.modules.find((m) => m.id === modId)!
      const pathSet = new Set(paths)
      const exportedSymbols = mod.apis
        .filter((api) => pathSet.has(api.file))
        .map((api) => api.name)
        .sort(compareStrings)
      const ancestorDocs: string[] = []
      if (!mod.architectureDoc && graph!.documents.some((d) => d.file === 'ARCHITECTURE.md')) {
        ancestorDocs.push('ARCHITECTURE.md')
      }
      for (const doc of graph!.documents) {
        if (doc.kind !== 'agents') continue
        const docDir = posix.dirname(doc.file)
        if (docDir === '.' || mod.dir === docDir || mod.dir.startsWith(docDir + '/')) {
          ancestorDocs.push(doc.file)
        }
      }
      const mergedDocs = [...new Set([...mod.documents, ...ancestorDocs])]

      // Prefer the deepest matching sub-architecture doc when all matchedPaths sit inside a documented subpackage/process
      const candidateSubArchDocs = mod.documents
        .filter((d) => d.endsWith('/ARCHITECTURE.md') && d !== mod.architectureDoc)
        .sort((a, b) => b.length - a.length)
      let resolvedArchitectureDoc = mod.architectureDoc
      for (const subDoc of candidateSubArchDocs) {
        const subDir = posix.dirname(subDoc)
        if (paths.some((p) => p === subDir || p.startsWith(subDir + '/'))) {
          resolvedArchitectureDoc = subDoc
          break
        }
      }

      return {
        id: mod.id,
        name: mod.name,
        domain: mod.domain,
        dir: mod.dir,
        summary: mod.summary,
        matchedPaths: [...paths].sort(compareStrings),
        dependsOn: mod.dependsOn,
        usedBy: mod.usedBy,
        ...(resolvedArchitectureDoc !== undefined
          ? { architectureDoc: resolvedArchitectureDoc }
          : {}),
        ...(mod.agentsDoc !== undefined ? { agentsDoc: mod.agentsDoc } : {}),
        documents: mergedDocs,
        exportedSymbolsInMatchedPaths: [...new Set(exportedSymbols)]
      }
    })
    .sort((a, b) => compareStrings(a.id, b.id))

  const applicableRules = matchRulesForPaths(allRules, normalizedPaths)
  const verifySet = new Set<string>()
  for (const rule of applicableRules) verifySet.add(rule.verifyCommand)
  for (const mod of matchedModules) {
    const fullMod = graph.modules.find((m) => m.id === mod.id)
    for (const cmd of fullMod?.verifyCommands ?? []) verifySet.add(cmd)
  }

  return {
    schemaVersion: 2,
    revision: graph.revision,
    paths: normalizedPaths,
    modules: matchedModules,
    applicableRules,
    verifyCommands: [...verifySet].sort(compareStrings),
    unmappedPaths
  }
}

function scoreCandidate(
  queryLower: string,
  tokens: string[],
  primary: string,
  secondary: string,
  body: string
): number {
  const p = primary.toLowerCase()
  const s = secondary.toLowerCase()
  const b = body.toLowerCase()
  let score = 0

  if (p === queryLower || s === queryLower) score += 100
  else if (p.startsWith(queryLower) || s.startsWith(queryLower)) score += 60
  else if (p.includes(queryLower) || s.includes(queryLower)) score += 35
  else if (b.includes(queryLower)) score += 15

  for (const tok of tokens) {
    if (p === tok) score += 25
    else if (p.includes(tok)) score += 15
    else if (s.includes(tok)) score += 10
    else if (b.includes(tok)) score += 4
    else return 0 // All query tokens must match somewhere in primary/secondary/body
  }
  return score
}

export function searchArchitecture(
  graph: ArchitectureGraph,
  options: {
    query: string
    kind?: ArchitectureSearchKind | undefined
    limit?: number | undefined
  }
): ArchitectureSearchResult {
  const q = options.query.trim()
  const queryLower = q.toLowerCase()
  const tokens = queryLower.split(/\s+/).filter(Boolean)
  const filterKind = options.kind ?? 'all'
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50))

  if (!queryLower) {
    return { query: q, total: 0, hits: [] }
  }

  const scored: Array<{ score: number; hit: ArchitectureSearchHit }> = []

  if (filterKind === 'all' || filterKind === 'module') {
    for (const mod of graph.modules) {
      const score = scoreCandidate(
        queryLower,
        tokens,
        mod.id,
        mod.name,
        `${mod.title} ${mod.domain} ${mod.dir} ${mod.summary}`
      )
      if (score > 0) {
        scored.push({
          score,
          hit: {
            kind: 'module',
            id: mod.id,
            title: `${mod.title} (${mod.name})`,
            summary: mod.summary || `${mod.kind.toUpperCase()} module in ${mod.dir}`,
            moduleId: mod.id,
            file: mod.manifest,
            route: `/modules/${mod.id}/index.html`
          }
        })
      }
    }
  }

  if (filterKind === 'all' || filterKind === 'api') {
    for (const mod of graph.modules) {
      for (const api of mod.apis) {
        const score = scoreCandidate(
          queryLower,
          tokens,
          api.name,
          api.id,
          `${api.signature} ${api.summary} ${api.file}`
        )
        if (score > 0) {
          scored.push({
            score,
            hit: {
              kind: 'api',
              id: api.id,
              title: `${api.name} — ${api.signature}`,
              summary: api.summary || `Exported ${api.kind} in ${mod.name}`,
              moduleId: mod.id,
              file: api.file,
              line: api.line,
              route: `/modules/${mod.id}/index.html#api-${encodeURIComponent(api.name)}`
            }
          })
        }
      }
    }
  }

  if (filterKind === 'all' || filterKind === 'type') {
    for (const t of graph.types) {
      const fieldNames = t.fields.map((f) => f.path).join(' ')
      const score = scoreCandidate(
        queryLower,
        tokens,
        t.name,
        t.id,
        `${t.summary} ${fieldNames} ${t.file}`
      )
      if (score > 0) {
        scored.push({
          score,
          hit: {
            kind: 'type',
            id: t.id,
            title: `${t.name} (${t.kind})`,
            summary: t.summary || `${t.fields.length} field(s) in ${t.file}`,
            moduleId: t.moduleId,
            file: t.file,
            line: t.line,
            route: `${t.route}.html`
          }
        })
      }
    }
  }

  if (filterKind === 'all' || filterKind === 'doc') {
    for (const doc of graph.documents) {
      if (doc.kind === 'adr') continue
      const score = scoreCandidate(
        queryLower,
        tokens,
        doc.title,
        doc.file,
        `${doc.headings.join(' ')} ${doc.summary}`
      )
      if (score > 0) {
        scored.push({
          score,
          hit: {
            kind: 'doc',
            id: doc.file,
            title: doc.title,
            summary: doc.summary || `${doc.kind} (${doc.lineCount} lines)`,
            ...(doc.moduleId ? { moduleId: doc.moduleId } : {}),
            file: doc.file,
            route: `${doc.route}.html`
          }
        })
      }
    }
  }

  if (filterKind === 'all' || filterKind === 'adr') {
    for (const adr of graph.decisions) {
      const score = scoreCandidate(
        queryLower,
        tokens,
        adr.id,
        adr.title,
        `${adr.status} ${adr.summary} ${adr.body}`
      )
      if (score > 0) {
        scored.push({
          score,
          hit: {
            kind: 'adr',
            id: adr.id,
            title: `${adr.id}: ${adr.title} [${adr.status}]`,
            summary: adr.summary,
            file: adr.file,
            route: `${adr.route}.html`
          }
        })
      }
    }
  }

  if (filterKind === 'all' || filterKind === 'rule') {
    const seenRules = new Map<string, (typeof graph.modules)[number]['rules'][number]>()
    for (const r of graph.rules ?? []) seenRules.set(r.id, r)
    for (const mod of graph.modules) {
      for (const r of mod.rules) seenRules.set(r.id, r)
    }
    for (const rule of seenRules.values()) {
      const score = scoreCandidate(
        queryLower,
        tokens,
        rule.id,
        rule.source,
        `${rule.summary} ${rule.patterns.join(' ')}`
      )
      if (score > 0) {
        scored.push({
          score,
          hit: {
            kind: 'rule',
            id: rule.id,
            title: `${rule.id} (${rule.kind})`,
            summary: rule.summary,
            file: rule.source
          }
        })
      }
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      compareStrings(a.hit.kind, b.hit.kind) ||
      compareStrings(a.hit.id, b.hit.id)
  )

  return {
    query: q,
    total: scored.length,
    hits: scored.slice(0, limit).map((item) => item.hit)
  }
}
