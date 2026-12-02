import { createHash } from 'node:crypto'
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path'
import {
  ArchitectureDocsPolicySchema,
  compareStrings,
  DEFAULT_ARCHITECTURE_DOCS_POLICY,
  REFERENCE_DIGEST_HEADER_PREFIX,
  REFERENCE_DOC_FILENAMES,
  type ArchitectureCheckResult,
  type ArchitectureDocFinding,
  type ArchitectureDocsPolicy
} from '@architecture-kit/core-ir'
import type { ScanEntry } from '@architecture-kit/ports'
import { discoverModules } from './discover.js'
import { collectArchitectureDocs, isPermittedArchitectureDocLocation } from './documents.js'
import { inputPaths } from './workspace.js'

const hiddenSegmentPattern = /^\.(?:agents|claude|codex|serena|superpowers|github|git|local|cache)$/
const legacyFilenamePattern = /\.architecture-kit\.(?:md|json|c4|likec4)$/i

const EXPLICIT_REPO_PATH_REGEX =
  /^(?:apps|packages|plugins|mcp-servers|contracts|config|scripts|deploy|evals|rules|thirdparty|\.github\/workflows)\/[A-Za-z0-9._/@-]+(?::\d+(?:-\d+)?)?$/

const IGNORED_RUNTIME_OR_BUILD_REGEX =
  /(?:^config\/secrets\/(?:local\.env|sources\.local\.json)$|^(?:config\/(?:read|value\/write|batchWrite)|apps\/list)$|\/(?:dist|out|\.build|node_modules)(?:\/|$)|\.generated\.)/

const HISTORICAL_EXEMPTION_LINE_REGEX =
  /(?:不存在|已移除|已下线|已删除|已清理|已退役|历史|旧路径|旧根|禁止|严禁|勿新建|退役|forbidden|removed|deprecated|non-existent)/i

function isHiddenPath(relPath: string): boolean {
  return relPath.split('/').some((seg) => hiddenSegmentPattern.test(seg))
}

function stripInlineCodeSpans(line: string): string {
  return line.replace(/(`+)[\s\S]*?\1/g, '')
}

function extractInlineBacktickSpans(line: string): string[] {
  const spans: string[] = []
  const regex = /(?<!`)`([^`\r\n]+)`(?!`)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(line)) !== null) {
    const raw = match[1]!.trim()
    if (raw) spans.push(raw)
  }
  return spans
}

function extractRelativeLinksFromLine(line: string): string[] {
  const cleaned = stripInlineCodeSpans(line)
  const links: string[] = []
  const regex = /!?\[[^\]]*\]\(([^)]+)\)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(cleaned)) !== null) {
    let rawHref = match[1]!.trim()
    if (!rawHref) continue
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

function isReadmeInManagedTree(file: string): boolean {
  if (file === 'README.md') return true
  if (basename(file) !== 'README.md') return false
  return /^(?:apps|packages|plugins|mcp-servers|contracts|config|deploy|evals)\//.test(file)
}

function isInlinePathVerifyTarget(file: string): boolean {
  if (file === 'README.md' || file === 'AGENTS.md' || file === 'GLOSSARY.md') return true
  const base = basename(file)
  if (base === 'ARCHITECTURE.md' || base === 'AGENTS.md') return true
  if (isReadmeInManagedTree(file)) return true
  return (
    file.endsWith('.md') &&
    /^(?:docs\/(?:architecture|development|governance|testing|engineering-excellence|agent-auto-review|baselines))\//.test(
      file
    )
  )
}

export async function computeReferenceSourceDigest(
  root: string,
  storageRoot = '.architecture-kit',
  preDiscoveredModules?: readonly ScanEntry[] | undefined
): Promise<string> {
  root = await realpath(root)
  const modules = preDiscoveredModules ?? (await discoverModules(root, storageRoot))
  const allRawFiles = await inputPaths(root, storageRoot)
  const extraTrackedFiles = allRawFiles
    .filter(
      (f) =>
        !isHiddenPath(f) &&
        (f.endsWith('.swift') ||
          f.endsWith('/ARCHITECTURE.md') ||
          f === 'ARCHITECTURE.md' ||
          f.endsWith('/AGENTS.md') ||
          f === 'AGENTS.md' ||
          f.endsWith('/session-renderer.json') ||
          f.endsWith('/plugin.json') ||
          f === 'config/quality/layers.mjs' ||
          f === 'config/quality/kit-gates.json') &&
        lstatSync(join(root, f), { throwIfNoEntry: false })?.isFile() === true
    )
    .sort(compareStrings)

  const filesToHash = new Set<string>(extraTrackedFiles)
  for (const mod of modules) {
    filesToHash.add(mod.manifest)
    if (mod.pluginManifest) filesToHash.add(mod.pluginManifest)
    for (const d of mod.documents) filesToHash.add(d)
    for (const s of mod.sources) filesToHash.add(s)
  }

  const hasher = createHash('sha256')
  hasher.update('reference-digest-v1\n')
  for (const mod of [...modules].sort((a, b) => compareStrings(a.id, b.id))) {
    hasher.update(`mod:${mod.id}:${mod.name}:${mod.kind}:${mod.domain}:${mod.dir}\n`)
  }
  for (const rel of [...filesToHash].sort(compareStrings)) {
    try {
      const content = await readFile(join(root, rel))
      const fileHash = createHash('sha256').update(content).digest('hex')
      hasher.update(`file:${rel}:${fileHash}\n`)
    } catch {
      // Ignore vanished file
    }
  }
  return hasher.digest('hex')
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
    const isManagedReadme = policy.checkReadmeSludge && isReadmeInManagedTree(file)
    const isInlinePathTarget = policy.verifyInlineCodePaths && isInlinePathVerifyTarget(file)

    if (!isArch && !isAgents && !isSystemDoc && !isAdr && !isManagedReadme && !isInlinePathTarget) {
      continue
    }

    checkedFiles += 1
    const absFile = join(root, file)
    const content = (await readFile(absFile, 'utf8')).replaceAll('\r\n', '\n')
    const isGeneratedReferenceDoc = content.startsWith(REFERENCE_DIGEST_HEADER_PREFIX)
    const lines = content.length === 0 ? [] : content.replace(/\n$/, '').split('\n')

    if (isArch) {
      if (!isPermittedArchitectureDocLocation(file, allFilesSet, modulesByDir)) {
        findings.push({
          ruleId: 'no-leaf-component-doc-sprawl',
          severity: 'error',
          file,
          message: `ARCHITECTURE.md is only permitted at module/package roots, Go 1st-level subpackages, apps/<app>/src/<process>/, mcp-servers/<srv>/<subengine>/, contracts/<domain>/, or docs/architecture/.`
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

    const shouldCheckLinks =
      isArch || isAgents || isSystemDoc || isAdr || isManagedReadme || isInlinePathTarget
    const shouldCheckSludge = isArch || isManagedReadme
    const shouldCheckInlinePaths =
      isInlinePathTarget &&
      !isGeneratedReferenceDoc &&
      !file.startsWith('docs/baselines/') &&
      !file.startsWith('docs/agent-auto-review/')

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

      if (shouldCheckSludge) {
        const nonCodeLine = stripInlineCodeSpans(rawLine)
        const testTarget = isManagedReadme ? rawLine : nonCodeLine
        for (const { pattern, regex } of forbidRegexes) {
          if (regex.test(testTarget)) {
            findings.push({
              ruleId: 'no-changelog-sludge',
              severity: 'error',
              file,
              line: idx + 1,
              message: `${isArch ? 'ARCHITECTURE.md' : 'README.md'} contains forbidden ticket/changelog pattern (${pattern}); keep only current architecture/usage facts.`
            })
            break
          }
        }
      }

      if (shouldCheckLinks) {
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

      if (shouldCheckInlinePaths && !HISTORICAL_EXEMPTION_LINE_REGEX.test(rawLine)) {
        for (const span of extractInlineBacktickSpans(rawLine)) {
          if (
            span.includes(' ') ||
            span.includes('*') ||
            span.includes('?') ||
            span.includes('{') ||
            span.includes('}') ||
            span.includes('<') ||
            span.includes('>') ||
            span.includes('$') ||
            span.includes('..')
          ) {
            continue
          }
          if (!EXPLICIT_REPO_PATH_REGEX.test(span)) continue
          const withoutLine = span.replace(/:\d+(?:-\d+)?$/, '').replace(/\/+$/, '')
          if (!withoutLine || IGNORED_RUNTIME_OR_BUILD_REGEX.test(withoutLine)) continue
          const candidateAbs = resolve(root, withoutLine)
          if (!existsSync(candidateAbs)) {
            findings.push({
              ruleId: 'broken-inline-code-path',
              severity: 'error',
              file,
              line: idx + 1,
              message: `Inline code path "\`${span}\`" does not exist in repository (checked: ${withoutLine}).`
            })
          }
        }
      }
    }
  }

  // Enforce universal module ARCHITECTURE.md coverage if enabled
  if (policy.requireAllModuleArchitectureDocs) {
    for (const mod of modules) {
      const expectedArch =
        mod.dir === '.' ? 'ARCHITECTURE.md' : posix.join(mod.dir, 'ARCHITECTURE.md')
      if (!allFilesSet.has(expectedArch)) {
        checkedFiles += 1
        findings.push({
          ruleId: 'missing-module-architecture-doc',
          severity: 'error',
          file: mod.manifest,
          message: `Module "${mod.id}" (${mod.dir}) is missing required ${expectedArch}.`
        })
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

  // Verify generated reference docs freshness when referenceDocsDir is configured
  if (policy.referenceDocsDir) {
    const refDirRel = policy.referenceDocsDir.replace(/^\/+|\/+$/g, '')
    const expectedDigest = await computeReferenceSourceDigest(root, storageRoot, modules)
    const expectedHeader = `${REFERENCE_DIGEST_HEADER_PREFIX}${expectedDigest} -->`
    for (const refName of REFERENCE_DOC_FILENAMES) {
      const relFile = posix.join(refDirRel, refName)
      const absRef = join(root, relFile)
      checkedFiles += 1
      if (!existsSync(absRef)) {
        findings.push({
          ruleId: 'stale-reference-doc',
          severity: 'error',
          file: relFile,
          message: `Generated reference document ${relFile} is missing; run "architecture-kit architecture generate" (pnpm kit:generate).`
        })
        continue
      }
      const firstLine = (await readFile(absRef, 'utf8')).split(/\r?\n/, 1)[0] ?? ''
      if (firstLine.trim() !== expectedHeader) {
        findings.push({
          ruleId: 'stale-reference-doc',
          severity: 'error',
          file: relFile,
          line: 1,
          message: `Generated reference document ${relFile} is out of sync with current source/manifests; re-run "architecture-kit architecture generate" (pnpm kit:generate).`
        })
      }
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
