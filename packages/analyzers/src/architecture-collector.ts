import { lstatSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { join, posix, sep } from 'node:path'
import {
  compareStrings,
  type ArchitectureDomain,
  type ArchitectureGraph,
  type ArchitectureModuleNode,
  type ArchitectureRelation,
  type FactSnapshot,
  type ModuleSubpath,
  type TypePage
} from '@architecture-kit/core-ir'
import type { ArchitectureCollectorPort, GateConfig, ScanEntry } from '@architecture-kit/ports'
import { runProcess } from '@architecture-kit/runtime'
import { discoverModules, toC4Identifier } from './discover.js'
import { computeReferenceSourceDigest } from './doc-linter.js'
import { collectArchitectureDocs } from './documents.js'
import { analyzeGoModule } from './go-analyzer.js'
import { analyzePluginModule } from './plugin-analyzer.js'
import { bindRulesToModule, loadRepositoryRules } from './rule-binder.js'
import { analyzeTsModule, linkTypeReferences } from './type-catalog.js'
import { collectFacts } from './workspace.js'

const DOMAIN_TITLES: Readonly<Record<string, string>> = Object.freeze({
  apps: 'Apps & Hosts',
  'packages/agent': 'Agent & Platform',
  'packages/communication': 'Communication & Contracts',
  'packages/foundation': 'Foundation',
  'packages/plugins': 'Plugin Core & SDK',
  'packages/ui': 'UI Design System',
  'packages/workbench': 'Workbench',
  'packages/client': 'Client Projections',
  'packages/computer-use': 'Computer & Browser Use',
  'packages/office': 'Office Core',
  'packages/application': 'Application Services',
  packages: 'Core Packages',
  plugins: 'First-Party Plugins',
  'mcp-servers': 'MCP Servers',
  evals: 'Evaluation Suites',
  workspace: 'Workspace'
})

export function formatDomainTitle(domainId: string): string {
  const known = DOMAIN_TITLES[domainId]
  if (known) return known
  const label = domainId.startsWith('packages/') ? domainId.slice('packages/'.length) : domainId
  return label
    .split(/[-_/]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join(' ')
}

function normalizeRemoteUrl(remote: string): { repository: string; blobSegment: string } | null {
  const httpsMatch = /^https:\/\/([^/]+)\/(.+?)\/?(?:\.git)?$/.exec(remote.trim())
  if (httpsMatch) {
    const [, host, repoPath] = httpsMatch
    if (!host || host.includes('@')) return null
    return {
      repository: `https://${host}/${repoPath}`,
      blobSegment: host.includes('gitlab') ? '/-/blob/' : '/blob/'
    }
  }
  const sshMatch = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)\/?(?:\.git)?$/.exec(remote.trim())
  if (sshMatch) {
    const [, host, repoPath] = sshMatch
    return {
      repository: `https://${host!}/${repoPath!}`,
      blobSegment: host!.includes('gitlab') ? '/-/blob/' : '/blob/'
    }
  }
  return null
}

async function inspectGitState(
  root: string,
  signal: AbortSignal
): Promise<{
  revision: string
  dirty: boolean
  remote: { repository: string; blobSegment: string } | null
}> {
  const revRes = await runProcess(root, ['git', 'rev-parse', 'HEAD'], signal).catch(() => null)
  const revision =
    revRes && revRes.exitCode === 0 && revRes.stdout.trim() ? revRes.stdout.trim() : 'uncommitted'

  const statusRes = await runProcess(root, ['git', 'status', '--porcelain'], signal).catch(
    () => null
  )
  const dirty =
    revision === 'uncommitted' || !statusRes || statusRes.exitCode !== 0
      ? true
      : statusRes.stdout.trim().length > 0

  const remoteRes = await runProcess(root, ['git', 'remote', 'get-url', 'origin'], signal).catch(
    () => null
  )
  const remote = remoteRes && remoteRes.exitCode === 0 ? normalizeRemoteUrl(remoteRes.stdout) : null

  return { revision, dirty, remote }
}

function buildSubpathsForModule(mod: ScanEntry, facts?: FactSnapshot | undefined): ModuleSubpath[] {
  if (!facts || mod.kind !== 'ts') return []
  const rows = facts.entries.filter((e) => e.package === mod.name && e.kind === 'export')
  const grouped = new Map<
    string,
    { target: string; source: string | null; conditions: Set<string> }
  >()
  for (const row of rows) {
    const condLabel = row.conditions.length > 0 ? row.conditions.join('/') : 'default'
    const key = `${row.subpath}\0${row.source ?? row.target}`
    let bucket = grouped.get(key)
    if (!bucket) {
      bucket = { target: row.target, source: row.source, conditions: new Set() }
      grouped.set(key, bucket)
    }
    bucket.conditions.add(condLabel)
  }
  return [...grouped.entries()]
    .map(([key, val]) => ({
      subpath: key.split('\0')[0]!,
      target: val.target,
      source: val.source,
      conditions: [...val.conditions].sort(compareStrings)
    }))
    .sort((a, b) => compareStrings(a.subpath, b.subpath) || compareStrings(a.target, b.target))
}

async function readManifestDescription(root: string, mod: ScanEntry): Promise<string> {
  const pkgManifest =
    mod.kind === 'ts'
      ? mod.manifest
      : mod.dir === '.'
        ? 'package.json'
        : posix.join(mod.dir, 'package.json')
  try {
    const pkg = JSON.parse(await readFile(join(root, pkgManifest), 'utf8')) as {
      description?: unknown
    }
    if (typeof pkg.description === 'string' && pkg.description.trim()) {
      return pkg.description.replace(/\s+/g, ' ').trim().slice(0, 240)
    }
  } catch {
    // Ignore
  }
  if (mod.pluginManifest) {
    try {
      const plugin = JSON.parse(await readFile(join(root, mod.pluginManifest), 'utf8')) as {
        description?: unknown
      }
      if (typeof plugin.description === 'string' && plugin.description.trim()) {
        return plugin.description.replace(/\s+/g, ' ').trim().slice(0, 240)
      }
    } catch {
      // Ignore
    }
  }
  return ''
}

function buildModelDsl(
  domains: readonly ArchitectureDomain[],
  modules: readonly ArchitectureModuleNode[],
  relations: readonly ArchitectureRelation[]
): string {
  const quote = (s: string) => JSON.stringify(s.replace(/\s+/g, ' ').trim())
  const byId = new Map(modules.map((m) => [m.id, m]))

  const lines: string[] = ['specification {', '  element component', '}', '', 'model {']

  for (const mod of modules) {
    lines.push(
      `  ${mod.c4Id} = component ${quote(mod.title)} {`,
      `    description ${quote(mod.summary || mod.name)}`,
      `  }`
    )
  }

  for (const rel of relations) {
    const fromMod = byId.get(rel.from)
    const toMod = byId.get(rel.to)
    if (!fromMod || !toMod) continue
    lines.push(`  ${fromMod.c4Id} -> ${toMod.c4Id} ${quote(rel.kinds.join(', '))}`)
  }

  lines.push('}', '', 'views {', '  view architecture {')
  for (const dom of domains) {
    const domMods = dom.moduleIds
      .map((id) => byId.get(id))
      .filter((m): m is ArchitectureModuleNode => Boolean(m))
    if (domMods.length === 0) continue
    lines.push(
      `    group ${quote(dom.title)} {`,
      `      include ${domMods.map((m) => m.c4Id).join(', ')}`,
      `    }`
    )
  }
  lines.push('  }')

  for (const mod of modules) {
    if (mod.dependsOn.length === 0 && mod.usedBy.length === 0) continue
    lines.push(`  view module_${mod.c4Id} {`, `    include ${mod.c4Id}, -> ${mod.c4Id} ->`, `  }`)
  }

  lines.push('}', '')
  return lines.join('\n')
}

export interface CollectArchitectureOptions {
  modules?: ScanEntry[] | undefined
  facts?: FactSnapshot | undefined
  gate?: GateConfig | undefined
  storageRoot?: string | undefined
  preview?: boolean | undefined
  skipTypeExtraction?: boolean | undefined
  apiModuleIds?: ReadonlySet<string> | undefined
  signal?: AbortSignal | undefined
}

export async function collectArchitectureGraph(
  root: string,
  options: CollectArchitectureOptions = {}
): Promise<{
  graph: ArchitectureGraph
  previewSources?: Map<string, string>
}> {
  root = await realpath(root)
  const signal = options.signal ?? new AbortController().signal
  const storageRoot = options.storageRoot ?? '.architecture-kit'
  const preview = Boolean(options.preview)

  const { revision, dirty, remote } = await inspectGitState(root, signal)
  const canUseRemoteBlob = !preview && !dirty && revision !== 'uncommitted' && remote !== null

  const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/')
  const sourceUrl = (file: string, line: number) =>
    preview
      ? `/sources/${enc(file)}.html#L${line}`
      : canUseRemoteBlob
        ? `${remote!.repository}${remote!.blobSegment}${revision}/${enc(file)}#L${line}`
        : `${file}#L${line}`

  const modules = options.modules ?? (await discoverModules(root, storageRoot))
  const facts = options.facts ?? (await collectFacts(root, storageRoot))
  const {
    documents,
    decisions,
    byModule: docMetaByModule
  } = await collectArchitectureDocs(root, storageRoot, modules)
  const allRules = await loadRepositoryRules(root, options.gate, documents)

  // Map package names and file paths to discovered module IDs for relation extraction
  const moduleByName = new Map<string, ScanEntry>()
  const sortedByDepth = [...modules].sort(
    (a, b) =>
      (b.dir === '.' ? 0 : b.dir.length) - (a.dir === '.' ? 0 : a.dir.length) ||
      compareStrings(a.id, b.id)
  )
  for (const mod of modules) {
    moduleByName.set(mod.name, mod)
  }

  function ownerModuleForFile(fileRel: string): ScanEntry | undefined {
    return sortedByDepth.find((m) =>
      m.dir === '.' ? true : fileRel === m.dir || fileRel.startsWith(m.dir + '/')
    )
  }

  // Edge accumulator: "from\0to" -> { kinds, sampleFile }
  const edgeMap = new Map<
    string,
    {
      from: string
      to: string
      kinds: Set<'import' | 'dependency' | 'go-require'>
      sampleFile?: string | undefined
    }
  >()
  function addEdge(
    fromId: string,
    toId: string,
    kind: 'import' | 'dependency' | 'go-require',
    sampleFile?: string
  ) {
    if (fromId === toId) return
    const key = `${fromId}\0${toId}`
    let entry = edgeMap.get(key)
    if (!entry) {
      entry = { from: fromId, to: toId, kinds: new Set(), ...(sampleFile ? { sampleFile } : {}) }
      edgeMap.set(key, entry)
    }
    entry.kinds.add(kind)
    if (!entry.sampleFile && sampleFile) entry.sampleFile = sampleFile
  }

  for (const rel of facts.relations) {
    if (rel.kind === 'declared-dependency') {
      const fromPkg = rel.from.startsWith('package:') ? rel.from.slice('package:'.length) : ''
      const toPkg = rel.to.startsWith('package:') ? rel.to.slice('package:'.length) : ''
      const fromMod = moduleByName.get(fromPkg)
      const toMod = moduleByName.get(toPkg)
      if (fromMod && toMod) addEdge(fromMod.id, toMod.id, 'dependency')
    } else if (rel.kind === 'import') {
      const fromFile = rel.from.startsWith('file:') ? rel.from.slice('file:'.length) : ''
      const fromMod = fromFile ? ownerModuleForFile(fromFile) : undefined
      let toMod: ScanEntry | undefined
      if (rel.to.startsWith('package:')) {
        toMod = moduleByName.get(rel.to.slice('package:'.length))
      } else if (rel.to.startsWith('file:')) {
        toMod = ownerModuleForFile(rel.to.slice('file:'.length))
      }
      if (fromMod && toMod) addEdge(fromMod.id, toMod.id, 'import', fromFile)
    }
  }

  const allTypePages = new Map<string, TypePage>()
  const moduleNodes: ArchitectureModuleNode[] = []

  for (const mod of modules) {
    signal.throwIfAborted()
    const docMeta = docMetaByModule.get(mod.id)
    const manifestDesc = await readManifestDescription(root, mod)
    const summary = docMeta?.summary || manifestDesc || ''
    const defaultTitle =
      mod.kind === 'ts'
        ? mod.name.startsWith('@')
          ? (mod.name.split('/')[1] ?? mod.name)
          : mod.name
        : mod.dir === '.'
          ? mod.name
          : mod.dir.split('/').slice(-2).join('/')
    const title = docMeta?.title && docMeta.title !== mod.name ? docMeta.title : defaultTitle

    const subpaths = buildSubpathsForModule(mod, facts)
    const sourceToSubpath = new Map<string, string>()
    for (const sp of subpaths) {
      if (sp.source && !sourceToSubpath.has(sp.source)) {
        sourceToSubpath.set(sp.source, sp.subpath)
      }
    }

    let apis: ArchitectureModuleNode['apis'] = []
    const typeIds: string[] = []

    if (mod.kind === 'go') {
      const goRes = await analyzeGoModule(root, mod, modules, sourceUrl)
      apis = goRes.apis
      for (const depId of goRes.goDeps) addEdge(mod.id, depId, 'go-require', mod.manifest)
    } else if (!options.skipTypeExtraction) {
      const tsRes = analyzeTsModule(root, mod, sourceUrl)
      apis = tsRes.apis.map((api) => {
        const matchedSubpath = sourceToSubpath.get(api.file)
        return matchedSubpath && !api.subpath ? { ...api, subpath: matchedSubpath } : api
      })
      for (const tp of tsRes.types) {
        typeIds.push(tp.id)
        if (!allTypePages.has(tp.id) || tp.moduleId === mod.id) {
          allTypePages.set(tp.id, tp)
        }
      }
    } else if (options.apiModuleIds?.has(mod.id)) {
      const tsRes = analyzeTsModule(root, mod, sourceUrl, { includeTypes: false })
      apis = tsRes.apis.map((api) => {
        const matchedSubpath = sourceToSubpath.get(api.file)
        return matchedSubpath && !api.subpath ? { ...api, subpath: matchedSubpath } : api
      })
    }

    const pluginDetails =
      mod.kind === 'ts' && !options.skipTypeExtraction
        ? await analyzePluginModule(root, mod)
        : undefined

    const { rules, verifyCommands } = bindRulesToModule(mod, allRules)

    moduleNodes.push({
      id: mod.id,
      c4Id: mod.c4Id,
      name: mod.name,
      title,
      kind: mod.kind,
      domain: mod.domain,
      dir: mod.dir,
      manifest: mod.manifest,
      summary,
      hasPublicExports: mod.hasPublicExports,
      subpaths,
      apis,
      typeIds: typeIds.sort(compareStrings),
      dependsOn: [],
      usedBy: [],
      rules,
      verifyCommands,
      ...(docMeta?.architectureDoc !== undefined
        ? { architectureDoc: docMeta.architectureDoc }
        : {}),
      ...(docMeta?.agentsDoc !== undefined ? { agentsDoc: docMeta.agentsDoc } : {}),
      documents: docMeta?.docs ?? [],
      sources: [...mod.sources].sort(compareStrings),
      ...(pluginDetails !== undefined ? { pluginDetails } : {})
    })
  }

  const relations: ArchitectureRelation[] = [...edgeMap.values()]
    .map((e) => ({
      from: e.from,
      to: e.to,
      kinds: [...e.kinds].sort(compareStrings),
      ...(e.sampleFile !== undefined ? { sampleFile: e.sampleFile } : {})
    }))
    .sort((a, b) => compareStrings(a.from, b.from) || compareStrings(a.to, b.to))

  const nodeById = new Map(moduleNodes.map((n) => [n.id, n]))
  for (const rel of relations) {
    nodeById.get(rel.from)?.dependsOn.push(rel.to)
    nodeById.get(rel.to)?.usedBy.push(rel.from)
  }
  for (const node of moduleNodes) {
    node.dependsOn.sort(compareStrings)
    node.usedBy.sort(compareStrings)
  }
  moduleNodes.sort((a, b) => compareStrings(a.domain, b.domain) || compareStrings(a.id, b.id))

  const domainBuckets = new Map<string, string[]>()
  for (const node of moduleNodes) {
    const list = domainBuckets.get(node.domain) ?? []
    list.push(node.id)
    domainBuckets.set(node.domain, list)
  }
  const domains: ArchitectureDomain[] = [...domainBuckets.entries()]
    .sort(([a], [b]) => compareStrings(a, b))
    .map(([domId, moduleIds]) => ({
      id: domId,
      c4Id: toC4Identifier(`domain_${domId}`),
      title: formatDomainTitle(domId),
      moduleIds: moduleIds.sort(compareStrings)
    }))

  const linkedTypes = linkTypeReferences(allTypePages)
  const modelDsl = buildModelDsl(domains, moduleNodes, relations)

  const previewSources = preview ? new Map<string, string>() : undefined
  if (previewSources) {
    const linkedFiles = new Set<string>()
    for (const m of moduleNodes) {
      for (const a of m.apis) linkedFiles.add(a.file)
    }
    for (const t of linkedTypes) linkedFiles.add(t.file)
    const docFileSet = new Set(documents.map((d) => d.file))
    for (const d of documents) {
      const regex = /!?\[[^\]]*\]\(([^)]+)\)/g
      let match: RegExpExecArray | null
      while ((match = regex.exec(d.body)) !== null) {
        let rawHref = match[1]!.trim()
        const spaceIdx = rawHref.search(/\s+["']/)
        if (spaceIdx > 0) rawHref = rawHref.slice(0, spaceIdx).trim()
        rawHref = rawHref.replace(/^<|>$/g, '')
        if (!rawHref || /^([a-z][a-z\d+.-]*:|#|\/\/)/i.test(rawHref)) continue
        const filePart = rawHref.split('#')[0]!.split('?')[0]!
        if (!filePart) continue
        let decoded = filePart
        try {
          decoded = decodeURIComponent(filePart)
        } catch {
          // Keep raw
        }
        const resolvedRel = decoded.startsWith('/')
          ? posix.normalize(decoded.slice(1))
          : posix.normalize(posix.join(posix.dirname(d.file), decoded))
        if (
          !resolvedRel ||
          resolvedRel === '.' ||
          resolvedRel === '..' ||
          resolvedRel.startsWith('../') ||
          docFileSet.has(resolvedRel)
        ) {
          continue
        }
        const absCandidate = join(root, resolvedRel)
        if (lstatSync(absCandidate, { throwIfNoEntry: false })?.isFile() === true) {
          const realCandidate = await realpath(absCandidate).catch(() => null)
          if (realCandidate && realCandidate.startsWith(root + sep)) {
            linkedFiles.add(resolvedRel)
          }
        }
      }
    }
    for (const fileRel of linkedFiles) {
      try {
        previewSources.set(fileRel, await readFile(join(root, fileRel), 'utf8'))
      } catch {
        // Ignore missing source file
      }
    }
  }

  const sourceDigest = !options.skipTypeExtraction
    ? await computeReferenceSourceDigest(root, storageRoot, modules)
    : undefined

  const graph: ArchitectureGraph = {
    schemaVersion: 2,
    mode: preview ? 'preview' : 'commit',
    revision,
    dirty,
    ...(remote ? { repository: remote.repository } : {}),
    ...(sourceDigest ? { sourceDigest } : {}),
    domains,
    modules: moduleNodes,
    relations,
    types: linkedTypes,
    documents,
    decisions,
    rules: allRules,
    modelDsl
  }

  return {
    graph,
    ...(previewSources ? { previewSources } : {})
  }
}

export const architectureCollector: ArchitectureCollectorPort = {
  collect(root, options) {
    return collectArchitectureGraph(root, options)
  }
}
