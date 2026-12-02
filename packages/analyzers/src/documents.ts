import { lstatSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { basename, dirname, extname, join, posix } from 'node:path'
import { parse as parseYaml } from 'yaml'
import {
  compareStrings,
  REFERENCE_DIGEST_HEADER_PREFIX,
  type ArchitectureDecision,
  type ArchitectureDoc,
  type ArchitectureDocKind
} from '@architecture-kit/core-ir'
import type { ScanEntry } from '@architecture-kit/ports'
import { inputPaths } from './workspace.js'

const hiddenSegmentPattern = /^\.(?:agents|claude|codex|serena|superpowers|github|git|local|cache)$/

function isHiddenPath(relPath: string): boolean {
  return relPath.split('/').some((seg) => hiddenSegmentPattern.test(seg))
}

export function extractMarkdownMeta(
  markdown: string,
  fallbackTitle: string
): {
  title: string
  summary: string
  headings: string[]
  status?: string | undefined
} {
  let content = markdown.replaceAll('\r\n', '\n')
  let fmStatus: string | undefined
  let fmTitle: string | undefined

  const fmMatch = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(content)
  if (fmMatch) {
    try {
      const parsed = parseYaml(fmMatch[1]!) as Record<string, unknown> | null
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.status === 'string' && parsed.status.trim()) {
          fmStatus = parsed.status.trim()
        }
        if (typeof parsed.title === 'string' && parsed.title.trim()) {
          fmTitle = parsed.title.trim()
        }
      }
    } catch {
      // Ignore malformed frontmatter
    }
    content = fmMatch[2]!
  }

  const lines = content.split('\n')
  let title = fmTitle ?? ''
  let inlineStatus = fmStatus
  const headings: string[] = []
  const paragraphLines: string[] = []
  let inFence = false
  let foundSummary = false

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (hMatch) {
      const hText = hMatch[2]!.replace(/`+/g, '').trim()
      if (hMatch[1] === '#' && !title) {
        title = hText
      } else {
        headings.push(hText)
      }
      if (paragraphLines.length > 0) foundSummary = true
      continue
    }

    if (!inlineStatus) {
      const statusMatch = /^(?:-\s*)?(?:\*\*Status\*\*|Status|状态)\s*[:：]\s*(.+)$/i.exec(trimmed)
      if (statusMatch) {
        inlineStatus = statusMatch[1]!.replace(/[*`]/g, '').trim()
        continue
      }
    }

    if (foundSummary) continue

    if (
      !trimmed ||
      /^(?:[-*_]\s*){3,}$/.test(trimmed) ||
      trimmed.startsWith('>') ||
      trimmed.startsWith('|') ||
      trimmed.startsWith('![') ||
      trimmed.startsWith('<') ||
      /^[-*+]\s+\[[ xX]\]/.test(trimmed)
    ) {
      if (paragraphLines.length > 0) {
        foundSummary = true
      }
      continue
    }

    // Allow concise bullet lines only if no prose paragraph appeared yet
    const cleanedLine = trimmed
      .replace(/^[-*+]\s+/, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim()

    if (cleanedLine) {
      paragraphLines.push(cleanedLine)
      if (paragraphLines.join(' ').length >= 200) {
        foundSummary = true
      }
    }
  }

  const rawSummary = paragraphLines.join(' ').replace(/\s+/g, ' ').trim()
  const summary = rawSummary.length > 240 ? `${rawSummary.slice(0, 237)}...` : rawSummary

  return {
    title: title || fallbackTitle,
    summary,
    headings,
    ...(inlineStatus !== undefined ? { status: inlineStatus } : {})
  }
}

export function isPermittedArchitectureDocLocation(
  fileRel: string,
  allFilesSet: Set<string>,
  modulesByDir: Map<string, ScanEntry>
): boolean {
  if (fileRel === 'ARCHITECTURE.md') return true
  if (fileRel.startsWith('docs/architecture/')) return true

  const dir = posix.dirname(fileRel)
  if (modulesByDir.has(dir)) return true
  if (allFilesSet.has(posix.join(dir, 'package.json'))) return true
  if (allFilesSet.has(posix.join(dir, 'go.mod'))) return true
  if (allFilesSet.has(posix.join(dir, 'plugin.json'))) return true
  if (allFilesSet.has(posix.join(dir, 'Package.swift'))) return true

  // Top-level contract domain directory: contracts/<domain>/ARCHITECTURE.md
  if (/^contracts\/[^/]+\/ARCHITECTURE\.md$/.test(fileRel)) return true

  // Multi-process app runtime boundary: apps/<app>/src/<main|preload|renderer|server>/ARCHITECTURE.md
  if (/^apps\/[^/]+\/src\/(?:main|preload|renderer|server)\/ARCHITECTURE\.md$/.test(fileRel)) {
    return true
  }

  // Standalone MCP / plugin sub-engine boundary
  if (/^mcp-servers\/[^/]+\/(?:engine|editor|native\/[^/]+)\/ARCHITECTURE\.md$/.test(fileRel)) {
    return true
  }
  if (/^plugins\/[^/]+\/renderer\/ARCHITECTURE\.md$/.test(fileRel)) {
    return true
  }

  // 1st-level Go domain/subpackage (<goModuleDir>/<domain>/ARCHITECTURE.md) or Go binary (<goModuleDir>/cmd/<bin>/ARCHITECTURE.md)
  const parentDir = posix.dirname(dir)
  const grandParentDir = posix.dirname(parentDir)
  const parentIsGo =
    modulesByDir.get(parentDir)?.kind === 'go' ||
    allFilesSet.has(parentDir === '.' ? 'go.mod' : posix.join(parentDir, 'go.mod'))
  const cmdGrandParentIsGo =
    posix.basename(parentDir) === 'cmd' &&
    (modulesByDir.get(grandParentDir)?.kind === 'go' ||
      allFilesSet.has(grandParentDir === '.' ? 'go.mod' : posix.join(grandParentDir, 'go.mod')))
  if (parentIsGo || cmdGrandParentIsGo) {
    for (const candidate of allFilesSet) {
      if (
        (posix.dirname(candidate) === dir || candidate.startsWith(dir + '/')) &&
        candidate.endsWith('.go') &&
        !candidate.endsWith('_test.go')
      ) {
        return true
      }
    }
  }

  return false
}

function nearestModuleForFile(
  fileRel: string,
  modulesByDir: Map<string, ScanEntry>
): ScanEntry | undefined {
  let dir = posix.dirname(fileRel)
  while (true) {
    const found = modulesByDir.get(dir)
    if (found) return found
    if (dir === '.') return undefined
    dir = posix.dirname(dir)
  }
}

function docRouteForFile(fileRel: string, kind: ArchitectureDocKind, adrId?: string): string {
  if (kind === 'adr' && adrId) {
    return `/adr/${encodeURIComponent(adrId)}`
  }
  const withoutExt = fileRel.replace(/\.md$/i, '')
  return `/docs/${withoutExt.split('/').map(encodeURIComponent).join('/')}`
}

export interface ModuleDocMetadata {
  title?: string | undefined
  summary?: string | undefined
  architectureDoc?: string | undefined
  agentsDoc?: string | undefined
  docs: string[]
}

export async function collectArchitectureDocs(
  root: string,
  storage: string,
  modules: readonly ScanEntry[]
): Promise<{
  documents: ArchitectureDoc[]
  decisions: ArchitectureDecision[]
  byModule: Map<string, ModuleDocMetadata>
}> {
  root = await realpath(root)
  const rawFiles = await inputPaths(root, storage)
  const files = rawFiles.filter(
    (f) =>
      !isHiddenPath(f) && lstatSync(join(root, f), { throwIfNoEntry: false })?.isFile() === true
  )
  const allFilesSet = new Set(files)
  const modulesByDir = new Map(modules.map((m) => [m.dir, m]))
  const byModule = new Map<string, ModuleDocMetadata>()

  for (const mod of modules) {
    byModule.set(mod.id, { docs: [] })
  }

  const documents: ArchitectureDoc[] = []
  const decisions: ArchitectureDecision[] = []

  for (const file of files.sort(compareStrings)) {
    if (!file.endsWith('.md')) continue
    if (file === 'docs/architecture/README.md') continue

    const base = basename(file)
    const inSystemArch = file.startsWith('docs/architecture/')
    const inAdr =
      file.startsWith('docs/adr/') && dirname(file) === 'docs/adr' && base !== 'README.md'
    const isArchMd = base === 'ARCHITECTURE.md'
    const isAgentsMd = base === 'AGENTS.md'

    if (!inSystemArch && !inAdr && !isArchMd && !isAgentsMd) continue

    const full = join(root, file)
    if ((await realpath(full).catch(() => null)) !== full) continue
    const body = (await readFile(full, 'utf8')).replaceAll('\r\n', '\n')
    if (inSystemArch && body.startsWith(REFERENCE_DIGEST_HEADER_PREFIX) && base !== 'README.md') {
      continue
    }
    const lineCount = body.length === 0 ? 0 : body.replace(/\n$/, '').split('\n').length

    if (inAdr) {
      const stem = basename(file, extname(file))
      const meta = extractMarkdownMeta(body, stem)
      const route = docRouteForFile(file, 'adr', stem)
      decisions.push({
        id: stem,
        title: meta.title,
        status: meta.status ?? 'accepted',
        file,
        route,
        summary: meta.summary,
        body
      })
      documents.push({
        id: `adr:${stem}`,
        moduleId: null,
        kind: 'adr',
        file,
        route,
        title: meta.title,
        summary: meta.summary,
        lineCount,
        headings: meta.headings,
        body
      })
      continue
    }

    if (inSystemArch || file === 'ARCHITECTURE.md') {
      const stem = basename(file, extname(file))
      const meta = extractMarkdownMeta(
        body,
        file === 'ARCHITECTURE.md' ? 'System Architecture' : stem
      )
      documents.push({
        id: `doc:${file}`,
        moduleId:
          file === 'ARCHITECTURE.md' && modulesByDir.has('.') ? modulesByDir.get('.')!.id : null,
        kind: modulesByDir.has('.') && file === 'ARCHITECTURE.md' ? 'architecture' : 'system',
        file,
        route: docRouteForFile(file, 'system'),
        title: meta.title,
        summary: meta.summary,
        lineCount,
        headings: meta.headings,
        body
      })
      if (file === 'ARCHITECTURE.md' && modulesByDir.has('.')) {
        const rootMeta = byModule.get(modulesByDir.get('.')!.id)!
        rootMeta.architectureDoc = file
        rootMeta.title = meta.title
        rootMeta.summary = meta.summary
        rootMeta.docs.push(file)
      }
      continue
    }

    if (isAgentsMd) {
      const owner =
        file === 'AGENTS.md' && !modulesByDir.has('.')
          ? undefined
          : nearestModuleForFile(file, modulesByDir)
      const meta = extractMarkdownMeta(
        body,
        file === 'AGENTS.md' ? 'Repository Agent Rules' : `${dirname(file)} Agent Rules`
      )
      documents.push({
        id: `agents:${file}`,
        moduleId: owner?.id ?? null,
        kind: 'agents',
        file,
        route: docRouteForFile(file, 'agents'),
        title: meta.title,
        summary: meta.summary,
        lineCount,
        headings: meta.headings,
        body
      })
      if (owner) {
        const modMeta = byModule.get(owner.id)!
        if (dirname(file) === owner.dir || !modMeta.agentsDoc) {
          modMeta.agentsDoc = file
        }
        modMeta.docs.push(file)
      }
      continue
    }

    if (isArchMd) {
      if (!isPermittedArchitectureDocLocation(file, allFilesSet, modulesByDir)) {
        continue
      }
      const owner = nearestModuleForFile(file, modulesByDir)
      const isDirectOwner = owner !== undefined && dirname(file) === owner.dir
      const kind: ArchitectureDocKind = isDirectOwner
        ? 'architecture'
        : owner
          ? 'sub-architecture'
          : 'system'
      const fallback = isDirectOwner ? owner.name : basename(dirname(file))
      const meta = extractMarkdownMeta(body, fallback)
      documents.push({
        id: `doc:${file}`,
        moduleId: owner?.id ?? null,
        kind,
        file,
        route: docRouteForFile(file, kind),
        title: meta.title,
        summary: meta.summary,
        lineCount,
        headings: meta.headings,
        body
      })
      if (owner) {
        const modMeta = byModule.get(owner.id)!
        modMeta.docs.push(file)
        if (isDirectOwner) {
          modMeta.architectureDoc = file
          modMeta.title = meta.title
          modMeta.summary = meta.summary
        }
      }
    }
  }

  // Inherit nearest ancestor AGENTS.md for modules inside a Layer-2 AGENTS.md subtree
  const scopedAgents = documents
    .filter((d) => d.kind === 'agents' && d.file !== 'AGENTS.md')
    .sort((a, b) => b.file.length - a.file.length)
  for (const mod of modules) {
    const modMeta = byModule.get(mod.id)!
    if (!modMeta.agentsDoc) {
      const match = scopedAgents.find((a) => {
        const aDir = posix.dirname(a.file)
        return mod.dir === aDir || mod.dir.startsWith(aDir + '/')
      })
      if (match) modMeta.agentsDoc = match.file
    }
    modMeta.docs.sort(compareStrings)
  }

  return {
    documents: documents.sort((a, b) => compareStrings(a.file, b.file)),
    decisions: decisions.sort((a, b) => compareStrings(a.id, b.id)),
    byModule
  }
}
