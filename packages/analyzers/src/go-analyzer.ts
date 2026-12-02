import { readFile } from 'node:fs/promises'
import { join, posix, relative } from 'node:path'
import { compareStrings, type ModuleApi, type ModuleApiKind } from '@architecture-kit/core-ir'
import type { ScanEntry } from '@architecture-kit/ports'

function parseGoMod(content: string): { modulePath: string; requires: string[] } {
  let modulePath = ''
  const requires = new Set<string>()
  let inRequireBlock = false

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    if (inRequireBlock) {
      if (line === ')') {
        inRequireBlock = false
        continue
      }
      const modToken = line.split(/\s+/)[0]?.replace(/^["']|["']$/g, '')
      if (modToken) requires.add(modToken)
      continue
    }
    const modMatch = /^module\s+(\S+)/.exec(line)
    if (modMatch) {
      modulePath = modMatch[1]!.replace(/^["']|["']$/g, '')
      continue
    }
    if (/^require\s*\($/.test(line)) {
      inRequireBlock = true
      continue
    }
    const singleReq = /^require\s+(\S+)\s+\S+/.exec(line)
    if (singleReq) {
      requires.add(singleReq[1]!.replace(/^["']|["']$/g, ''))
    }
  }

  return { modulePath, requires: [...requires].sort(compareStrings) }
}

function parseGoImports(content: string): string[] {
  const imports = new Set<string>()
  let inImportBlock = false

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    if (inImportBlock) {
      if (line === ')') {
        inImportBlock = false
        continue
      }
      const quoted = /"([^"]+)"/.exec(line)
      if (quoted) imports.add(quoted[1]!)
      continue
    }
    if (/^import\s*\($/.test(line)) {
      inImportBlock = true
      continue
    }
    const single = /^import\s+(?:[A-Za-z0-9_.]+\s+)?"([^"]+)"/.exec(line)
    if (single) imports.add(single[1]!)
  }

  return [...imports]
}

interface RawGoSymbol {
  name: string
  subpkg: string
  kind: ModuleApiKind
  signature: string
  summary: string
  file: string
  line: number
}

function scanGoSourceExports(fileRel: string, modDir: string, content: string): RawGoSymbol[] {
  const lines = content.split(/\r?\n/)
  const relInside = modDir === '.' ? fileRel : relative(modDir, fileRel).replaceAll('\\', '/')
  const subpkgDir = posix.dirname(relInside)
  const subpkg = subpkgDir === '.' ? '' : subpkgDir

  const results: RawGoSymbol[] = []
  let commentBuf: string[] = []

  for (let idx = 0; idx < lines.length; idx += 1) {
    const raw = lines[idx]!
    const trimmed = raw.trim()
    if (trimmed.startsWith('//')) {
      const commentText = trimmed.replace(/^\/\/\s?/, '')
      if (
        !commentText.startsWith('+build') &&
        !commentText.startsWith('go:build') &&
        !commentText.startsWith('go:generate')
      ) {
        commentBuf.push(commentText)
      }
      continue
    }
    if (!trimmed) {
      commentBuf = []
      continue
    }

    // Exported top-level function (exclude receiver methods `func (r *T) ...` to keep module API surface crisp)
    const funcMatch = /^func\s+([A-Z][A-Za-z0-9_]*)\s*(\[[^\]]+\])?\s*\(([^)]*)\)\s*([^{]*)/.exec(
      raw
    )
    if (funcMatch) {
      const name = funcMatch[1]!
      const tParams = funcMatch[2] ?? ''
      const params = (funcMatch[3] ?? '').replace(/\s+/g, ' ').trim()
      const ret = (funcMatch[4] ?? '').replace(/\s+/g, ' ').trim()
      const sig = `func ${name}${tParams}(${params})${ret ? ' ' + ret : ''}`
      const summary = commentBuf.join(' ').replace(/\s+/g, ' ').trim().slice(0, 240)
      results.push({
        name,
        subpkg,
        kind: 'function',
        signature: sig.length > 120 ? `${sig.slice(0, 117)}...` : sig,
        summary,
        file: fileRel,
        line: idx + 1
      })
      commentBuf = []
      continue
    }

    // Exported top-level type
    const typeMatch =
      /^type\s+([A-Z][A-Za-z0-9_]*)\s*(\[[^\]]+\])?\s+(struct|interface|[^\s{]+)/.exec(raw)
    if (typeMatch) {
      const name = typeMatch[1]!
      const tParams = typeMatch[2] ?? ''
      const rhs = typeMatch[3]!
      const kind: ModuleApiKind =
        rhs === 'interface' ? 'interface' : rhs === 'struct' ? 'struct' : 'type'
      const summary = commentBuf.join(' ').replace(/\s+/g, ' ').trim().slice(0, 240)
      results.push({
        name,
        subpkg,
        kind,
        signature: `type ${name}${tParams} ${rhs}`,
        summary,
        file: fileRel,
        line: idx + 1
      })
      commentBuf = []
      continue
    }

    commentBuf = []
  }

  return results
}

export async function analyzeGoModule(
  root: string,
  mod: ScanEntry,
  allModules: readonly ScanEntry[],
  sourceUrl: (file: string, line: number) => string
): Promise<{
  goModulePath: string
  apis: ModuleApi[]
  goDeps: string[]
}> {
  const goModText = await readFile(join(root, mod.manifest), 'utf8')
  const { modulePath, requires } = parseGoMod(goModText)
  const goModules = allModules.filter((m) => m.kind === 'go' && m.id !== mod.id)

  const depIds = new Set<string>()
  function matchTargetGoModule(spec: string): string | undefined {
    const candidates = goModules
      .filter((candidate) => spec === candidate.name || spec.startsWith(candidate.name + '/'))
      .sort((a, b) => b.name.length - a.name.length)
    return candidates[0]?.id
  }

  for (const req of requires) {
    const hit = matchTargetGoModule(req)
    if (hit) depIds.add(hit)
  }

  const rawSymbols: RawGoSymbol[] = []
  for (const fileRel of mod.sources) {
    if (
      !fileRel.endsWith('.go') ||
      fileRel.endsWith('_test.go') ||
      fileRel.endsWith('.pb.go') ||
      fileRel.split('/').some((seg) => seg === 'vendor' || seg === 'testdata')
    ) {
      continue
    }
    const text = await readFile(join(root, fileRel), 'utf8')
    for (const imp of parseGoImports(text)) {
      const hit = matchTargetGoModule(imp)
      if (hit) depIds.add(hit)
    }
    rawSymbols.push(...scanGoSourceExports(fileRel, mod.dir, text))
  }

  const nameCounts = new Map<string, number>()
  for (const sym of rawSymbols) {
    nameCounts.set(sym.name, (nameCounts.get(sym.name) ?? 0) + 1)
  }

  const apis: ModuleApi[] = rawSymbols
    .map((sym) => {
      const qualified = sym.subpkg ? `${sym.subpkg}.${sym.name}` : sym.name
      const collides = (nameCounts.get(sym.name) ?? 0) > 1
      return {
        id: `${mod.id}#${collides ? qualified : sym.name}`,
        name: collides ? qualified : sym.name,
        kind: sym.kind,
        signature: sym.signature,
        summary: sym.summary,
        file: sym.file,
        line: sym.line,
        sourceUrl: sourceUrl(sym.file, sym.line),
        ...(sym.subpkg ? { subpath: `./${sym.subpkg}` } : {})
      }
    })
    .sort((a, b) => compareStrings(a.id, b.id))

  return {
    goModulePath: modulePath || mod.name,
    apis,
    goDeps: [...depIds].sort(compareStrings)
  }
}
