import { existsSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  compareStrings,
  type ArchitectureDoc,
  type MatchedRuleBinding,
  type ModuleRuleBinding
} from '@architecture-kit/core-ir'
import type { GateCheckConfig, GateConfig, ScanEntry } from '@architecture-kit/ports'

interface RawLayerRule {
  name?: unknown
  files?: unknown
  rules?: Record<string, unknown>
}

function extractLayerRuleSummary(rulesObj: Record<string, unknown> | undefined): string {
  if (!rulesObj) return 'Enforced architectural layer boundary'
  const messages = new Set<string>()
  const restrictedImports = rulesObj['no-restricted-imports']
  if (
    Array.isArray(restrictedImports) &&
    restrictedImports[1] &&
    typeof restrictedImports[1] === 'object'
  ) {
    const patterns = (restrictedImports[1] as { patterns?: unknown }).patterns
    if (Array.isArray(patterns)) {
      for (const item of patterns) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as { message?: unknown }).message === 'string'
        ) {
          messages.add((item as { message: string }).message.trim())
        }
      }
    }
  }
  const restrictedSyntax = rulesObj['no-restricted-syntax']
  if (Array.isArray(restrictedSyntax)) {
    for (const item of restrictedSyntax.slice(1)) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as { message?: unknown }).message === 'string'
      ) {
        messages.add((item as { message: string }).message.trim())
      }
    }
  }
  return [...messages].slice(0, 2).join(' ') || 'Enforced architectural layer boundary'
}

function builtinPatternsAndSummary(
  check: Extract<GateCheckConfig, { kind: 'builtin' }>
): { patterns: string[]; summary: string } | null {
  const opts = check.options ?? {}
  const dirs = Array.isArray(opts.directories)
    ? opts.directories.filter((d): d is string => typeof d === 'string')
    : undefined
  const roots = Array.isArray(opts.roots)
    ? opts.roots.filter((d): d is string => typeof d === 'string')
    : undefined

  switch (check.builtin) {
    case 'workspace-boundaries': {
      const targetRoots = roots ?? ['apps', 'packages', 'plugins']
      return {
        patterns: targetRoots.map((r) => `${r}/**/*.{ts,tsx,js,mjs}`),
        summary:
          check.title ??
          'Enforce declared workspace package dependencies, cycle-free graph, and plugin isolation.'
      }
    }
    case 'lazy-imports': {
      const sourceRoot =
        typeof opts.sourceRoot === 'string' ? opts.sourceRoot : 'apps/desktop/src/renderer/src'
      return {
        patterns: [`${sourceRoot}/**/*.{ts,tsx}`],
        summary:
          check.title ?? 'Verify ?lazy imports use stable aliases and up-to-date declarations.'
      }
    }
    case 'go-stdlib-log': {
      const targetDirs = dirs ?? ['packages', 'apps']
      const hint =
        typeof opts.hint === 'string' ? opts.hint : 'Forbid Go stdlib log; use structured logging.'
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.go`),
        summary: hint
      }
    }
    case 'ts-di-boundaries': {
      const targetDirs = dirs ?? ['apps', 'packages', 'plugins', 'mcp-servers']
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.{ts,tsx,mts,cts}`),
        summary:
          'InversifyJS Container creation and container.get() are restricted to composition/ bootstrap files.'
      }
    }
    case 'go-arch-boundaries': {
      const targetDirs = dirs ?? ['apps', 'packages']
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.go`),
        summary: 'Enforce Go handler/service/model/data layering and restrict Uber Fx to bootstrap.'
      }
    }
    case 'no-feature-deep-import': {
      const targetDirs = dirs ?? ['apps', 'packages', 'plugins', 'mcp-servers']
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.{ts,tsx,js,mjs}`),
        summary: 'Forbid cross-feature deep imports bypassing feature public entrypoints.'
      }
    }
    case 'no-scattered-process-env': {
      const targetDirs = dirs ?? ['apps', 'packages', 'plugins', 'mcp-servers']
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.{ts,tsx,js,mjs}`),
        summary: 'Restrict direct process.env reads to composition/env/config/cli entrypoints.'
      }
    }
    case 'no-silent-catch-and-console': {
      const targetDirs = dirs ?? ['apps', 'packages', 'plugins', 'mcp-servers']
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.{ts,tsx,js,mjs}`),
        summary: 'Forbid empty silent catch blocks and raw console.log in production modules.'
      }
    }
    case 'swift-guardrails': {
      const targetDirs = dirs ?? ['mcp-servers']
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.swift`),
        summary: 'Forbid unowned, usleep, and unapproved force-casts (as!) in Swift sources.'
      }
    }
    case 'ts-hygiene-guards': {
      const targetDirs = dirs ?? ['apps', 'packages', 'plugins', 'mcp-servers']
      return {
        patterns: targetDirs.map((d) => `${d}/**/*.{ts,tsx,js,mjs}`),
        summary: 'Enforce TypeScript hygiene guards (forbid lodash and manual Promise setTimeout).'
      }
    }
    case 'architecture-docs': {
      return {
        patterns: ['**/ARCHITECTURE.md', '**/AGENTS.md', 'docs/adr/*.md'],
        summary:
          'Enforce ARCHITECTURE.md/AGENTS.md line budgets, zero legacy filenames, zero changelog sludge, and valid code links.'
      }
    }
    default:
      return null
  }
}

export async function loadRepositoryRules(
  root: string,
  gate?: GateConfig | undefined,
  documents: readonly ArchitectureDoc[] = []
): Promise<ModuleRuleBinding[]> {
  const rules: ModuleRuleBinding[] = []

  if (gate && gate.enabled) {
    for (const check of gate.checks) {
      const verifyCmd = `pnpm exec architecture-kit gate run --only ${check.id}`
      if (check.kind === 'builtin' && check.builtin === 'layers') {
        const configFile =
          typeof check.options?.configFile === 'string'
            ? check.options.configFile
            : 'config/quality/layers.mjs'
        const exportName =
          typeof check.options?.exportName === 'string'
            ? check.options.exportName
            : 'layeredArchitecture'
        const absConfig = resolve(root, configFile)
        if (existsSync(absConfig)) {
          try {
            const mod = (await import(pathToFileURL(absConfig).href)) as Record<string, unknown>
            const list = mod[exportName]
            if (Array.isArray(list)) {
              for (const raw of list as RawLayerRule[]) {
                const name = typeof raw?.name === 'string' ? raw.name : check.id
                const patterns = Array.isArray(raw?.files)
                  ? raw.files.filter((f): f is string => typeof f === 'string')
                  : []
                if (patterns.length === 0) continue
                rules.push({
                  id: name,
                  kind: 'layer',
                  source: configFile,
                  patterns,
                  summary: extractLayerRuleSummary(raw.rules),
                  verifyCommand: verifyCmd
                })
              }
            }
          } catch {
            // Ignore dynamic import error if layers file uses host-only syntax
          }
        }
        continue
      }

      if (check.kind === 'builtin') {
        const mapped = builtinPatternsAndSummary(check)
        if (mapped) {
          rules.push({
            id: `gate:${check.id}`,
            kind: 'gate-builtin',
            source: 'kit-gates.json',
            patterns: mapped.patterns,
            summary: mapped.summary,
            verifyCommand: verifyCmd
          })
        }
        continue
      }

      if (check.kind === 'command' && check.cwd) {
        rules.push({
          id: `gate:${check.id}`,
          kind: 'gate-command',
          source: 'kit-gates.json',
          patterns: [`${check.cwd}/**`],
          summary: check.title ?? check.command.join(' '),
          verifyCommand: verifyCmd
        })
      }
    }
  }

  for (const doc of documents) {
    if (doc.kind !== 'agents' || doc.file === 'AGENTS.md') continue
    const dir = posix.dirname(doc.file)
    rules.push({
      id: `agents:${dir}`,
      kind: 'agents-md',
      source: doc.file,
      patterns: [`${dir}/**`],
      summary: doc.summary || doc.title,
      verifyCommand: 'pnpm exec architecture-kit architecture check'
    })
  }

  return rules.sort((a, b) => compareStrings(a.id, b.id))
}

function expandBraceExtensions(pattern: string): string[] {
  const braceMatch = /\{([^{}]+)\}/.exec(pattern)
  if (!braceMatch) return [pattern]
  const options = braceMatch[1]!.split(',')
  const prefix = pattern.slice(0, braceMatch.index)
  const suffix = pattern.slice(braceMatch.index + braceMatch[0].length)
  return options.flatMap((opt) => expandBraceExtensions(`${prefix}${opt}${suffix}`))
}

export function pathMatchesRulePattern(targetPath: string, rawPattern: string): boolean {
  const normalized = targetPath.replace(/^\.\//, '')
  for (const expanded of expandBraceExtensions(rawPattern)) {
    if (posix.matchesGlob(normalized, expanded)) return true
  }
  return false
}

export function matchRulesForPaths(
  rules: readonly ModuleRuleBinding[],
  paths: readonly string[]
): MatchedRuleBinding[] {
  const matched: MatchedRuleBinding[] = []
  for (const rule of rules) {
    const hits = paths.filter((p) =>
      rule.patterns.some((pattern) => pathMatchesRulePattern(p, pattern))
    )
    if (hits.length > 0) {
      matched.push({
        ...rule,
        matchedPaths: [...new Set(hits)].sort(compareStrings)
      })
    }
  }
  return matched.sort((a, b) => compareStrings(a.id, b.id))
}

export function bindRulesToModule(
  mod: ScanEntry,
  allRules: readonly ModuleRuleBinding[]
): { rules: ModuleRuleBinding[]; verifyCommands: string[] } {
  const docPaths = mod.documents
  const codePaths =
    mod.sources.length > 0
      ? mod.sources
      : [
          mod.manifest,
          ...(mod.kind === 'go'
            ? [`${mod.dir === '.' ? '' : mod.dir + '/'}main.go`]
            : [`${mod.dir === '.' ? '' : mod.dir + '/'}src/index.ts`])
        ]
  const probePaths = [...codePaths, ...docPaths]

  const matched = matchRulesForPaths(allRules, probePaths).map(
    ({ matchedPaths: _ignored, ...rest }) => rest
  )
  const verifyCommands = [...new Set(matched.map((r) => r.verifyCommand))].sort(compareStrings)
  return { rules: matched, verifyCommands }
}
