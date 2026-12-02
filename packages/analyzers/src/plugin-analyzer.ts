import { existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import ts from 'typescript'
import {
  compareStrings,
  type PluginManifestDetails,
  type PluginToolProperty,
  type PluginToolSpec
} from '@architecture-kit/core-ir'
import type { ScanEntry } from '@architecture-kit/ports'

type StaticValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | StaticValue[]
  | { [key: string]: StaticValue }

function unwrapExpression(expr: ts.Expression): ts.Expression {
  let cur = expr
  while (
    ts.isParenthesizedExpression(cur) ||
    ts.isAsExpression(cur) ||
    ts.isSatisfiesExpression(cur) ||
    ts.isNonNullExpression(cur)
  ) {
    cur = cur.expression
  }
  return cur
}

function propKeyName(name: ts.PropertyName, sf: ts.SourceFile): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return name.getText(sf)
}

function computeQualifiedToolIdentity(
  target: string,
  pluginId: string,
  operation: string
): { id: string; modelName: string; capabilityId: string } {
  const capabilityId = `${pluginId}/${operation.replaceAll('.', '/')}`
  const id = `tools/${target}/${capabilityId}`
  return { id, modelName: capabilityId.replace(/[/_]/g, '-'), capabilityId }
}

function collectTopLevelBindings(sf: ts.SourceFile): {
  vars: Map<string, ts.Expression>
  funcs: Map<string, ts.FunctionDeclaration>
  imports: Map<string, { spec: string; exportedName: string }>
} {
  const vars = new Map<string, ts.Expression>()
  const funcs = new Map<string, ts.FunctionDeclaration>()
  const imports = new Map<string, { spec: string; exportedName: string }>()

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          vars.set(decl.name.text, decl.initializer)
        }
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      funcs.set(stmt.name.text, stmt)
    } else if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      stmt.importClause?.namedBindings &&
      ts.isNamedImports(stmt.importClause.namedBindings)
    ) {
      const spec = stmt.moduleSpecifier.text
      for (const el of stmt.importClause.namedBindings.elements) {
        if (el.isTypeOnly) continue
        const localName = el.name.text
        const exportedName = el.propertyName ? el.propertyName.text : localName
        imports.set(localName, { spec, exportedName })
      }
    }
  }
  return { vars, funcs, imports }
}

async function parseSourceFileCached(
  absPath: string,
  cache: Map<string, ts.SourceFile | null>
): Promise<ts.SourceFile | null> {
  if (cache.has(absPath)) return cache.get(absPath)!
  if (!existsSync(absPath)) {
    cache.set(absPath, null)
    return null
  }
  try {
    const text = await readFile(absPath, 'utf8')
    const sf = ts.createSourceFile(absPath, text, ts.ScriptTarget.ESNext, true)
    cache.set(absPath, sf)
    return sf
  } catch {
    cache.set(absPath, null)
    return null
  }
}

async function resolveRelativeTsPath(fromAbsFile: string, spec: string): Promise<string | null> {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return null
  const baseDir = dirname(fromAbsFile)
  const stem = spec.replace(/\.[cm]?[jt]s$/, '')
  for (const ext of ['.ts', '.tsx', '.mts', '.js', '.mjs']) {
    const candidate = join(baseDir, `${stem}${ext}`)
    if (existsSync(candidate)) return candidate
  }
  return null
}

async function evalAst(
  rawExpr: ts.Expression,
  sf: ts.SourceFile,
  env: ReadonlyMap<string, StaticValue>,
  sfCache: Map<string, ts.SourceFile | null>,
  depth = 0
): Promise<StaticValue> {
  if (depth > 16) return undefined
  const expr = unwrapExpression(rawExpr)

  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text
  }
  if (ts.isNumericLiteral(expr)) {
    return Number(expr.text.replaceAll('_', ''))
  }
  if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.MinusToken) {
    const inner = await evalAst(expr.operand, sf, env, sfCache, depth + 1)
    return typeof inner === 'number' ? -inner : undefined
  }
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false
  if (expr.kind === ts.SyntaxKind.NullKeyword) return null

  if (ts.isTemplateExpression(expr)) {
    let out = expr.head.text
    for (const span of expr.templateSpans) {
      const val = await evalAst(span.expression, sf, env, sfCache, depth + 1)
      out += val !== undefined && val !== null ? String(val) : span.expression.getText(sf)
      out += span.literal.text
    }
    return out
  }

  if (ts.isRegularExpressionLiteral(expr)) {
    return expr.text
  }

  if (ts.isIdentifier(expr)) {
    if (env.has(expr.text)) return env.get(expr.text)
    const bindings = collectTopLevelBindings(sf)
    const localInit = bindings.vars.get(expr.text)
    if (localInit) {
      return evalAst(localInit, sf, env, sfCache, depth + 1)
    }
    const imp = bindings.imports.get(expr.text)
    if (imp) {
      const targetAbs = await resolveRelativeTsPath(sf.fileName, imp.spec)
      if (targetAbs) {
        const targetSf = await parseSourceFileCached(targetAbs, sfCache)
        if (targetSf) {
          const targetBindings = collectTopLevelBindings(targetSf)
          const exportedInit = targetBindings.vars.get(imp.exportedName)
          if (exportedInit) {
            return evalAst(exportedInit, targetSf, new Map(), sfCache, depth + 1)
          }
        }
      }
    }
    return expr.text
  }

  if (ts.isPropertyAccessExpression(expr)) {
    const target = await evalAst(expr.expression, sf, env, sfCache, depth + 1)
    if (target && typeof target === 'object' && !Array.isArray(target)) {
      const val = target[expr.name.text]
      if (val !== undefined) return val
    }
    return expr.getText(sf)
  }

  if (ts.isArrayLiteralExpression(expr)) {
    const arr: StaticValue[] = []
    for (const el of expr.elements) {
      if (ts.isSpreadElement(el)) {
        const spreadVal = await evalAst(el.expression, sf, env, sfCache, depth + 1)
        if (Array.isArray(spreadVal)) arr.push(...spreadVal)
      } else {
        arr.push(await evalAst(el, sf, env, sfCache, depth + 1))
      }
    }
    return arr
  }

  if (ts.isObjectLiteralExpression(expr)) {
    const obj: Record<string, StaticValue> = {}
    for (const prop of expr.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const key = propKeyName(prop.name, sf)
        if (key !== undefined) {
          obj[key] = await evalAst(prop.initializer, sf, env, sfCache, depth + 1)
        }
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const key = prop.name.text
        obj[key] = await evalAst(prop.name, sf, env, sfCache, depth + 1)
      } else if (ts.isSpreadAssignment(prop)) {
        const spreadVal = await evalAst(prop.expression, sf, env, sfCache, depth + 1)
        if (spreadVal && typeof spreadVal === 'object' && !Array.isArray(spreadVal)) {
          Object.assign(obj, spreadVal)
        }
      }
    }
    return obj
  }

  if (ts.isCallExpression(expr)) {
    // Pattern A: (<array>).map(param => ...)
    if (ts.isPropertyAccessExpression(expr.expression) && expr.expression.name.text === 'map') {
      const receiver = await evalAst(expr.expression.expression, sf, env, sfCache, depth + 1)
      const fnArg = expr.arguments[0]
      if (
        Array.isArray(receiver) &&
        fnArg &&
        (ts.isArrowFunction(fnArg) || ts.isFunctionExpression(fnArg))
      ) {
        const mapped: StaticValue[] = []
        const param = fnArg.parameters[0]
        for (const item of receiver) {
          const nextEnv = new Map(env)
          if (param) {
            if (ts.isIdentifier(param.name)) {
              nextEnv.set(param.name.text, item)
            } else if (
              ts.isObjectBindingPattern(param.name) &&
              item &&
              typeof item === 'object' &&
              !Array.isArray(item)
            ) {
              for (const bEl of param.name.elements) {
                if (ts.isIdentifier(bEl.name)) {
                  const propKey =
                    bEl.propertyName && ts.isIdentifier(bEl.propertyName)
                      ? bEl.propertyName.text
                      : bEl.name.text
                  nextEnv.set(bEl.name.text, item[propKey])
                }
              }
            }
          }
          const bodyVal = await evalFunctionBody(fnArg.body, sf, nextEnv, sfCache, depth + 1)
          if (bodyVal !== undefined) mapped.push(bodyVal)
        }
        return mapped
      }
    }

    // Pattern B: createToolIdentity(target, pluginId, operation)
    if (ts.isIdentifier(expr.expression)) {
      const callee = expr.expression.text
      if (callee === 'createToolIdentity' && expr.arguments.length >= 3) {
        const target = await evalAst(expr.arguments[0]!, sf, env, sfCache, depth + 1)
        const pluginId = await evalAst(expr.arguments[1]!, sf, env, sfCache, depth + 1)
        const operation = await evalAst(expr.arguments[2]!, sf, env, sfCache, depth + 1)
        if (
          typeof target === 'string' &&
          typeof pluginId === 'string' &&
          typeof operation === 'string'
        ) {
          return computeQualifiedToolIdentity(target, pluginId, operation)
        }
      }

      if (callee === 'createCloudConnectorStatusCatalog' && expr.arguments[0]) {
        const opts = await evalAst(expr.arguments[0], sf, env, sfCache, depth + 1)
        if (opts && typeof opts === 'object' && !Array.isArray(opts)) {
          const pluginId = typeof opts.pluginId === 'string' ? opts.pluginId : 'connector'
          const description = typeof opts.description === 'string' ? opts.description : ''
          const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 10_000
          const identity = computeQualifiedToolIdentity('cloud', pluginId, 'connection.status')
          return {
            tools: [
              {
                id: identity.id,
                version: 1,
                modelName: identity.modelName,
                description,
                inputSchema: { type: 'object', properties: {} },
                risk: 'low',
                sideEffects: { filesystem: 'none', network: true },
                timeoutMs
              }
            ],
            skills: []
          }
        }
      }

      // Pattern C: Local helper function returning an object literal (e.g. createSearchDefinition())
      const bindings = collectTopLevelBindings(sf)
      const fnDecl = bindings.funcs.get(callee)
      if (fnDecl?.body) {
        const nextEnv = new Map(env)
        for (let i = 0; i < fnDecl.parameters.length; i += 1) {
          const p = fnDecl.parameters[i]!
          if (!ts.isIdentifier(p.name)) continue
          const argExpr = expr.arguments[i] ?? p.initializer
          if (argExpr) {
            nextEnv.set(p.name.text, await evalAst(argExpr, sf, env, sfCache, depth + 1))
          }
        }
        return evalFunctionBody(fnDecl.body, sf, nextEnv, sfCache, depth + 1)
      }
    }
  }

  return undefined
}

async function evalFunctionBody(
  body: ts.ConciseBody,
  sf: ts.SourceFile,
  env: Map<string, StaticValue>,
  sfCache: Map<string, ts.SourceFile | null>,
  depth: number
): Promise<StaticValue> {
  if (!ts.isBlock(body)) {
    return evalAst(body, sf, env, sfCache, depth + 1)
  }
  const localEnv = new Map(env)
  for (const stmt of body.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer) {
          localEnv.set(d.name.text, await evalAst(d.initializer, sf, localEnv, sfCache, depth + 1))
        }
      }
    } else if (ts.isReturnStatement(stmt) && stmt.expression) {
      return evalAst(stmt.expression, sf, localEnv, sfCache, depth + 1)
    }
  }
  return undefined
}

function formatSchemaPropertyConstraints(propObj: Record<string, StaticValue>): string | undefined {
  const parts: string[] = []
  if (Array.isArray(propObj.enum)) {
    parts.push(`enum: ${propObj.enum.map((v) => JSON.stringify(v)).join(' | ')}`)
  }
  if (propObj.const !== undefined) {
    parts.push(`const: ${JSON.stringify(propObj.const)}`)
  }
  for (const k of ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems']) {
    if (propObj[k] !== undefined) parts.push(`${k}=${String(propObj[k])}`)
  }
  if (propObj.uniqueItems === true) parts.push('uniqueItems')
  if (propObj.pattern !== undefined) parts.push(`pattern=${String(propObj.pattern)}`)
  if (
    propObj.items &&
    typeof propObj.items === 'object' &&
    !Array.isArray(propObj.items) &&
    propObj.items.properties &&
    typeof propObj.items.properties === 'object' &&
    !Array.isArray(propObj.items.properties)
  ) {
    const itemKeys = Object.keys(propObj.items.properties).sort(compareStrings)
    if (itemKeys.length > 0) parts.push(`itemFields={${itemKeys.join(', ')}}`)
  }
  return parts.length > 0 ? parts.join('; ') : undefined
}

function toPluginToolSpec(raw: StaticValue): PluginToolSpec | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id : ''
  if (!id) return null
  const modelName = typeof raw.modelName === 'string' ? raw.modelName : undefined
  const version = typeof raw.version === 'number' ? raw.version : undefined
  const description = typeof raw.description === 'string' ? raw.description : ''
  const risk = typeof raw.risk === 'string' ? raw.risk : undefined
  const timeoutMs = typeof raw.timeoutMs === 'number' ? raw.timeoutMs : undefined

  let sideEffects: string | undefined
  if (raw.sideEffects && typeof raw.sideEffects === 'object' && !Array.isArray(raw.sideEffects)) {
    const seParts: string[] = []
    for (const [k, v] of Object.entries(raw.sideEffects)) {
      if (v !== undefined) seParts.push(`${k}:${String(v)}`)
    }
    if (seParts.length > 0) sideEffects = seParts.join(', ')
  }

  const requiredParams: string[] = []
  const properties: PluginToolProperty[] = []
  if (raw.inputSchema && typeof raw.inputSchema === 'object' && !Array.isArray(raw.inputSchema)) {
    if (Array.isArray(raw.inputSchema.required)) {
      for (const r of raw.inputSchema.required) {
        if (typeof r === 'string') requiredParams.push(r)
      }
    }
    const reqSet = new Set(requiredParams)
    if (
      raw.inputSchema.properties &&
      typeof raw.inputSchema.properties === 'object' &&
      !Array.isArray(raw.inputSchema.properties)
    ) {
      for (const propName of Object.keys(raw.inputSchema.properties).sort(compareStrings)) {
        const propVal = raw.inputSchema.properties[propName]
        if (!propVal || typeof propVal !== 'object' || Array.isArray(propVal)) continue
        let propType = typeof propVal.type === 'string' ? propVal.type : 'unknown'
        if (
          propType === 'array' &&
          propVal.items &&
          typeof propVal.items === 'object' &&
          !Array.isArray(propVal.items) &&
          typeof propVal.items.type === 'string'
        ) {
          propType = `${propVal.items.type}[]`
        }
        const constraints = formatSchemaPropertyConstraints(propVal)
        const propDesc = typeof propVal.description === 'string' ? propVal.description : undefined
        properties.push({
          name: propName,
          type: propType,
          required: reqSet.has(propName),
          ...(constraints ? { constraints } : {}),
          ...(propDesc ? { description: propDesc } : {})
        })
      }
    }
  }

  return {
    id,
    ...(modelName !== undefined ? { modelName } : {}),
    ...(version !== undefined ? { version } : {}),
    description,
    ...(risk !== undefined ? { risk } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(sideEffects !== undefined ? { sideEffects } : {}),
    requiredParams: requiredParams.sort(compareStrings),
    properties
  }
}

function scanBundledSkillDocs(root: string, modDir: string): string[] {
  const skillsRoot = modDir === '.' ? join(root, 'skills') : join(root, modDir, 'skills')
  if (!existsSync(skillsRoot)) return []
  const found: string[] = []
  const walk = (absDir: string, relDir: string) => {
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      const nextRel = `${relDir}/${entry.name}`
      const nextAbs = join(absDir, entry.name)
      if (entry.isDirectory()) {
        walk(nextAbs, nextRel)
      } else if (entry.isFile() && entry.name === 'SKILL.md') {
        found.push(nextRel)
      }
    }
  }
  const baseRel = modDir === '.' ? 'skills' : posix.join(modDir, 'skills')
  walk(skillsRoot, baseRel)
  return found.sort(compareStrings)
}

export async function analyzePluginModule(
  root: string,
  mod: ScanEntry
): Promise<PluginManifestDetails | undefined> {
  const pluginJsonRel = mod.dir === '.' ? 'plugin.json' : posix.join(mod.dir, 'plugin.json')
  const sessionRendererRel =
    mod.dir === '.' ? 'session-renderer.json' : posix.join(mod.dir, 'session-renderer.json')

  const hasPluginJson = existsSync(join(root, pluginJsonRel))
  const hasSessionRendererJson = existsSync(join(root, sessionRendererRel))

  if (!hasPluginJson && !hasSessionRendererJson) {
    return undefined
  }

  const skills = scanBundledSkillDocs(root, mod.dir)

  if (hasSessionRendererJson && !hasPluginJson) {
    const raw = JSON.parse(await readFile(join(root, sessionRendererRel), 'utf8')) as Record<
      string,
      unknown
    >
    const pluginId = typeof raw.id === 'string' ? raw.id : mod.id
    const version = typeof raw.version === 'string' ? raw.version : '0.0.0'
    const rendererId = typeof raw.renderer === 'string' ? raw.renderer : undefined
    const uiEntryCandidate = posix.join(mod.dir, 'ui/contribution.ts')
    const entry = existsSync(join(root, uiEntryCandidate)) ? uiEntryCandidate : undefined
    const sessionViews: PluginManifestDetails['sessionViews'] = []
    if (rendererId) {
      let titleKey: string | undefined
      if (raw.localizations && typeof raw.localizations === 'object') {
        const zh = (raw.localizations as Record<string, Record<string, unknown>>)['zh-CN']
        const en = (raw.localizations as Record<string, Record<string, unknown>>)['en']
        const label =
          (typeof zh?.name === 'string' ? zh.name : undefined) ??
          (typeof en?.name === 'string' ? en.name : undefined)
        const desc =
          (typeof zh?.description === 'string' ? zh.description : undefined) ??
          (typeof en?.description === 'string' ? en.description : undefined)
        titleKey = label && desc ? `${label} — ${desc}` : (label ?? desc)
      }
      sessionViews.push({
        id: rendererId,
        slot: 'session-view',
        ...(titleKey ? { titleKey } : {}),
        ...(entry ? { entry } : {})
      })
    } else if (Array.isArray(raw.sessionViews)) {
      for (const sv of raw.sessionViews as Array<Record<string, unknown>>) {
        if (typeof sv?.id === 'string') {
          sessionViews.push({
            id: sv.id,
            ...(typeof sv.slot === 'string' ? { slot: sv.slot } : {}),
            ...(typeof sv.titleKey === 'string' ? { titleKey: sv.titleKey } : {}),
            ...(typeof sv.entry === 'string' ? { entry: sv.entry } : {})
          })
        }
      }
    }

    return {
      kind: 'session-renderer',
      pluginId,
      version,
      ...(entry ? { entry } : {}),
      providesTo: [],
      activation: [],
      requires: [],
      contributions: [],
      contextProviders: [],
      tools: [],
      skills,
      sessionViews
    }
  }

  const manifestRaw = JSON.parse(await readFile(join(root, pluginJsonRel), 'utf8')) as Record<
    string,
    unknown
  >
  const pluginId = typeof manifestRaw.id === 'string' ? manifestRaw.id : mod.id
  const version = typeof manifestRaw.version === 'string' ? manifestRaw.version : '0.0.0'
  const providesTo = Array.isArray(manifestRaw.providesTo)
    ? manifestRaw.providesTo.filter((x): x is string => typeof x === 'string')
    : []
  const activation = Array.isArray(manifestRaw.activation)
    ? manifestRaw.activation.filter((x): x is string => typeof x === 'string')
    : []
  const requires = Array.isArray(manifestRaw.requires)
    ? manifestRaw.requires.filter((x): x is string => typeof x === 'string')
    : []

  let placement: PluginManifestDetails['placement']
  if (manifestRaw.placement && typeof manifestRaw.placement === 'object') {
    const pObj = manifestRaw.placement as Record<string, unknown>
    const locations = Array.isArray(pObj.locations)
      ? pObj.locations.filter((x): x is string => typeof x === 'string')
      : []
    const preferred = typeof pObj.preferred === 'string' ? pObj.preferred : undefined
    placement = { locations, ...(preferred ? { preferred } : {}) }
  }

  const contributions: PluginManifestDetails['contributions'] = []
  if (Array.isArray(manifestRaw.contributions)) {
    for (const c of manifestRaw.contributions as Array<Record<string, unknown>>) {
      if (typeof c?.kind === 'string' && typeof c?.id === 'string') {
        contributions.push({
          kind: c.kind,
          id: c.id,
          ...(typeof c.modelName === 'string' ? { modelName: c.modelName } : {})
        })
      }
    }
  }

  const contextProviders: PluginManifestDetails['contextProviders'] = []
  if (Array.isArray(manifestRaw.contextProviders)) {
    for (const cp of manifestRaw.contextProviders as Array<Record<string, unknown>>) {
      if (typeof cp?.id === 'string') {
        const kinds = Array.isArray(cp.kinds)
          ? cp.kinds.filter((x): x is string => typeof x === 'string')
          : []
        contextProviders.push({
          id: cp.id,
          kinds,
          ...(typeof cp.maxOutputBytes === 'number' ? { maxOutputBytes: cp.maxOutputBytes } : {}),
          ...(typeof cp.capability === 'string' ? { capability: cp.capability } : {})
        })
      }
    }
  }

  const entrySrcCandidate = posix.join(mod.dir, 'src/extension.ts')
  const entry = existsSync(join(root, entrySrcCandidate))
    ? entrySrcCandidate
    : typeof manifestRaw.entry === 'string'
      ? posix.join(mod.dir, manifestRaw.entry.replace(/^\.\//, ''))
      : undefined

  const catalogSrcCandidate = posix.join(mod.dir, 'src/catalog.ts')
  const hasCatalogTs = existsSync(join(root, catalogSrcCandidate))
  const catalogFile = hasCatalogTs ? catalogSrcCandidate : undefined

  const tools: PluginToolSpec[] = []
  if (hasCatalogTs) {
    const sfCache = new Map<string, ts.SourceFile | null>()
    const absCatalog = join(root, catalogSrcCandidate)
    const sf = await parseSourceFileCached(absCatalog, sfCache)
    if (sf) {
      const bindings = collectTopLevelBindings(sf)
      const catalogExpr = bindings.vars.get('catalog')
      if (catalogExpr) {
        const evaluated = await evalAst(catalogExpr, sf, new Map(), sfCache, 0)
        if (
          evaluated &&
          typeof evaluated === 'object' &&
          !Array.isArray(evaluated) &&
          Array.isArray(evaluated.tools)
        ) {
          for (const rawTool of evaluated.tools) {
            const spec = toPluginToolSpec(rawTool)
            if (spec) tools.push(spec)
          }
        }
      }
    }
  }
  tools.sort((a, b) => compareStrings(a.id, b.id))

  return {
    kind: 'native-plugin',
    pluginId,
    version,
    ...(entry ? { entry } : {}),
    ...(catalogFile ? { catalogFile } : {}),
    providesTo,
    ...(placement ? { placement } : {}),
    activation,
    requires,
    contributions,
    contextProviders,
    tools,
    skills,
    sessionViews: []
  }
}
