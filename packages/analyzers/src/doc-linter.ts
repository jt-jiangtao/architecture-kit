import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path'
import {
  ArchitectureDocsPolicySchema,
  compareStrings,
  DEFAULT_ARCHITECTURE_DOCS_POLICY,
  type ArchitectureCheckResult,
  type ArchitectureDocFinding,
  type ArchitectureDocsPolicy
} from '@architecture-kit/core-ir'
import { discoverModules } from './discover.js'
import { collectArchitectureDocs, isPermittedArchitectureDocLocation } from './documents.js'
import { inputPaths } from './workspace.js'

const hiddenSegmentPattern = /^\.(?:agents|claude|codex|serena|superpowers|github|git|local|cache)$/
const legacyFilenamePattern = /\.architecture-kit\.(?:md|json|c4|likec4)$/i

function isHiddenPath(relPath: string): boolean {
  return relPath.split('/').some((seg) => hiddenSegmentPattern.test(seg))
}

function stripInlineCodeSpans(line: string): string {
  return line.replace(/(`+)[\s\S]*?\1/g, '')
}

function extractRelativeLinksFromLine(line: string): string[] {
  const cleaned = stripInlineCodeSpans(line)
  const links: string[] = []
  const regex = /!?\[[^\]]*\]\(([^)]+)\)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(cleaned)) !== null) {
    let rawHref = match[1]!.trim()
    if (!rawHref) continue
    // Strip optional title `"title"`
    const spaceIdx = rawHref.search(/\s+["']/)
    if (spaceIdx > 0) rawHref = rawHref.slice(0, spaceIdx).trim()
    rawHref = rawHref.replace(/^<|>$/g, '')
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      rawHref.startsWith('//') ||
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawHref)
    ) {
      continue
    }
    const targetOnly = rawHref.split('#')[0]!.split('?')[0]!
    if (targetOnly) links.push(targetOnly)
  }
  return links
}

export async function lintArchitectureDocs(
  root: string,
  storageRoot = '.architecture-kit',
  rawPolicy?: Partial<ArchitectureDocsPolicy> | undefined
): Promise<ArchitectureCheckResult> {
  root = await realpath(root)
  const policy: ArchitectureDocsPolicy = rawPolicy
    ? ArchitectureDocsPolicySchema.parse({
        ...DEFAULT_ARCHITECTURE_DOCS_POLICY,
        ...rawPolicy
      })
    : {
        ...DEFAULT_ARCHITECTURE_DOCS_POLICY,
        forbidPatterns: [...DEFAULT_ARCHITECTURE_DOCS_POLICY.forbidPatterns]
      }

  const forbidRegexes = policy.forbidPatterns.map((p) => ({
    pattern: p,
    regex: new RegExp(p)
  }))

  const allRawFiles = await inputPaths(root, storageRoot)
  const files = allRawFiles.filter(
    (f) =>
      !isHiddenPath(f) && lstatSync(join(root, f), { throwIfNoEntry: false })?.isFile() === true
  )
  const allFilesSet = new Set(files)

  const modules = await discoverModules(root, storageRoot)
  const modulesByDir = new Map(modules.map((m) => [m.dir, m]))
  const findings: ArchitectureDocFinding[] = []
  let checkedFiles = 0

  for (const file of files.sort(compareStrings)) {
    if (legacyFilenamePattern.test(file)) {
      checkedFiles += 1
      findings.push({
        ruleId: 'legacy-doc-filename',
        severity: 'error',
        file,
        message: `Legacy *.architecture-kit.* file is forbidden; migrate to ARCHITECTURE.md, AGENTS.md, or standard TSDoc.`
      })
      continue
    }

    const base = basename(file)
    const isArch = base === 'ARCHITECTURE.md'
    const isAgents = base === 'AGENTS.md'
    const isSystemDoc =
      file.startsWith('docs/architecture/') &&
      file.endsWith('.md') &&
      file !== 'docs/architecture/README.md'
    const isAdr =
      file.startsWith('docs/adr/') && dirname(file) === 'docs/adr' && file.endsWith('.md')

    if (!isArch && !isAgents && !isSystemDoc && !isAdr) continue

    checkedFiles += 1
    const absFile = join(root, file)
    const content = (await readFile(absFile, 'utf8')).replaceAll('\r\n', '\n')
    const lines = content.length === 0 ? [] : content.replace(/\n$/, '').split('\n')

    if (isArch) {
      if (!isPermittedArchitectureDocLocation(file, allFilesSet, modulesByDir)) {
        findings.push({
          ruleId: 'no-leaf-component-doc-sprawl',
          severity: 'error',
          file,
          message: `ARCHITECTURE.md is only permitted at module/package roots, Go 1st-level subpackages, apps/<app>/src/<process>/, contracts/<domain>/, or docs/architecture/.`
        })
      }

      if (lines.length > policy.maxArchitectureLines) {
        findings.push({
          ruleId: 'architecture-doc-line-budget',
          severity: 'error',
          file,
          line: policy.maxArchitectureLines + 1,
          message: `ARCHITECTURE.md exceeds ${policy.maxArchitectureLines}-line budget (${lines.length} lines); condense to current boundaries, data flow, codemap, and invariants.`
        })
      }
    }

    if (isAgents) {
      const limit = file === 'AGENTS.md' ? policy.maxRootAgentsLines : policy.maxLayer2AgentsLines
      if (lines.length > limit) {
        findings.push({
          ruleId: 'agents-doc-line-budget',
          severity: 'error',
          file,
          line: limit + 1,
          message: `${file === 'AGENTS.md' ? 'Root' : 'Layer-2'} AGENTS.md exceeds ${limit}-line budget (${lines.length} lines).`
        })
      }
    }

    // Scan lines outside fenced code blocks for broken relative links and (for ARCHITECTURE.md) changelog sludge
    let inFence = false
    let fenceMarker = ''
    for (let idx = 0; idx < lines.length; idx += 1) {
      const rawLine = lines[idx]!
      const trimmed = rawLine.trim()
      const fenceOpen = /^(`{3,}|~{3,})/.exec(trimmed)
      if (fenceOpen) {
        const markerChar = fenceOpen[1]![0]!
        if (!inFence) {
          inFence = true
          fenceMarker = fenceOpen[1]!
          continue
        } else if (
          trimmed.startsWith(fenceMarker) &&
          (markerChar === '`' ? /^`+\s*$/ : /^~+\s*$/).test(trimmed)
        ) {
          inFence = false
          fenceMarker = ''
          continue
        }
      }
      if (inFence) continue

      if (isArch) {
        const nonCodeLine = stripInlineCodeSpans(rawLine)
        for (const { pattern, regex } of forbidRegexes) {
          if (regex.test(nonCodeLine)) {
            findings.push({
              ruleId: 'no-changelog-sludge',
              severity: 'error',
              file,
              line: idx + 1,
              message: `ARCHITECTURE.md contains forbidden ticket/changelog pattern (${pattern}); keep only current architecture facts.`
            })
            break
          }
        }
      }

      for (const relHref of extractRelativeLinksFromLine(rawLine)) {
        let decoded: string
        try {
          decoded = decodeURIComponent(relHref)
        } catch {
          decoded = relHref
        }
        const resolvedAbs = decoded.startsWith('/')
          ? resolve(root, '.' + decoded)
          : resolve(dirname(absFile), decoded)
        if (resolvedAbs !== root && !resolvedAbs.startsWith(root + sep)) {
          findings.push({
            ruleId: 'broken-doc-code-link',
            severity: 'error',
            file,
            line: idx + 1,
            message: `Link escapes repository root: ${relHref}`
          })
          continue
        }
        if (!existsSync(resolvedAbs)) {
          const targetRel = relative(root, resolvedAbs).split(sep).join('/')
          findings.push({
            ruleId: 'broken-doc-code-link',
            severity: 'error',
            file,
            line: idx + 1,
            message: `Broken relative link "${relHref}" (target not found: ${targetRel})`
          })
          continue
        }
        let realTarget = resolvedAbs
        try {
          realTarget = realpathSync(resolvedAbs)
        } catch {
          // Handled by existsSync check above
        }
        if (realTarget !== root && !realTarget.startsWith(root + sep)) {
          findings.push({
            ruleId: 'broken-doc-code-link',
            severity: 'error',
            file,
            line: idx + 1,
            message: `Link escapes repository root via symlink: ${relHref}`
          })
        }
      }
    }
  }

  // Check public library summary coverage
  const { byModule } = await collectArchitectureDocs(root, storageRoot, modules)
  for (const mod of modules) {
    if (!mod.hasPublicExports || !mod.domain.startsWith('packages')) continue
    let pkgDesc = ''
    if (mod.kind === 'ts') {
      const manifestsToCheck = [mod.manifest, ...(mod.pluginManifest ? [mod.pluginManifest] : [])]
      for (const mRel of manifestsToCheck) {
        if (pkgDesc) break
        try {
          const data = JSON.parse(await readFile(join(root, mRel), 'utf8')) as {
            description?: unknown
          }
          if (typeof data.description === 'string' && data.description.trim()) {
            pkgDesc = data.description.trim()
          }
        } catch {
          // Ignore
        }
      }
    }
    const docSummary = byModule.get(mod.id)?.summary ?? ''
    if (!pkgDesc && !docSummary) {
      checkedFiles += 1
      findings.push({
        ruleId: 'public-module-missing-summary',
        severity: policy.requirePublicPackageSummary ? 'error' : 'warning',
        file: mod.manifest,
        message: `Public package ${mod.name} has neither ARCHITECTURE.md prose summary nor package.json description.`
      })
    }
  }

  const sortedFindings = findings.sort(
    (a, b) =>
      compareStrings(a.file, b.file) ||
      (a.line ?? 0) - (b.line ?? 0) ||
      compareStrings(a.ruleId, b.ruleId)
  )
  const hasErrors = sortedFindings.some((f) => f.severity === 'error')

  return {
    schemaVersion: 2,
    ok: !hasErrors,
    checkedFiles,
    findings: sortedFindings
  }
}
