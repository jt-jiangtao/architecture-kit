import { z } from 'zod'

export const DEFAULT_ARCHITECTURE_FORBID_PATTERNS = Object.freeze([
  '\\b(?:ACT|CHAT)-\\d+\\b',
  'artifacts/test-reports/',
  'openspec/changes/',
  '未新增.*单元测试'
])

export const REFERENCE_DOC_FILENAMES = Object.freeze([
  'README.md',
  'ui-component-interfaces.md',
  'workbench-ui-interfaces.md',
  'workbench-interfaces.md',
  'plugin-catalog-and-tools.md',
  'platform-and-contracts-api.md',
  'source-file-inventory.md'
] as const)

export const REFERENCE_DIGEST_HEADER_PREFIX = '<!-- architecture-kit-source-digest: '

export const ArchitectureDocsPolicySchema = z.strictObject({
  maxArchitectureLines: z.number().int().positive().default(200),
  maxLayer2AgentsLines: z.number().int().positive().default(120),
  maxRootAgentsLines: z.number().int().positive().default(250),
  forbidPatterns: z
    .array(z.string().min(1))
    .default(() => [...DEFAULT_ARCHITECTURE_FORBID_PATTERNS]),
  requirePublicPackageSummary: z.boolean().default(false),
  requireAllModuleArchitectureDocs: z.boolean().default(false),
  verifyInlineCodePaths: z.boolean().default(false),
  checkReadmeSludge: z.boolean().default(false),
  referenceDocsDir: z.string().min(1).optional()
})

export const DEFAULT_ARCHITECTURE_DOCS_POLICY: z.infer<typeof ArchitectureDocsPolicySchema> =
  Object.freeze({
    maxArchitectureLines: 200,
    maxLayer2AgentsLines: 120,
    maxRootAgentsLines: 250,
    forbidPatterns: [...DEFAULT_ARCHITECTURE_FORBID_PATTERNS],
    requirePublicPackageSummary: false,
    requireAllModuleArchitectureDocs: false,
    verifyInlineCodePaths: false,
    checkReadmeSludge: false
  })

export const ModuleSubpathSchema = z.object({
  subpath: z.string(),
  target: z.string(),
  source: z.string().nullable(),
  conditions: z.array(z.string())
})

export const ModuleApiKindSchema = z.enum([
  'function',
  'interface',
  'type',
  'class',
  'variable',
  'enum',
  'struct'
])

export const ModuleApiSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: ModuleApiKindSchema,
  signature: z.string(),
  summary: z.string(),
  file: z.string(),
  line: z.number(),
  sourceUrl: z.string(),
  subpath: z.string().optional()
})

export const ModuleRuleBindingSchema = z.object({
  id: z.string(),
  kind: z.enum(['layer', 'gate-builtin', 'gate-command', 'agents-md']),
  source: z.string(),
  patterns: z.array(z.string()),
  summary: z.string(),
  verifyCommand: z.string()
})

export const TypeFieldSchema = z.object({
  path: z.string(),
  optional: z.boolean(),
  text: z.string(),
  values: z.array(z.string()),
  links: z.array(z.object({ start: z.number(), end: z.number(), id: z.string() }))
})

export const TypePageSchema = z.object({
  id: z.string(),
  moduleId: z.string(),
  name: z.string(),
  summary: z.string(),
  file: z.string(),
  line: z.number(),
  character: z.number(),
  kind: z.string(),
  group: z.string(),
  route: z.string(),
  fields: z.array(TypeFieldSchema),
  referencedBy: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      path: z.string(),
      href: z.string()
    })
  )
})

export const PluginToolPropertySchema = z.object({
  name: z.string(),
  type: z.string(),
  required: z.boolean(),
  constraints: z.string().optional(),
  description: z.string().optional()
})

export const PluginToolSpecSchema = z.object({
  id: z.string(),
  modelName: z.string().optional(),
  version: z.number().optional(),
  description: z.string(),
  risk: z.string().optional(),
  timeoutMs: z.number().optional(),
  sideEffects: z.string().optional(),
  requiredParams: z.array(z.string()).default([]),
  properties: z.array(PluginToolPropertySchema).default([])
})

export const PluginManifestDetailsSchema = z.object({
  kind: z.enum(['native-plugin', 'session-renderer']),
  pluginId: z.string(),
  version: z.string(),
  entry: z.string().optional(),
  catalogFile: z.string().optional(),
  providesTo: z.array(z.string()).default([]),
  placement: z
    .object({
      locations: z.array(z.string()),
      preferred: z.string().optional()
    })
    .optional(),
  activation: z.array(z.string()).default([]),
  requires: z.array(z.string()).default([]),
  contributions: z
    .array(
      z.object({
        kind: z.string(),
        id: z.string(),
        modelName: z.string().optional()
      })
    )
    .default([]),
  contextProviders: z
    .array(
      z.object({
        id: z.string(),
        kinds: z.array(z.string()),
        maxOutputBytes: z.number().optional(),
        capability: z.string().optional()
      })
    )
    .default([]),
  tools: z.array(PluginToolSpecSchema).default([]),
  skills: z.array(z.string()).default([]),
  sessionViews: z
    .array(
      z.object({
        id: z.string(),
        slot: z.string().optional(),
        titleKey: z.string().optional(),
        entry: z.string().optional()
      })
    )
    .default([])
})

export const ArchitectureModuleNodeSchema = z.object({
  id: z.string(),
  c4Id: z.string(),
  name: z.string(),
  title: z.string(),
  kind: z.enum(['ts', 'go']),
  domain: z.string(),
  dir: z.string(),
  manifest: z.string(),
  summary: z.string(),
  hasPublicExports: z.boolean(),
  subpaths: z.array(ModuleSubpathSchema),
  apis: z.array(ModuleApiSchema),
  typeIds: z.array(z.string()),
  dependsOn: z.array(z.string()),
  usedBy: z.array(z.string()),
  rules: z.array(ModuleRuleBindingSchema),
  verifyCommands: z.array(z.string()),
  architectureDoc: z.string().optional(),
  agentsDoc: z.string().optional(),
  documents: z.array(z.string()),
  sources: z.array(z.string()).default([]),
  pluginDetails: PluginManifestDetailsSchema.optional()
})

export const ArchitectureDomainSchema = z.object({
  id: z.string(),
  c4Id: z.string(),
  title: z.string(),
  moduleIds: z.array(z.string())
})

export const ArchitectureRelationSchema = z.object({
  from: z.string(),
  to: z.string(),
  kinds: z.array(z.enum(['import', 'dependency', 'go-require'])),
  sampleFile: z.string().optional()
})

export const ArchitectureDocKindSchema = z.enum([
  'architecture',
  'sub-architecture',
  'agents',
  'adr',
  'system'
])

export const ArchitectureDocSchema = z.object({
  id: z.string(),
  moduleId: z.string().nullable(),
  kind: ArchitectureDocKindSchema,
  file: z.string(),
  route: z.string(),
  title: z.string(),
  summary: z.string(),
  lineCount: z.number(),
  headings: z.array(z.string()),
  body: z.string()
})

export const ArchitectureDecisionSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  file: z.string(),
  route: z.string(),
  summary: z.string(),
  body: z.string()
})

export const ArchitectureGraphSchema = z.object({
  schemaVersion: z.literal(2),
  mode: z.enum(['preview', 'commit']),
  revision: z.string(),
  dirty: z.boolean(),
  repository: z.string().optional(),
  sourceDigest: z.string().optional(),
  domains: z.array(ArchitectureDomainSchema),
  modules: z.array(ArchitectureModuleNodeSchema),
  relations: z.array(ArchitectureRelationSchema),
  types: z.array(TypePageSchema),
  documents: z.array(ArchitectureDocSchema),
  decisions: z.array(ArchitectureDecisionSchema),
  rules: z.array(ModuleRuleBindingSchema).default([]),
  modelDsl: z.string()
})

export const ArchitectureDocRuleIdSchema = z.enum([
  'legacy-doc-filename',
  'architecture-doc-line-budget',
  'agents-doc-line-budget',
  'no-changelog-sludge',
  'no-leaf-component-doc-sprawl',
  'broken-doc-code-link',
  'public-module-missing-summary',
  'missing-module-architecture-doc',
  'broken-inline-code-path',
  'stale-reference-doc'
])

export const ArchitectureDocFindingSchema = z.object({
  ruleId: ArchitectureDocRuleIdSchema,
  severity: z.enum(['error', 'warning']),
  file: z.string(),
  line: z.number().optional(),
  message: z.string()
})

export const ArchitectureCheckResultSchema = z.object({
  schemaVersion: z.literal(2),
  ok: z.boolean(),
  checkedFiles: z.number(),
  findings: z.array(ArchitectureDocFindingSchema)
})

export const ChangeContextModuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string(),
  dir: z.string(),
  summary: z.string(),
  matchedPaths: z.array(z.string()),
  dependsOn: z.array(z.string()),
  usedBy: z.array(z.string()),
  architectureDoc: z.string().optional(),
  agentsDoc: z.string().optional(),
  documents: z.array(z.string()),
  exportedSymbolsInMatchedPaths: z.array(z.string())
})

export const MatchedRuleBindingSchema = ModuleRuleBindingSchema.extend({
  matchedPaths: z.array(z.string())
})

export const ChangeContextResultSchema = z.object({
  schemaVersion: z.literal(2),
  revision: z.string(),
  paths: z.array(z.string()),
  modules: z.array(ChangeContextModuleSchema),
  applicableRules: z.array(MatchedRuleBindingSchema),
  verifyCommands: z.array(z.string()),
  unmappedPaths: z.array(z.string())
})

export const ArchitectureSearchKindSchema = z.enum([
  'all',
  'module',
  'api',
  'type',
  'doc',
  'adr',
  'rule'
])

export const ArchitectureSearchHitSchema = z.object({
  kind: z.enum(['module', 'api', 'type', 'doc', 'adr', 'rule']),
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  moduleId: z.string().optional(),
  file: z.string().optional(),
  line: z.number().optional(),
  route: z.string().optional()
})

export const ArchitectureSearchResultSchema = z.object({
  query: z.string(),
  total: z.number(),
  hits: z.array(ArchitectureSearchHitSchema)
})

export type ArchitectureDocsPolicy = z.infer<typeof ArchitectureDocsPolicySchema>
export type PluginToolProperty = z.infer<typeof PluginToolPropertySchema>
export type PluginToolSpec = z.infer<typeof PluginToolSpecSchema>
export type PluginManifestDetails = z.infer<typeof PluginManifestDetailsSchema>
export type ModuleSubpath = z.infer<typeof ModuleSubpathSchema>
export type ModuleApiKind = z.infer<typeof ModuleApiKindSchema>
export type ModuleApi = z.infer<typeof ModuleApiSchema>
export type ModuleRuleBinding = z.infer<typeof ModuleRuleBindingSchema>
export type TypeField = z.infer<typeof TypeFieldSchema>
export type TypePage = z.infer<typeof TypePageSchema>
export type ArchitectureModuleNode = z.infer<typeof ArchitectureModuleNodeSchema>
export type ArchitectureDomain = z.infer<typeof ArchitectureDomainSchema>
export type ArchitectureRelation = z.infer<typeof ArchitectureRelationSchema>
export type ArchitectureDocKind = z.infer<typeof ArchitectureDocKindSchema>
export type ArchitectureDoc = z.infer<typeof ArchitectureDocSchema>
export type ArchitectureDecision = z.infer<typeof ArchitectureDecisionSchema>
export type ArchitectureGraph = z.infer<typeof ArchitectureGraphSchema>
export type ArchitectureDocRuleId = z.infer<typeof ArchitectureDocRuleIdSchema>
export type ArchitectureDocFinding = z.infer<typeof ArchitectureDocFindingSchema>
export type ArchitectureCheckResult = z.infer<typeof ArchitectureCheckResultSchema>
export type ChangeContextModule = z.infer<typeof ChangeContextModuleSchema>
export type MatchedRuleBinding = z.infer<typeof MatchedRuleBindingSchema>
export type ChangeContextResult = z.infer<typeof ChangeContextResultSchema>
export type ArchitectureSearchKind = z.infer<typeof ArchitectureSearchKindSchema>
export type ArchitectureSearchHit = z.infer<typeof ArchitectureSearchHitSchema>
export type ArchitectureSearchResult = z.infer<typeof ArchitectureSearchResultSchema>

export interface ArchitectureIndexResult {
  schemaVersion: 1
  modules: Array<{
    package: string
    subpath: string
    conditions: string[]
    target: string
    sourceRef: string
    unresolved: boolean
  }>
  sources: Array<{
    file: string
    package: string
    subpath: string
    conditions: string[]
  }>
}
