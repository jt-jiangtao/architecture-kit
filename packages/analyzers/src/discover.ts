import { lstatSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, posix } from 'node:path'
import { parse } from 'yaml'
import { compareStrings } from '@architecture-kit/core-ir'
import type { ScanEntry } from '@architecture-kit/ports'
import { compilerOutputs, inputPaths, visitExports } from './workspace.js'

const tsSourcePattern = /\.[cm]?tsx?$/
const extraModuleJsPattern = /\.[cm]js$/
const goSourcePattern = /\.go$/
const hiddenSegmentPattern = /^\.(?:agents|claude|codex|serena|superpowers|github|git|local|cache)$/

function isNonGeneratedModuleScript(relPath: string): boolean {
  if (!extraModuleJsPattern.test(relPath)) return false
  if (/\.(?:test|spec)\.[cm]js$/.test(relPath) || /\.generated\./.test(relPath)) return false
  return !/(?:^|\/)(?:dist(?:-[\w-]+)?|out|build|\.build|vendor|node_modules|patches)\//.test(
    relPath
  )
}

const LIKEC4_RESERVED = new Set([
  'specification',
  'model',
  'views',
  'view',
  'element',
  'component',
  'include',
  'exclude',
  'style',
  'extend',
  'dynamic',
  'deployment',
  'global',
  'group',
  'relationship',
  'tag'
])

function isHiddenToolingPath(relPath: string): boolean {
  return relPath.split('/').some((seg) => hiddenSegmentPattern.test(seg))
}

function parseWorkspaceFilters(workspace: { packages?: unknown } | null): {
  hasWorkspace: boolean
  isIncluded: (dir: string) => boolean
  isExcluded: (dir: string) => boolean
} {
  if (!workspace) {
    return {
      hasWorkspace: false,
      isIncluded: () => true,
      isExcluded: () => false
    }
  }
  const selectors: unknown = workspace.packages ?? ['**']
  if (!Array.isArray(selectors) || selectors.some((key) => typeof key !== 'string')) {
    throw new Error('Invalid pnpm workspace packages')
  }
  const patterns = (selectors as string[]).map((key) =>
    key.replace(/^(!?)\.\//, '$1').replace(/\/$/, '')
  )
  const included = patterns.filter((key) => !key.startsWith('!'))
  const excluded = patterns.filter((key) => key.startsWith('!')).map((key) => key.slice(1))
  return {
    hasWorkspace: true,
    isIncluded: (dir: string) => included.some((p) => posix.matchesGlob(dir, p)),
    isExcluded: (dir: string) => excluded.some((p) => posix.matchesGlob(dir, p))
  }
}

export function classifyModuleDomain(dir: string): string {
  if (dir === '.' || !dir) return 'workspace'
  const parts = dir.split('/').filter(Boolean)
  if (parts[0] === 'packages' && parts.length >= 3) {
    return `packages/${parts[1]!}`
  }
  return parts[0]!
}

function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!cleaned) return 'module'
  return /^[a-z]/.test(cleaned) ? cleaned : `m-${cleaned}`
}

export function toC4Identifier(slug: string): string {
  const raw =
    slug
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'module'
  const validStart = /^[a-z_]/.test(raw) ? raw : `m_${raw}`
  return LIKEC4_RESERVED.has(validStart) ? `m_${validStart}` : validStart
}

function baseSlugForModule(name: string, kind: 'ts' | 'go', dir: string): string {
  if (kind === 'ts') {
    const unscoped = name.startsWith('@') ? (name.split('/')[1] ?? name) : name
    return sanitizeSlug(unscoped)
  }
  const parts = dir === '.' ? name.split('/') : dir.split('/')
  if (parts[0] === 'packages' && parts.length >= 3) {
    return sanitizeSlug(`${parts[1]!}-${parts.slice(2).join('-')}`)
  }
  return sanitizeSlug(parts.at(-1) ?? name)
}

function exportPattern(value: string) {
  const parts = value.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(
    '^' +
      parts
        .map((part, i) => part + (i === parts.length - 1 ? '' : i === 0 ? '(.*)' : '\\1'))
        .join('') +
      '$'
  )
}

function exportOwner(keys: string[], request: string) {
  if (keys.includes(request)) return request
  return keys
    .filter((key) => key.includes('*') && exportPattern(key).test(request))
    .sort((a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length)[0]
}

function fallbackBuildOutputToSource(
  dir: string,
  targetRelToPkg: string,
  sourcesSet: Set<string>
): string | undefined {
  const match = /^\.\/(?:dist(?:-[\w-]+)?|build|out)\/(.+)\.(?:d\.[cm]?ts|[cm]?js)$/.exec(
    targetRelToPkg
  )
  if (!match) return undefined
  const stem = match[1]!
  for (const prefix of ['src/', '']) {
    for (const ext of ['.ts', '.tsx', '.mts', '.cts']) {
      const candidate = posix.join(dir, `${prefix}${stem}${ext}`)
      if (sourcesSet.has(candidate)) return candidate
    }
  }
  return undefined
}

function parseGoModuleName(content: string, fallbackDir: string): string {
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('//')) continue
    const match = /^module\s+(\S+)/.exec(trimmed)
    if (match) return match[1]!.replace(/^["']|["']$/g, '')
  }
  return fallbackDir
}

interface RawDiscoveredModule {
  baseSlug: string
  name: string
  kind: 'ts' | 'go'
  domain: string
  dir: string
  manifest: string
  entry: string
  entries: string[]
  tsconfig: string
  hasPublicExports: boolean
  pluginManifest?: string | undefined
  documents: string[]
  sources: string[]
}

function assignUniqueIds(rawModules: RawDiscoveredModule[]): ScanEntry[] {
  const sorted = [...rawModules].sort((a, b) => compareStrings(a.manifest, b.manifest))
  const counts = new Map<string, number>()
  for (const m of sorted) {
    counts.set(m.baseSlug, (counts.get(m.baseSlug) ?? 0) + 1)
  }

  const used = new Set<string>()
  return sorted.map((m) => {
    let candidate = m.baseSlug
    if ((counts.get(m.baseSlug) ?? 0) > 1 || used.has(candidate)) {
      const domainPrefix = sanitizeSlug(m.domain)
      candidate = candidate.startsWith(`${domainPrefix}-`)
        ? `${candidate}-${m.kind}`
        : `${domainPrefix}-${candidate}`
    }
    if (used.has(candidate)) {
      candidate = `${candidate}-${m.kind}`
    }
    let suffix = 2
    let finalId = candidate
    while (used.has(finalId)) {
      finalId = `${candidate}-${suffix}`
      suffix += 1
    }
    used.add(finalId)
    return {
      id: finalId,
      c4Id: toC4Identifier(finalId),
      name: m.name,
      kind: m.kind,
      domain: m.domain,
      dir: m.dir,
      manifest: m.manifest,
      entry: m.entry,
      entries: m.entries,
      tsconfig: m.tsconfig,
      hasPublicExports: m.hasPublicExports,
      ...(m.pluginManifest !== undefined ? { pluginManifest: m.pluginManifest } : {}),
      documents: m.documents,
      sources: m.sources
    }
  })
}

export async function discoverModules(
  root: string,
  storage: string,
  input: (p: string, label: string) => Promise<string> = async (p) => p
): Promise<ScanEntry[]> {
  root = await realpath(root)
  const workspaceFile = 'pnpm-workspace.yaml'
  const hasWorkspaceYaml =
    (await stat(join(root, workspaceFile)).catch(() => null))?.isFile() === true
  const workspaceRaw = hasWorkspaceYaml
    ? parse(await readFile(join(root, await input(workspaceFile, 'workspace')), 'utf8'))
    : null
  const { hasWorkspace, isIncluded, isExcluded } = parseWorkspaceFilters(workspaceRaw)

  const allFiles = await inputPaths(root, storage)
  const files = allFiles.filter(
    (f) =>
      !isHiddenToolingPath(f) &&
      lstatSync(join(root, f), { throwIfNoEntry: false })?.isFile() === true
  )
  const available = new Set(files)

  const tsManifestDirs = new Set(
    files.filter((f) => basename(f) === 'package.json').map((f) => dirname(f))
  )
  const goManifestDirs = new Set(
    files.filter((f) => basename(f) === 'go.mod').map((f) => dirname(f))
  )
  const allBoundaryDirs = new Set([...tsManifestDirs, ...goManifestDirs])

  const buckets = new Map<
    string,
    {
      hasTsManifest: boolean
      hasGoManifest: boolean
      documents: string[]
      tsSources: string[]
      extraJsSources: string[]
      goSources: string[]
    }
  >()
  for (const dir of allBoundaryDirs) {
    buckets.set(dir, {
      hasTsManifest: tsManifestDirs.has(dir),
      hasGoManifest: goManifestDirs.has(dir),
      documents: [],
      tsSources: [],
      extraJsSources: [],
      goSources: []
    })
  }

  for (const file of files) {
    const base = basename(file)
    const isDoc = base === 'ARCHITECTURE.md' || base === 'AGENTS.md'
    const isTsSource =
      tsSourcePattern.test(file) &&
      !/\.(?:test|spec)\.[cm]?tsx?$/.test(file) &&
      !/(?:^|\/)(?:dist(?:-[\w-]+)?|out|build|\.build|vendor|node_modules)\//.test(file)
    const isExtraJs = isNonGeneratedModuleScript(file)
    const isGoSource = goSourcePattern.test(file) && !file.endsWith('_test.go')
    if (!isDoc && !isTsSource && !isExtraJs && !isGoSource) continue
    if (file.startsWith('docs/architecture/') || file.startsWith('docs/adr/')) continue

    const disk = join(root, file)
    if ((await realpath(disk).catch(() => null)) !== disk) continue

    let dir = dirname(file)
    while (!allBoundaryDirs.has(dir) && dir !== '.') {
      dir = dirname(dir)
    }
    const bucket = buckets.get(dir)
    if (!bucket) continue
    if (isDoc) {
      if (dir === '.' && base === 'AGENTS.md' && allBoundaryDirs.size > 1) continue
      bucket.documents.push(file)
    } else if (isTsSource) {
      bucket.tsSources.push(file)
    } else if (isExtraJs) {
      bucket.extraJsSources.push(file)
    } else if (isGoSource) {
      bucket.goSources.push(file)
    }
  }

  const nonRootCount = [...allBoundaryDirs].filter((d) => d !== '.' && !isExcluded(d)).length

  // Roll ineligible nested sub-packages (e.g. plugins/image-export/renderer) up into their nearest eligible parent module
  const isDirEligibleModule = (dir: string): boolean => {
    if (isExcluded(dir)) return false
    const b = buckets.get(dir)
    if (!b) return false
    const isGo = b.hasGoManifest && (!b.hasTsManifest || b.tsSources.length === 0)
    if (isGo) return b.goSources.length > 0 || b.documents.length > 0
    if (dir === '.') return !hasWorkspace || nonRootCount === 0
    const isStandaloneMcp = dir.startsWith('mcp-servers/')
    return !hasWorkspace || isIncluded(dir) || isStandaloneMcp || b.documents.length > 0
  }

  const sortedByDepthDesc = [...allBoundaryDirs].sort(
    (a, b) => b.split('/').length - a.split('/').length || compareStrings(a, b)
  )
  for (const dir of sortedByDepthDesc) {
    if (dir === '.' || isExcluded(dir) || isDirEligibleModule(dir)) continue
    const childBucket = buckets.get(dir)
    if (!childBucket) continue
    let parent = dirname(dir)
    while (parent !== '.' && (!allBoundaryDirs.has(parent) || !isDirEligibleModule(parent))) {
      parent = dirname(parent)
    }
    if (parent !== '.' && allBoundaryDirs.has(parent) && isDirEligibleModule(parent)) {
      const parentBucket = buckets.get(parent)!
      parentBucket.documents.push(...childBucket.documents)
      parentBucket.tsSources.push(...childBucket.tsSources)
      parentBucket.extraJsSources.push(...childBucket.extraJsSources)
      parentBucket.goSources.push(...childBucket.goSources)
    }
  }

  const rawModules: RawDiscoveredModule[] = []

  for (const dir of [...allBoundaryDirs].sort(compareStrings)) {
    if (isExcluded(dir)) continue
    const bucket = buckets.get(dir)!
    const isGoModule =
      bucket.hasGoManifest && (!bucket.hasTsManifest || bucket.tsSources.length === 0)

    if (isGoModule) {
      if (bucket.goSources.length === 0 && bucket.documents.length === 0) continue
      const manifestRel = dir === '.' ? 'go.mod' : posix.join(dir, 'go.mod')
      const manifest = await input(manifestRel, 'manifest')
      const goModContent = await readFile(join(root, manifest), 'utf8')
      const goModuleName = parseGoModuleName(goModContent, dir)
      const docs = await Promise.all(
        bucket.documents.sort(compareStrings).map((f) => input(f, 'document'))
      )
      rawModules.push({
        baseSlug: baseSlugForModule(goModuleName, 'go', dir),
        name: goModuleName,
        kind: 'go',
        domain: classifyModuleDomain(dir),
        dir,
        manifest,
        entry: manifest,
        entries: [],
        tsconfig: '',
        hasPublicExports: true,
        documents: docs,
        sources: bucket.goSources.sort(compareStrings)
      })
      continue
    }

    // TypeScript / Node package
    const isStandaloneMcp = dir.startsWith('mcp-servers/')
    const eligible =
      dir === '.'
        ? !hasWorkspace || nonRootCount === 0
        : !hasWorkspace || isIncluded(dir) || isStandaloneMcp || bucket.documents.length > 0

    const manifestRel = dir === '.' ? 'package.json' : posix.join(dir, 'package.json')
    const data = JSON.parse(await readFile(join(root, manifestRel), 'utf8')) as Record<
      string,
      unknown
    >
    const pkgName = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : dir

    if (dir === '.' && !eligible) {
      // In a multi-package workspace, still include root if it declares explicit public exports or has ./src/*
      const hasRootSrc = bucket.tsSources.some((s) => s.startsWith('src/'))
      if (data.exports === undefined && !hasRootSrc) continue
    } else if (!eligible) {
      continue
    }

    const manifest = await input(manifestRel, 'manifest')
    const pluginRel = dir === '.' ? 'plugin.json' : posix.join(dir, 'plugin.json')
    const sessionRendererRel =
      dir === '.' ? 'session-renderer.json' : posix.join(dir, 'session-renderer.json')
    const hasPluginJson = available.has(pluginRel)
    const hasSessionRendererJson = available.has(sessionRendererRel)
    const pluginManifest = hasPluginJson
      ? await input(pluginRel, 'plugin')
      : hasSessionRendererJson
        ? await input(sessionRendererRel, 'plugin')
        : undefined

    const exportsList: { target: string; subpath: string }[] = []
    visitExports(data.exports, (target, subpath) => exportsList.push({ target, subpath }))
    const targets = exportsList.map((item) => item.target)
    const keys =
      data.exports && typeof data.exports === 'object' && !Array.isArray(data.exports)
        ? Object.keys(data.exports).filter((key) => key.startsWith('.'))
        : []
    if (!keys.length) keys.push('.')

    const outputs = compilerOutputs(root, dir, data, available)
    const nonDeclarationSources = bucket.tsSources.filter((file) => !/\.d\.[cm]?ts$/.test(file))
    const sourcesSet = new Set(nonDeclarationSources)
    const candidates = new Set<string>()

    const normalizeManifestRel = (raw: unknown): string | undefined => {
      if (typeof raw !== 'string') return undefined
      const trimmed = raw.trim()
      if (
        !trimmed ||
        trimmed.startsWith('/') ||
        trimmed.startsWith('../') ||
        trimmed.split('/').includes('..')
      ) {
        return undefined
      }
      return trimmed.startsWith('./') ? trimmed : `./${trimmed}`
    }

    let resolvedExplicitEntry = false

    if (data.exports === undefined) {
      if (hasPluginJson) {
        const pluginData = JSON.parse(await readFile(join(root, pluginRel), 'utf8')) as Record<
          string,
          unknown
        >
        for (const field of ['entry', 'catalog']) {
          const val = normalizeManifestRel(pluginData[field])
          if (val) {
            const full = dir === '.' ? val.slice(2) : posix.join(dir, val)
            const mapped =
              outputs.get(full) ??
              (sourcesSet.has(full) ? full : fallbackBuildOutputToSource(dir, val, sourcesSet))
            if (mapped) {
              candidates.add(mapped)
              resolvedExplicitEntry = true
            }
          }
        }
      }
      if (candidates.size === 0) {
        const rawEntryVals: unknown[] = [data.types, data.typings, data.module, data.main]
        if (typeof data.bin === 'string') {
          rawEntryVals.push(data.bin)
        } else if (data.bin && typeof data.bin === 'object' && !Array.isArray(data.bin)) {
          rawEntryVals.push(...Object.values(data.bin as Record<string, unknown>))
        }
        for (const rawVal of rawEntryVals) {
          const val = normalizeManifestRel(rawVal)
          if (val) {
            const full = dir === '.' ? val.slice(2) : posix.join(dir, val)
            const mapped =
              outputs.get(full) ??
              (sourcesSet.has(full) ? full : fallbackBuildOutputToSource(dir, val, sourcesSet))
            if (mapped) {
              candidates.add(mapped)
              resolvedExplicitEntry = true
            }
          }
        }
      }
      if (candidates.size === 0) {
        const scopedSources =
          dir === '.' && nonRootCount > 0
            ? nonDeclarationSources.filter((s) => s.startsWith('src/') || !s.includes('/'))
            : nonDeclarationSources
        scopedSources.forEach((file) => candidates.add(file))
      }
    } else {
      for (const { target, subpath } of exportsList) {
        if (!target.startsWith('./') || target.split('/').includes('..')) continue
        const full = dir === '.' ? target.slice(2) : posix.join(dir, target)
        if (!full.includes('*')) {
          const original =
            outputs.get(full) ??
            (sourcesSet.has(full) ? full : fallbackBuildOutputToSource(dir, target, sourcesSet))
          if (original && sourcesSet.has(original)) candidates.add(original)
          continue
        }
        if (!subpath.includes('*')) continue
        const pattern = exportPattern(full)
        for (const file of [...nonDeclarationSources, ...outputs.keys()]) {
          const original = outputs.get(file) ?? file
          const match = pattern.exec(file)
          if (!match || !sourcesSet.has(original)) continue
          const request = subpath.replaceAll('*', match[1] ?? '')
          if (exportOwner(keys, request) === subpath) candidates.add(original)
        }
      }
    }

    const isPrivateAppWithoutExports =
      dir.startsWith('apps/') &&
      data.private === true &&
      data.exports === undefined &&
      !hasPluginJson
    const hasPublicExports =
      !isPrivateAppWithoutExports &&
      (data.exports !== undefined || hasPluginJson || resolvedExplicitEntry)

    const nonJsExportsOnly =
      data.exports !== undefined &&
      targets.length > 0 &&
      targets.every((target) => !/\.[cm]?[jt]sx?$/.test(target))
    const unbuiltDistExportsOnly =
      data.exports !== undefined &&
      targets.length > 0 &&
      targets.every((target) => /^\.\/(?:dist(?:-[\w-]+)?|build|out)\//.test(target)) &&
      nonDeclarationSources.length === 0

    if (
      data.exports !== undefined &&
      candidates.size === 0 &&
      !nonJsExportsOnly &&
      !unbuiltDistExportsOnly
    ) {
      throw Error(`${pkgName} exports must resolve to TypeScript sources: ${targets.join(', ')}`)
    }

    let configDir = dir
    let tsconfigRel: string | undefined
    while (true) {
      tsconfigRel = ['tsconfig.json', 'tsconfig.base.json']
        .map((name) => (configDir === '.' ? name : posix.join(configDir, name)))
        .find((file) => available.has(file))
      if (tsconfigRel || configDir === '.') break
      configDir = dirname(configDir)
    }

    const roots = await Promise.all(
      [...candidates].sort(compareStrings).map((f) => input(f, 'entry'))
    )
    const docs = await Promise.all(
      bucket.documents.sort(compareStrings).map((f) => input(f, 'document'))
    )

    rawModules.push({
      baseSlug: baseSlugForModule(pkgName, 'ts', dir),
      name: pkgName,
      kind: 'ts',
      domain: classifyModuleDomain(dir),
      dir,
      manifest,
      entry: roots[0] ?? manifest,
      entries: roots,
      tsconfig: tsconfigRel ? await input(tsconfigRel, 'tsconfig') : '',
      hasPublicExports,
      ...(pluginManifest !== undefined ? { pluginManifest } : {}),
      documents: docs,
      sources: [...bucket.tsSources, ...bucket.extraJsSources].sort(compareStrings)
    })
  }

  return assignUniqueIds(rawModules)
}
