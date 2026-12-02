import ts from 'typescript'
import { dirname, join, relative, resolve, sep } from 'node:path'
import {
  compareStrings,
  type ModuleApi,
  type ModuleApiKind,
  type TypeField,
  type TypePage
} from '@architecture-kit/core-ir'
import type { ScanEntry } from '@architecture-kit/ports'

export type { TypeField, TypePage }

type Declaration =
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.ClassDeclaration
  | ts.FunctionDeclaration
  | ts.EnumDeclaration
  | ts.VariableDeclaration

function supported(node: ts.Node): node is Declaration {
  return (
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) ||
    ts.isEnumDeclaration(node)
  )
}

export const fieldAnchor = (p: string) => 'field-' + p

export type TypeCatalogStart = {
  name: string
  file: string
  line: number
  character?: number | undefined
}

function declarationApiKind(decl: Declaration): ModuleApiKind {
  if (ts.isFunctionDeclaration(decl)) return 'function'
  if (ts.isInterfaceDeclaration(decl)) return 'interface'
  if (ts.isTypeAliasDeclaration(decl)) return 'type'
  if (ts.isClassDeclaration(decl)) return 'class'
  if (ts.isEnumDeclaration(decl)) return 'enum'
  return 'variable'
}

function formatDeclarationSignature(
  decl: Declaration,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): string {
  const name = decl.name ? decl.name.getText(sf) : 'default'
  if (ts.isFunctionDeclaration(decl)) {
    const sig = checker.getSignatureFromDeclaration(decl)
    if (sig) return `function ${name}${checker.signatureToString(sig)}`
    return `function ${name}()`
  }
  if (ts.isInterfaceDeclaration(decl)) {
    const tParams = decl.typeParameters?.length
      ? `<${decl.typeParameters.map((p) => p.getText(sf)).join(', ')}>`
      : ''
    return `interface ${name}${tParams}`
  }
  if (ts.isTypeAliasDeclaration(decl)) {
    const rhs = decl.type.getText(sf).replace(/\s+/g, ' ').trim()
    const compactRhs = rhs.length > 96 ? `${rhs.slice(0, 93)}...` : rhs
    return `type ${name} = ${compactRhs}`
  }
  if (ts.isClassDeclaration(decl)) {
    return `class ${name}`
  }
  if (ts.isEnumDeclaration(decl)) {
    return `enum ${name}`
  }
  const sym = decl.name && checker.getSymbolAtLocation(decl.name)
  const inferred = sym
    ? checker.typeToString(checker.getTypeOfSymbolAtLocation(sym, decl)).replace(/\s+/g, ' ').trim()
    : 'unknown'
  const compactType = inferred.length > 96 ? `${inferred.slice(0, 93)}...` : inferred
  return `const ${name}: ${compactType}`
}

function extractSymbolDocSummary(
  symbol: ts.Symbol,
  decl: Declaration,
  checker: ts.TypeChecker
): string {
  const direct = ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim()
  if (direct) return direct.replace(/\s+/g, ' ').slice(0, 240)
  const targetNode = ts.isVariableDeclaration(decl) ? (decl.parent?.parent ?? decl) : decl
  const jsDocs = ts.getJSDocCommentsAndTags(targetNode).filter(ts.isJSDoc)
  for (const doc of jsDocs) {
    const text = (ts.getTextOfJSDocComment(doc.comment) ?? '').replace(/\s+/g, ' ').trim()
    if (text) return text.slice(0, 240)
  }
  return ''
}

function createProgramForEntry(root: string, entry: ScanEntry): ts.Program | null {
  if (entry.kind === 'go' || entry.entries.length === 0) return null
  let options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler
  }
  if (entry.tsconfig) {
    const tsconfig = join(root, entry.tsconfig)
    const raw = ts.readConfigFile(tsconfig, ts.sys.readFile)
    if (raw.error) {
      throw Error(ts.flattenDiagnosticMessageText(raw.error.messageText, '\n'))
    }
    options = ts.parseJsonConfigFileContent(
      raw.config,
      ts.sys,
      dirname(tsconfig),
      {},
      tsconfig
    ).options
  }
  const roots = entry.entries.map((file) => join(root, file))
  return ts.createProgram(roots, options)
}

function extractTypePagesFromDeclarations(
  root: string,
  moduleId: string,
  program: ts.Program,
  seedDecls: Declaration[]
): Map<string, TypePage> {
  const checker = program.getTypeChecker()
  const pending = new Map<string, Declaration>()
  const pages = new Map<string, TypePage>()

  function queue(decl: ts.Declaration | undefined): string | undefined {
    if (!decl || !supported(decl) || !decl.name) return undefined
    const full = resolve(decl.getSourceFile().fileName)
    const file = relative(root, full).split(sep).join('/')
    if (
      !full.startsWith(root + sep) ||
      file.split('/').some((p) => ['node_modules', 'dist', 'build', 'out'].includes(p))
    ) {
      return undefined
    }
    const id = `${file}#${decl.name.getText()}`
    if (!pending.has(id)) pending.set(id, decl)
    return id
  }

  for (const decl of seedDecls) queue(decl)

  for (const [id, decl] of pending) {
    const sf = decl.getSourceFile()
    const name = decl.name!.getText()
    const file = relative(root, sf.fileName).split(sep).join('/')
    const route = `/types/${encodeURIComponent(moduleId)}/${file
      .split('/')
      .map(encodeURIComponent)
      .join('--')}--${encodeURIComponent(name)}`
    const fields: TypeField[] = []

    function add(path: string, node: ts.Node, optional = false, textEnd = node.end) {
      const start = node.getStart(sf)
      const text = sf.text.slice(start, textEnd).trimEnd()
      const links: TypeField['links'] = []
      function visit(n: ts.Node) {
        if (n.getStart(sf) >= start + text.length) return
        if (ts.isIdentifier(n)) {
          let symbol = checker.getSymbolAtLocation(n)
          if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
            symbol = checker.getAliasedSymbol(symbol)
          }
          const target = queue(symbol?.declarations?.find(supported))
          if (target && target !== id) {
            links.push({
              start: n.getStart(sf) - start,
              end: n.end - start,
              id: target
            })
          }
        }
        ts.forEachChild(n, visit)
      }
      visit(node)
      const sortedLinks: TypeField['links'] = []
      let cursor = -1
      for (const link of links.sort((a, b) => a.start - b.start || a.end - b.end)) {
        if (link.start < cursor || link.end <= link.start) continue
        sortedLinks.push(link)
        cursor = link.end
      }
      const literals = ts.isUnionTypeNode(node) ? node.types : [node]
      const values = literals.filter(ts.isLiteralTypeNode).map((n) => n.literal.getText(sf))
      fields.push({ path, optional, text, values, links: sortedLinks })
    }

    function members(
      nodes: ts.NodeArray<ts.TypeElement> | ts.NodeArray<ts.ClassElement>,
      prefix: string
    ) {
      for (const m of nodes) {
        if (
          ts.canHaveModifiers(m) &&
          ts
            .getModifiers(m)
            ?.some(
              (x) =>
                x.kind === ts.SyntaxKind.PrivateKeyword || x.kind === ts.SyntaxKind.ProtectedKeyword
            )
        ) {
          continue
        }
        if (ts.isConstructorDeclaration(m)) {
          params(m, 'constructor')
          continue
        }
        if (!m.name || ts.isPrivateIdentifier(m.name)) continue
        const p = (prefix ? prefix + '.' : '') + m.name.getText(sf)
        if (ts.isPropertySignature(m) || ts.isPropertyDeclaration(m)) {
          if (m.type) typed(p, m.type, !!m.questionToken)
          else if (
            ts.isPropertyDeclaration(m) &&
            m.initializer &&
            (ts.isLiteralExpression(m.initializer) ||
              m.initializer.kind === ts.SyntaxKind.TrueKeyword ||
              m.initializer.kind === ts.SyntaxKind.FalseKeyword)
          ) {
            add(p, m.initializer)
          }
        } else if (ts.isMethodSignature(m) || ts.isMethodDeclaration(m)) {
          add(
            p,
            m,
            !!m.questionToken,
            ts.isMethodDeclaration(m) ? (m.body?.getStart(sf) ?? m.end) : m.end
          )
          params(m, p)
        }
      }
    }

    function typed(p: string, n: ts.TypeNode, optional = false) {
      add(p, n, optional)
      if (ts.isTypeLiteralNode(n)) members(n.members, p)
    }

    function params(n: ts.SignatureDeclaration, p: string) {
      for (const param of n.parameters) {
        if (param.type) {
          typed(
            (p ? p + '.' : '') + param.name.getText(sf),
            param.type,
            !!param.questionToken || !!param.initializer
          )
        }
      }
      if (n.type) typed((p ? p + '.' : '') + 'return', n.type)
    }

    if (ts.isFunctionDeclaration(decl)) params(decl, '')
    if (ts.isClassDeclaration(decl) || ts.isInterfaceDeclaration(decl)) {
      members(decl.members, '')
      for (const clause of decl.heritageClauses ?? []) {
        for (const type of clause.types) add('extends/implements', type)
      }
    }
    if (ts.isTypeAliasDeclaration(decl)) {
      if (ts.isTypeLiteralNode(decl.type)) members(decl.type.members, '')
      else {
        add(name, decl.type)
        function variants(type: ts.TypeNode) {
          if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) {
            type.types.forEach(variants)
            return
          }
          if (ts.isParenthesizedTypeNode(type)) {
            variants(type.type)
            return
          }
          if (ts.isTypeLiteralNode(type)) {
            const tag = type.members.find(
              (m): m is ts.PropertySignature =>
                ts.isPropertySignature(m) && !!m.type && ts.isLiteralTypeNode(m.type)
            )
            members(type.members, tag ? tag.name.getText(sf) + '=' + tag.type!.getText(sf) : '')
          }
        }
        variants(decl.type)
      }
    }
    if (ts.isVariableDeclaration(decl)) {
      if (decl.type) typed(name, decl.type)
      if (
        decl.initializer &&
        (ts.isLiteralExpression(decl.initializer) ||
          [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(decl.initializer.kind))
      ) {
        add('value', decl.initializer)
      }
    }
    if (ts.isEnumDeclaration(decl)) {
      for (const e of decl.members) {
        const value = checker.getConstantValue(e)
        if (value !== undefined) {
          fields.push({
            path: e.name.getText(sf),
            text: JSON.stringify(value),
            optional: false,
            links: [],
            values: [JSON.stringify(value)]
          })
        }
      }
    }

    const sym = decl.name ? checker.getSymbolAtLocation(decl.name) : undefined
    const summary = sym ? extractSymbolDocSummary(sym, decl, checker) : ''

    const first = sf.statements[0]
    const fileDoc =
      first &&
      ts
        .getJSDocCommentsAndTags(first)
        .filter(ts.isJSDoc)
        .find((d) => d.tags?.some((t) => t.tagName.text === 'packageDocumentation'))
    const tag = fileDoc?.tags?.find((t) => t.tagName.text === 'group')
    const group = ts.getTextOfJSDocComment(tag?.comment) ?? ''

    pages.set(id, {
      id,
      moduleId,
      name,
      summary,
      file,
      group,
      line: sf.getLineAndCharacterOfPosition(decl.name!.getStart(sf)).line + 1,
      character: sf.getLineAndCharacterOfPosition(decl.name!.getStart(sf)).character,
      kind: ts.SyntaxKind[decl.kind],
      fields,
      route,
      referencedBy: []
    })
  }

  return pages
}

export function linkTypeReferences(allPages: Map<string, TypePage>): TypePage[] {
  for (const p of allPages.values()) {
    for (const f of p.fields) {
      for (const id of new Set(f.links.map((l) => l.id))) {
        allPages.get(id)?.referencedBy.push({
          id: p.id,
          name: p.name,
          path: f.path,
          href: `${p.route}.html#${encodeURIComponent(fieldAnchor(f.path))}`
        })
      }
    }
  }
  return [...allPages.values()].sort((a, b) => compareStrings(a.id, b.id))
}

export function analyzeTsModule(
  root: string,
  mod: ScanEntry,
  sourceUrl: (file: string, line: number) => string,
  options?: { includeTypes?: boolean | undefined }
): { apis: ModuleApi[]; types: TypePage[] } {
  if (mod.kind !== 'ts' || !mod.hasPublicExports || mod.entries.length === 0) {
    return { apis: [], types: [] }
  }
  const program = createProgramForEntry(root, mod)
  if (!program) return { apis: [], types: [] }
  const checker = program.getTypeChecker()

  const seenDeclKeys = new Set<string>()
  const rawApis: Array<{
    exportName: string
    decl: Declaration
    file: string
    line: number
    summary: string
    signature: string
    kind: ModuleApiKind
  }> = []

  for (const entryRel of mod.entries) {
    const barrel = program.getSourceFile(join(root, entryRel))
    const moduleSymbol = barrel && checker.getSymbolAtLocation(barrel)
    if (!moduleSymbol) continue
    for (const expSym of checker.getExportsOfModule(moduleSymbol)) {
      const targetSym =
        expSym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(expSym) : expSym
      const decl = targetSym.declarations?.find(supported)
      if (!decl || !decl.name) continue
      const full = resolve(decl.getSourceFile().fileName)
      if (!full.startsWith(root + sep)) continue
      const file = relative(root, full).split(sep).join('/')
      if (file.split('/').some((seg) => ['node_modules', 'dist', 'build', 'out'].includes(seg))) {
        continue
      }
      const sf = decl.getSourceFile()
      const pos = sf.getLineAndCharacterOfPosition(decl.name.getStart(sf))
      const line = pos.line + 1
      const declKey = `${file}:${line}:${pos.character}:${expSym.name}`
      if (seenDeclKeys.has(declKey)) continue
      seenDeclKeys.add(declKey)
      rawApis.push({
        exportName: expSym.name,
        decl,
        file,
        line,
        summary:
          extractSymbolDocSummary(targetSym, decl, checker) ||
          extractSymbolDocSummary(expSym, decl, checker),
        signature: formatDeclarationSignature(decl, sf, checker),
        kind: declarationApiKind(decl)
      })
    }
  }

  const nameCounts = new Map<string, number>()
  for (const item of rawApis) {
    nameCounts.set(item.exportName, (nameCounts.get(item.exportName) ?? 0) + 1)
  }

  const apis: ModuleApi[] = rawApis
    .map((item) => {
      const collides = (nameCounts.get(item.exportName) ?? 0) > 1
      const fileStem = item.file.replace(/\.[cm]?tsx?$/, '')
      const id = collides
        ? `${mod.name}#${fileStem}:${item.exportName}`
        : `${mod.name}#${item.exportName}`
      return {
        id,
        name: item.exportName,
        kind: item.kind,
        signature: item.signature,
        summary: item.summary,
        file: item.file,
        line: item.line,
        sourceUrl: sourceUrl(item.file, item.line)
      }
    })
    .sort((a, b) => compareStrings(a.id, b.id))

  if (options?.includeTypes === false) {
    return { apis, types: [] }
  }

  const pages = extractTypePagesFromDeclarations(
    root,
    mod.id,
    program,
    rawApis.map((item) => item.decl)
  )
  return {
    apis,
    types: [...pages.values()].sort((a, b) => compareStrings(a.id, b.id))
  }
}

export function typeCatalog(
  root: string,
  scan: Array<
    Pick<ScanEntry, 'manifest' | 'entry' | 'tsconfig'> & {
      id?: string | undefined
      kind?: 'ts' | 'go' | undefined
      entries?: string[] | undefined
    }
  >,
  starts: TypeCatalogStart[][]
): TypePage[] {
  const allPages = new Map<string, TypePage>()
  for (const [i, rawEntry] of scan.entries()) {
    const entryStarts = starts[i] ?? []
    if (entryStarts.length === 0) continue
    const entries = rawEntry.entries ?? [rawEntry.entry]
    if (entries.length === 0 || !rawEntry.tsconfig) continue
    const normalized: ScanEntry = {
      id: rawEntry.id ?? dirname(rawEntry.manifest).replaceAll('/', '-') ?? 'pkg',
      c4Id: 'pkg',
      name: rawEntry.manifest,
      kind: rawEntry.kind ?? 'ts',
      domain: 'packages',
      dir: dirname(rawEntry.manifest),
      manifest: rawEntry.manifest,
      entry: rawEntry.entry,
      entries,
      tsconfig: rawEntry.tsconfig,
      hasPublicExports: true,
      documents: [],
      sources: []
    }
    const program = createProgramForEntry(root, normalized)
    if (!program) continue
    const checker = program.getTypeChecker()
    const exports = entries.flatMap((file) => {
      const barrel = program.getSourceFile(join(root, file))
      const moduleSymbol = barrel && checker.getSymbolAtLocation(barrel)
      return moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : []
    })
    const seeds: Declaration[] = []
    for (const start of entryStarts) {
      const declarations = exports
        .filter((symbol) => symbol.name === start.name)
        .flatMap((symbol) => {
          const target =
            symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
          return target.declarations ?? []
        })
      const matched = declarations.find((d): d is Declaration => {
        if (!supported(d) || !d.name) return false
        const sf = d.getSourceFile()
        const loc = sf.getLineAndCharacterOfPosition(d.name.getStart(sf))
        return (
          relative(root, sf.fileName).split(sep).join('/') === start.file &&
          loc.line + 1 === start.line &&
          (start.character === undefined || start.character === loc.character)
        )
      })
      if (matched) seeds.push(matched)
    }
    const pkgDir = dirname(rawEntry.manifest)
    for (const [id, page] of extractTypePagesFromDeclarations(
      root,
      normalized.id,
      program,
      seeds
    )) {
      if (!allPages.has(id) || pkgDir === '.' || page.file.startsWith(pkgDir + '/')) {
        allPages.set(id, page)
      }
    }
  }
  return linkTypeReferences(allPages)
}
