# Clean-Slate Architecture Compiler, Doc Linter & Agent Context Design

- **Date:** 2026-12-02
- **Status:** Draft (pending user approval before `writing-plans`)
- **Target Repository:** `architecture-kit` (next consumer migration: `action-driver`)

## 1. Intent & Why

`architecture-kit` is a code-native architecture knowledge compiler and engineering governance toolkit. Empirical review of `architecture-kit` and its primary consumer `action-driver` showed that both the previous compiler assumptions and the repository documentation convention failed in practice:

1. **Unused Source Annotations (`0%` adoption):** The compiler required `@architecture`, `@decision`, `@uses`, and `@verifies` JSDoc tags to populate APIs, relations, and type catalogs. `action-driver` has zero such annotations, producing an empty knowledge graph (`apis: 0`, `types: 0`, `decisions: 0`, `relations: 0`), broken MCP queries, opaque `pkg_<hex>` URLs, and 71 sequential TypeDoc subprocess forks that threw away every unannotated export.
2. **Competing Conventions & Append-Only Ticket Sludge:** `action-driver` accumulated four overlapping documentation conventions (`AGENTS.md`, `ARCHITECTURE.md`, `*.architecture-kit.md`, `docs/architecture/*.md`). Worse, module `.architecture-kit.md` files grew up to 59 KB of append-only ticket receipts (`ACT-xxx`, `artifacts/test-reports/...`), while 150+ atomic UI components received boilerplate micro-files.
3. **Polyglot & Guardrail Blindness:** `action-driver`'s 7 Go modules (`go.mod`), standalone MCP servers (`mcp-servers/*`), plugin manifests (`plugin.json`), and 20+ enforced `layers.mjs` / `kit-gates.json` boundaries were invisible to the architecture graph.
4. **Slow, Heavy Bundler Pipeline:** Every `architecture generate` symlinked `node_modules` into `/tmp` and spawned `likec4 gen react` + `@rspress/core` Rspack builds just to wrap static HTML tables in 167 KB JS bundles.

We are executing a **clean-slate redesign** of the `architecture` subsystem with **zero backward compatibility for legacy source annotations, `LegacyModule` configs, TypeDoc subprocess workers, Rspress SSG builds, or `*.architecture-kit.*` filenames**.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Standardized Three-Artifact Repository Convention (Zero Proprietary Suffixes):**
   - **`AGENTS.md`** (root + Layer-2 domain directories): Actionable Do/Don't rules, stack/DI conventions, and verification commands natively auto-loaded by AI coding hosts (`<= 120` lines for Layer-2, `<= 250` lines for root).
   - **`ARCHITECTURE.md`** (module/subsystem root + `docs/architecture/*.md` system overviews): Matklad-style Codemap & Invariants (Purpose & Boundary, Core Concepts & Data Flow, Code Map, Key Invariants; `<= 200` lines; current state only).
   - **Standard Code Doc Comments (TSDoc / Go Doc) + `docs/adr/*.md`:** Contract semantics live directly on exported symbols in code; cross-cutting architectural decisions live in `docs/adr/*.md`.
2. **Mechanical Architecture Documentation Gate (`architecture check` + `gate` builtin `architecture-docs`):**
   - Reject any legacy `*.architecture-kit.*` files.
   - Enforce line budgets on `ARCHITECTURE.md` and `AGENTS.md`.
   - Reject ticket/changelog sludge patterns inside `ARCHITECTURE.md` (e.g., `\b(?:ACT|CHAT)-\d+\b`, `artifacts/test-reports/`, `openspec/changes/`, `未新增.*单元测试`).
   - Reject leaf-component `ARCHITECTURE.md` sprawl inside atomic UI/source subdirectories that are not module or Go-subpackage boundaries.
   - Verify that every relative file link in `ARCHITECTURE.md`, `AGENTS.md`, and `docs/adr/*.md` resolves to an existing repository file.
3. **Fast, Zero-Subprocess Code Fact Compiler (`architecture generate`):**
   - Discover **all** workspace modules automatically (TS workspace packages, Go `go.mod` modules, standalone `mcp-servers/*` packages, and `plugin.json` plugins — not just "opted-in" packages), honoring `pnpm-workspace.yaml` `!` exclusions and ignoring hidden tooling directories (`.agents/`, `.claude/`, `.codex/`, `.serena/`, `.superpowers/`, `.github/`, `.local/`).
   - Extract public TypeScript exports, signatures, TSDoc summaries, and nested `TypePage` catalogs **in-process via TypeScript Compiler API** (deleting `module-exports.ts` & `module-exports-worker.ts`).
   - Extract Go module metadata (`go.mod`), intra-repo `require` / Go import relations, and exported `type`/`func` declarations + Go doc comments in pure TypeScript (no `go` binary required).
   - Bind enforced architectural rules from `kit-gates.json` and `layers.mjs` + nearest `AGENTS.md` directly onto modules and file globs.
4. **Instant Zero-Bundler HTML Portal + SVG Dependency Maps (`output/site/`):**
   - Replace `@rspress/core` + `likec4 gen react` subprocesses with a pure, deterministic HTML5 + CSS + client-side instant search (`Cmd+K` / `/`) + inline clickable SVG dependency graph renderer (Domain Overview SVG on home page + 1-hop Upstream/Downstream Neighborhood SVG on each module page), plus exported `site/model.c4` LikeC4 DSL.
5. **Dual High-Signal Agent Interfaces (Static/CLI + MCP):**
   - **Static files:** Compact domain-grouped `site/llms.txt` (`<= 220` lines), complete `site/llms-full.txt`, and self-contained per-module agent briefing cards (`site/agent/index.json` + `site/agent/modules/<id>.md`).
   - **CLI:** `architecture context <paths...> [--json]` (works from published `current.json` or live workspace fallback) and `architecture check [--json]`.
   - **MCP (`architecture mcp`):** `get_change_context`, `search_architecture`, `list_modules`, `get_module`, `read_doc`, `lookup_symbol`, `lookup_type`.
6. **Internal Monorepo Hygiene:**
   - Enforce the 5-level DAG across all 13 workspace packages (`presets`, `flow-gate`, `agent-tooling` added to `tests/boundaries.test.mjs`), remove duplicate `renderArchitectureIndex`, delete legacy prototype fixtures (`playground/harness-cloud`, `playground/plugin-contracts-graph`), and keep `cleanup`, `gate`, `optimize`, `agent-tooling`, and `project-panel` green.

### Non-Goals
- Modifying `action-driver` in this task (`action-driver` migration follows immediately in the next task once `architecture-kit` ships the new compiler and `architecture check` gate).
- Splitting `cleanup`, `gate`, `optimize`, or `agent-tooling` into separate packages/repos.
- Adding any new npm dependencies to `package.json` / `pnpm-lock.yaml`. (**Builder's Call:** Remove the now-obsolete heavy dependencies `@rspress/core`, `typedoc`, `likec4`, and `@likec4/core` from root `package.json` and `packages/{analyzers,renderers}/package.json`, while keeping `react` and `react-dom` for `apps/project-panel` and `profiles/action-driver/probes`.)

### Anti-Goals
- **Zero legacy compatibility shims** for `@architecture`/`@decision`/`@uses`/`@verifies` tags, `LegacyModule` descriptors, `architectureModule` root config field, or `*.architecture-kit.*` files.
- **Zero LLM calls, network fetches, wall-clock timestamps, or absolute host paths** in generated architecture outputs.

---

## 3. Constraints & Architecture Boundaries

1. **Runtime & Compiler:** Node `>=22.20.0`, ESM (`"type": "module"`, `.js` relative specifiers), TypeScript 5.9.3 strict project references (`tsc -b`, `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`), zero new dependencies.
2. **5-Level Acyclic Package DAG (all 13 `packages/*` + 4 `apps/*` enforced by `tests/boundaries.test.mjs`):**
   - **Level 0 (`core-ir`, `presets`):** `core-ir` imports only `zod` and relative files; `presets` has zero `@architecture-kit/*` imports.
   - **Level 1 (`ports`):** imports only `@architecture-kit/core-ir` and relative files.
   - **Level 2 (`runtime`, `config`):** `runtime` imports only L0/L1 and `node:*`; `config` imports only L0/L1, `runtime`, `zod`, and `node:*`.
   - **Level 3 (`analyzers`, `renderers`, `flow-architecture`, `flow-cleanup`, `flow-optimize`, `flow-gate`, `agent-tooling`):** no sibling L3 imports (`renderers` never imports `typescript`, `likec4`, or `analyzers`; `flow-*` import only `core-ir`, `ports`, and `node:crypto`).
   - **Level 4 (`profile-action-driver`, `mcp-server`, `dev-server`):** compose L0–L3.
   - **Level 5 (`cli`, `project-panel`):** top-level composition roots.
3. **Preserved Non-Architecture Flows & Storage Pointer Contract:**
   - `cleanup`, `optimize`, `gate`, `agent`, `tools`, `skill`, `init`, `config validate|show` keep their exact CLI flags and exit codes (`0` complete/pass, `1` regression or standalone check findings, `2` invalid input/incomplete, `130` interrupted).
   - Round pointer `.architecture-kit/architecture/current.json` continues pointing to `<storage.root>/architecture/<runId>/<roundId>/<storage.output>/site/` with `index.html` at site root so external static previewers (`serveKitDocs` on port `4192` and `architecture watch --port 4192`) serve the new portal seamlessly.
   - Unlike the old git-clean-only `moduleGraph` (which crashed whenever a developer had uncommitted edits during `architecture generate`!), `architecture generate` works on **any** repository tree (recording `revision: <HEAD-sha>` + `dirty: boolean` from `git status --porcelain`, or `revision: 'uncommitted'` when not a git repo, and generating commit blob URLs when clean/origin exists or local relative `/sources/...` / repo-relative paths otherwise).

---

## 4. Approaches Considered

1. **Clean-Slate Standard Convention + In-Process TS/Go Compiler + Zero-Bundler Portal (Selected):** Delete JSDoc annotations, `LegacyModule`, TypeDoc subprocesses, Rspress SSG, and `*.architecture-kit.*`; standardize on `ARCHITECTURE.md` + `AGENTS.md` + `docs/adr/*.md` + standard TSDoc/Go Doc enforced by `architecture check`; compile full workspace graph + static HTML/SVG site + `llms.txt` + per-module agent cards + CLI `architecture context` + MCP tools in ~1–2s.
2. **Dual-Track Compatibility Layer (Rejected):** Keep `@architecture` annotations, `LegacyModule`, Rspress, and `.architecture-kit.md` alongside new logic. Rejected by user decision: adds complexity and leaves legacy anti-patterns alive right before migrating `action-driver`.
3. **Markdown-Only Static Linter Without AST/Dependency Graph (Rejected):** Validate `ARCHITECTURE.md` files without compiling exports, types, or import graphs. Rejected because agents still lose exact public API signatures, `TypePage` lookups, and `usedBy` impact analysis.

---

## 5. Detailed Design & Contracts

### 5.1 Configuration Contract (`@architecture-kit/config`, `@architecture-kit/ports`)

1. **`RootConfigSchema`:** Remove `architectureModule` and `LegacyModuleSchema`. Root config contains `schemaVersion: 1`, `storage`, `flows?`, `gate?`, `agent?`, `profile?`, `allowApply?`.
2. **`ArchitectureConfigSchema` (`flows.architecture`):**
   ```ts
   export const ArchitectureDocsPolicySchema = z.strictObject({
     maxArchitectureLines: z.number().int().positive().default(200),
     maxLayer2AgentsLines: z.number().int().positive().default(120),
     maxRootAgentsLines: z.number().int().positive().default(250),
     forbidPatterns: z.array(z.string()).default([
       '\\b(?:ACT|CHAT)-\\d+\\b',
       'artifacts/test-reports/',
       'openspec/changes/',
       '未新增.*单元测试'
     ]),
     requirePublicPackageSummary: z.boolean().default(false)
   })

   export const ArchitectureConfigSchema = z.strictObject({
     enabled: z.boolean(),
     outputs: distinctChoicesSchema('architecture.outputs', ['module-index', 'source-index'] as const),
     docsPolicy: ArchitectureDocsPolicySchema.optional()
   })
   ```
   Existing `{ "enabled": true, "outputs": ["module-index", "source-index"] }` in `profiles/action-driver/catalog/architecture.json` and `initConfig` defaults remain 100% valid with `docsPolicy` defaults applied automatically.
3. **Default Flow Fallback & Dogfooding (Builder's Call):**
   - If `architecture-kit.config.json` explicitly declares `flows.architecture: "<path>"`, `loadConfig` still validates that `<path>` exists and parses cleanly (preserving `tests/config.test.mjs`).
   - If `architecture-kit.config.json` omits `flows.architecture` and has no `profile` (such as `architecture-kit`'s own root config), `loadConfig(file, 'architecture')` applies default `{ enabled: true, outputs: ['module-index', 'source-index'], docsPolicy: defaultDocsPolicy }` instead of failing with `flow not registered`; it only fails if `flows.architecture.enabled === false` or the config file itself is missing.
   - Standalone `architecture check` and `architecture context <paths...>` also work in repositories without `architecture-kit.config.json` when `--config` is not passed (using `process.cwd()` + default `docsPolicy`).
   - `gate` builtin `"architecture-docs"` accepts optional `options` validated by `ArchitectureDocsPolicySchema.partial()` (falling back to `config.flows.architecture?.docsPolicy` or schema defaults), and is added to `architecture-kit`'s own `config/kit-gates.json` for self-dogfooding.

---

### 5.2 Core IR Schema v2 (`@architecture-kit/core-ir/src/architecture.ts`)

Replace the v1 single-component-rooted `ArchitectureGraphSchema` with a clean workspace-native v2 schema:

```ts
export const ModuleSubpathSchema = z.object({
  subpath: z.string(),
  target: z.string(),
  source: z.string().nullable(),
  conditions: z.array(z.string())
})

export const ModuleApiSchema = z.object({
  id: z.string(),               // e.g. '@action-driver/plugin-contracts#PluginManifest' or 'agent-platform#Service.Run'
  name: z.string(),
  kind: z.enum(['function', 'interface', 'type', 'class', 'variable', 'enum', 'struct']),
  signature: z.string(),        // concise 1-line declaration signature
  summary: z.string(),          // TSDoc / Go doc plain summary ('' if none)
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

export const ArchitectureModuleNodeSchema = z.object({
  id: z.string(),               // deterministic slug: /^[a-z][a-z0-9_-]*$/, e.g. 'plugin-contracts', 'agent-platform'
  c4Id: z.string(),             // LikeC4-safe identifier: /^[a-z_][a-z0-9_]*$/, e.g. 'plugin_contracts'
  name: z.string(),             // package.json name or Go module path
  title: z.string(),            // human title from ARCHITECTURE.md # H1 or short package name
  kind: z.enum(['ts', 'go']),
  domain: z.string(),           // e.g. 'apps', 'packages/agent', 'plugins', 'mcp-servers', 'workspace'
  dir: z.string(),              // repo-relative directory ('.' for single-pkg root)
  manifest: z.string(),         // repo-relative package.json or go.mod
  summary: z.string(),          // resolved concise summary
  hasPublicExports: z.boolean(),
  subpaths: z.array(ModuleSubpathSchema),
  apis: z.array(ModuleApiSchema),
  typeIds: z.array(z.string()),
  dependsOn: z.array(z.string()), // sorted target module.id[]
  usedBy: z.array(z.string()),    // sorted consumer module.id[]
  rules: z.array(ModuleRuleBindingSchema),
  verifyCommands: z.array(z.string()),
  architectureDoc: z.string().optional(),
  agentsDoc: z.string().optional(),
  documents: z.array(z.string())
})

export const ArchitectureDomainSchema = z.object({
  id: z.string(),
  c4Id: z.string(),
  title: z.string(),
  moduleIds: z.array(z.string())
})

export const ArchitectureRelationSchema = z.object({
  from: z.string(),             // source module.id
  to: z.string(),               // target module.id
  kinds: z.array(z.enum(['import', 'dependency', 'go-require'])),
  sampleFile: z.string().optional()
})

export const ArchitectureDocSchema = z.object({
  id: z.string(),               // e.g. 'doc:packages/workbench/features/ARCHITECTURE.md'
  moduleId: z.string().nullable(),
  kind: z.enum(['architecture', 'sub-architecture', 'agents', 'adr', 'system']),
  file: z.string(),
  route: z.string(),            // e.g. '/docs/packages/workbench/features/ARCHITECTURE.html'
  title: z.string(),
  summary: z.string(),
  lineCount: z.number(),
  headings: z.array(z.string()),
  body: z.string()
})

export const ArchitectureDecisionSchema = z.object({
  id: z.string(),               // filename stem in docs/adr/, e.g. '0001-go-harness'
  title: z.string(),
  status: z.string(),
  file: z.string(),
  route: z.string(),
  summary: z.string(),
  body: z.string()
})

export const ArchitectureDocFindingSchema = z.object({
  ruleId: z.enum([
    'legacy-doc-filename',
    'architecture-doc-line-budget',
    'agents-doc-line-budget',
    'no-changelog-sludge',
    'no-leaf-component-doc-sprawl',
    'broken-doc-code-link',
    'public-module-missing-summary'
  ]),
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

export const ChangeContextResultSchema = z.object({
  schemaVersion: z.literal(2),
  revision: z.string(),
  paths: z.array(z.string()),
  modules: z.array(z.object({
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
  })),
  applicableRules: z.array(ModuleRuleBindingSchema.extend({
    matchedPaths: z.array(z.string())
  })),
  verifyCommands: z.array(z.string()),
  unmappedPaths: z.array(z.string())
})

export const ArchitectureGraphSchema = z.object({
  schemaVersion: z.literal(2),
  mode: z.enum(['preview', 'commit']),
  revision: z.string(),
  dirty: z.boolean(),
  repository: z.string().optional(),
  domains: z.array(ArchitectureDomainSchema),
  modules: z.array(ArchitectureModuleNodeSchema),
  relations: z.array(ArchitectureRelationSchema),
  types: z.array(TypePageSchema),
  documents: z.array(ArchitectureDocSchema),
  decisions: z.array(ArchitectureDecisionSchema),
  modelDsl: z.string()
})
```

`TypePageSchema` keeps its field/link/referencedBy structure and adds `moduleId: z.string()` and `summary: z.string()`. `ArchitectureIndexResult` (`schemaVersion: 1`, `modules`, `sources`) is kept intact for `result.json` compatibility.

---

### 5.3 Polyglot Workspace Discovery & In-Process Analyzers (`@architecture-kit/analyzers`)

1. **Module Discovery (`discover.ts`):**
   - Ignores `.git/`, `node_modules/`, `dist/`, `build/`, `out/`, `coverage/`, `<storageRoot>/`, and dot-directories (`.agents/`, `.claude/`, `.codex/`, `.serena/`, `.superpowers/`, `.github/`, `.local/`).
   - Evaluates `pnpm-workspace.yaml` inclusions and `!` exclusions:
     - **TS Packages (`package.json`):** Included if matched by `pnpm-workspace.yaml` (and not `!`-excluded), **or** under `mcp-servers/*` with its own `package.json` (and not `!`-excluded), **or** root `package.json` when the repository is a single-package repo (or when root has `src/**` / `exports` — in multi-package monorepos where root `package.json` has `private: true` and no `exports`, root is omitted as a fake code package while root `AGENTS.md` and `docs/architecture/*.md` are captured as `system` / `agents` docs!).
     - **Go Modules (`go.mod`):** Every `go.mod` in a non-`!`-excluded directory without a co-located `package.json` is discovered as `kind: 'go'`.
   - **Slug Generation (`deriveModuleIds`):**
     - Strip `@scope/` from npm names; for Go module paths (`github.com/org/repo/packages/agent/platform` or `.../apps/local-runtime`), take `<parent>-<leaf>` under `packages/` (`agent-platform`, `communication-app-contracts-go`) or `<leaf>` under `apps/` (`local-runtime`, `cloud-service`, `cli-go` if colliding with TS `cli`).
     - Normalize to lowercase kebab-case `id` (`/^[a-z][a-z0-9-]*$/`) for clean URLs (`/modules/plugin-contracts/index.html`, `/modules/agent-platform/index.html`) and snake_case `c4Id` (`/^[a-z_][a-z0-9_]*$/`, prefixed with `m_` if matching a LikeC4 keyword) for `model.c4`. Collisions disambiguate deterministically by prepending domain slug.

2. **In-Process TypeScript Export & Type Analyzer (`ts-analyzer.ts` + `type-catalog.ts`):**
   - Replaces `annotations.ts`, `module-exports.ts`, and `module-exports-worker.ts` completely.
   - Only runs `ts.createProgram` on TS modules where `hasPublicExports === true` and resolved TS source entries are non-empty (skipping private unexported app bundles like `apps/desktop` and `apps/playground` that have hundreds of internal `.tsx` files and no public package exports).
   - Single `ts.Program` + `TypeChecker` pass per exported TS package extracts:
     - `ModuleApi[]`: all exported declarations across public subpaths (resolving `export { x } from './y'` aliases via `checker.getAliasedSymbol`), deduplicated by target declaration `(file, line)`, recording `kind`, concise 1-line `signature`, plain TSDoc `summary` (`ts.displayPartsToString(symbol.getDocumentationComment(checker))`), `subpath`, `file`, and `line`.
     - `TypePage[]`: starting directly from those exported declarations, walking referenced in-repo interfaces/type aliases/classes/enums/functions to build field tables and `referencedBy` back-links!

3. **Pure-TS Go Module Analyzer (`go-analyzer.ts`):**
   - Parses `go.mod` for `module <modulePath>` and `require (...)` intra-repo module dependencies.
   - Scans `.go` files (excluding `*_test.go`, `vendor/`, `testdata/`, `*.pb.go`) inside the Go module, stopping at nested `go.mod` boundaries:
     - Extracts intra-repo Go `import` specifiers matching the repository Go module prefix.
     - Extracts top-level exported `type <Name> struct|interface|...` and `func <Name>(...)` (plus receiver methods on exported types only as concise signatures if needed, keeping `apis` focused on top-level exported `type` and `func` declarations with preceding `//` doc comments).

4. **Document & ADR Collector (`documents.ts`):**
   - Collects:
     - Repo root `ARCHITECTURE.md` (`kind: 'system'`) and system guides `docs/architecture/**/*.md` excluding generated `docs/architecture/README.md` (`kind: 'system'`)
     - Module root `<module.dir>/ARCHITECTURE.md` (`kind: 'architecture'`)
     - Permitted subsystem `ARCHITECTURE.md` (`kind: 'sub-architecture'`, assigned to nearest owning module — **Builder's Call:** permitted only at 1st-level Go subpackage directories `<goModule.dir>/<subpkg>/ARCHITECTURE.md` containing `.go` files, multi-process app boundaries `apps/<app>/src/<main|preload|renderer|server>/ARCHITECTURE.md`, or top-level contract folders `contracts/<domain>/ARCHITECTURE.md`)
     - Root `AGENTS.md` and directory `<dir>/AGENTS.md` (`kind: 'agents'`, assigned to nearest owning module or `null` for root/domain)
     - System ADRs `docs/adr/*.md` (`kind: 'adr'`, populating both `documents` and `decisions` with parsed `# Title` and optional frontmatter/`Status:` line).
   - Summary extraction (`extractSummary`): first non-heading, non-blockquote, non-fence, non-table paragraph, with `[text](href)` reduced to `text`, capped cleanly at 240 characters; falls back to `package.json#description` or `plugin.json#description`.

5. **Gate, Layer & `AGENTS.md` Rule Binder (`rule-binder.ts`):**
   - Statically loads `GateConfig` (`kit-gates.json`) if configured:
     - When a builtin `layers` check is present, imports the configured `layers.mjs` export (`layeredArchitecture`, which is a pure JS data array) and extracts `{ id: rule.name, patterns: rule.files, summary: restrictionMessage, verifyCommand: 'pnpm exec architecture-kit gate run --only ' + check.id }`.
     - Maps builtin guards (`ts-di-boundaries`, `go-arch-boundaries`, `workspace-boundaries`, `no-feature-deep-import`, `go-stdlib-log`, `no-scattered-process-env`, `no-silent-catch-and-console`, `swift-guardrails`, `ts-hygiene-guards`) and `command` checks (`cwd` or group scope) to glob patterns and `pnpm exec architecture-kit gate run --only <id>` commands.
   - Also binds scoped Layer-2 `<dir>/AGENTS.md` files (`kind: 'agents-md'`, `patterns: ['<dir>/**']`, `summary`: extracted bullet highlights / first summary, `verifyCommand`: `architecture-kit architecture check`).
   - Provides both module-time binding (`bindModuleRules`) and arbitrary-path resolution (`resolveChangeContext` using `path.matchesGlob` so even non-existent planned files match!).

6. **Architecture Documentation Linter (`doc-linter.ts`):**
   - Implements `lintArchitectureDocs(root, storageRoot, policy): Promise<ArchitectureCheckResult>` checking all 7 rules listed in `ArchitectureDocFindingSchema`:
     1. `legacy-doc-filename`: any tracked/unignored `*.architecture-kit.{md,json,c4,likec4}` file → `error`.
     2. `architecture-doc-line-budget`: `ARCHITECTURE.md` exceeding `maxArchitectureLines` (default `200`) → `error`.
     3. `agents-doc-line-budget`: root `AGENTS.md` > `maxRootAgentsLines` (`250`) or nested `AGENTS.md` > `maxLayer2AgentsLines` (`120`) → `error`.
     4. `no-changelog-sludge`: `ARCHITECTURE.md` matching any regex in `policy.forbidPatterns` → `error` (with 1-based line number).
     5. `no-leaf-component-doc-sprawl` (**Builder's Call**): `ARCHITECTURE.md` is permitted **only** at repo root (`ARCHITECTURE.md`), `docs/architecture/**`, module roots (directories containing `package.json`, `go.mod`, or `plugin.json`), 1st-level Go subpackages (`<goModuleDir>/<subpkg>/ARCHITECTURE.md` with direct `.go` files, e.g., `packages/agent/platform/harness/ARCHITECTURE.md`), multi-process app boundaries (`apps/<app>/src/<main|preload|renderer|server>/ARCHITECTURE.md`), and `contracts/<domain>/ARCHITECTURE.md`. Any `ARCHITECTURE.md` inside `packages/**/src/**`, `plugins/**/src/**`, or deeper `apps/**/src/*/**` → `error`.
     6. `broken-doc-code-link`: relative link `[label](target)` in `ARCHITECTURE.md`, `AGENTS.md`, or `docs/adr/*.md` (ignoring `http://`, `https://`, `mailto:`, `#anchor`, and code spans/fences) whose target path (without `#anchor`) does not exist in `root` → `error` (with line number).
     7. `public-module-missing-summary`: exported library package (`hasPublicExports && domain.startsWith('packages')`) with empty `summary` → `error` when `requirePublicPackageSummary: true`, otherwise `warning`.
   - Exposed in `boundaries.ts` `runBuiltinGateCheck` as `case 'architecture-docs'` (exits `1` when any `severity === 'error'` finding exists, `0` on warnings-only or clean).

---

### 5.4 Zero-Bundler HTML/SVG Renderer & Agent Dossiers (`@architecture-kit/renderers`)

Delete `site-rspress.ts` and `packages/renderers/site/{rspress.config.mjs,index.mdx,decision.mdx}`. Replace with pure deterministic TypeScript renderers:

1. **SVG Dependency Graph Renderer (`svg-graph.ts`):**
   - **Domain Overview SVG** (embedded on home page `/index.html`): Renders domain nodes (`Apps`, `Agent`, `Communication`, `Workbench`, `UI`, `Plugins`, `MCP Servers`, `Foundation`) in a clean layered top-to-bottom rank layout with aggregated cross-domain edge counts and clickable links to domain sections.
   - **Module Neighborhood SVG** (embedded on `/modules/<id>/index.html`): Three-column deterministic SVG (`Upstream Consumers (usedBy)` → `Current Module (<id>)` → `Downstream Dependencies (dependsOn)`), capped cleanly (e.g., top 16 per side with "+N more" link to table if exceeded), every box `<a href="/modules/<peer>/index.html">` clickable, styled via CSS custom properties supporting light & dark mode!
2. **Static HTML Portal (`site-html.ts`):**
   - Emits clean, fast, accessible HTML5 pages (`< 15 KB` per page, zero React/Rspack bundle):
     - `/index.html`: System stats bar, Domain Overview SVG, domain-grouped module cards (name, summary, API/Type/Consumer badges), ADRs & System Architecture Guides section.
     - `/modules/<id>/index.html`: Module header, summary, quick facts (`dir`, `manifest`, `kind`, `subpaths`), 1-hop Neighborhood SVG, Applicable Architecture Guardrails & Verification Commands, rendered `ARCHITECTURE.md` (via `markdown-it` with heading anchors, scrollable tables, syntax-tagged `<pre><code>`, and resolved doc/source links), Public APIs table, and Types list.
     - `/types/<moduleId>/<TypeName>.html`: Field table (`path`, linked type signature, optionality) + `referencedBy` back-links + source link.
     - `/docs/<repo-path>.html` & `/adr/<id>.html`: Rendered system guides, sub-architecture docs, `AGENTS.md`, and ADRs.
     - `/assets/style.css`, `/assets/search.js`, `/search-index.json`: Responsive layout + client-side `/` or `Cmd+K` instant modal search across modules, APIs, types, docs, and rules.
     - `/sources/<repo-path>.html`: Line-numbered source snapshot pages in preview (`watch`) mode.
3. **Agent Static Artifacts (`agent-artifacts.ts` & `markdown.ts`):**
   - `site/llms.txt`: Domain-grouped global map (`<= 220` lines for ~80 modules), 1 concise line per module + system docs + ADR links + `architecture context <path>` usage hint.
   - `site/llms-full.txt`: Complete deterministic Markdown reference covering all domains, modules, summaries, subpaths, exported APIs, `dependsOn`/`usedBy`, bound guardrails, verify commands, and ADRs (`llmsFullTxt.length > llmsTxt.length` always).
   - `site/agent/index.json` & `site/agent/modules/<id>.md`: Self-contained per-module Markdown briefing cards so an agent can read `.architecture-kit/.../site/agent/modules/plugin-contracts.md` in a single `read_file` call.
   - Deduplicated `renderArchitectureIndex` (condensed subpath conditions in `report.md`, preserved `ArchitectureIndexResult` in `result.json`).

---

### 5.5 CLI & MCP Contracts (`@architecture-kit/cli`, `@architecture-kit/mcp-server`, `@architecture-kit/dev-server`)

1. **CLI Commands:**
   - `architecture generate [--run-id ID] [--json] [--config FILE]`: Collects facts + v2 `ArchitectureGraph`, publishes `result.json`, `report.md`, `site/` (HTML portal + `architecture.graph.json` + `source-index.json` + `model.c4` + `llms.txt` + `llms-full.txt` + `agent/`), atomically updates `<storage.root>/architecture/current.json`.
   - `architecture check [--json] [--config FILE]`: Runs `lintArchitectureDocs`; prints human-readable findings (or `ArchitectureCheckResult` JSON with `--json`); exits `0` when `ok: true`, `1` when error findings exist, `2` on invalid config/options.
   - `architecture context <path...> [--json] [--config FILE]`: Resolves `ChangeContextResult` for 1+ repo-relative paths (using published `current.json` graph if available, otherwise building an in-memory lightweight workspace graph + live `gate`/`layers`/`AGENTS.md` binding); prints concise action-oriented Markdown or `--json`.
   - `architecture init-docs [--force] [--config FILE]`: Writes clean domain-grouped `docs/architecture/README.md` (preserving existing file unless `--force` is passed).
   - `architecture watch [--port 4192] [--config FILE]`: Watches module manifests, sources, `ARCHITECTURE.md`, `AGENTS.md`, `docs/adr/`, and configured gate files; rebuilds in ~1–2s and hot-reloads via `/__architecture/events` SSE.
   - `architecture mcp [--config FILE]`: Starts read-only stdio MCP server backed by `current.json` (version-cached).

2. **MCP Server Tools (`apps/mcp-server/src/mcp.ts`):**
   - `get_change_context`: `{ paths: string[] }` → `ChangeContextResult` (primary pre-edit tool).
   - `search_architecture`: `{ query: string, kind?: 'all' | 'module' | 'api' | 'type' | 'doc' | 'adr' | 'rule', limit?: number }` → deterministic ranked hits.
   - `list_modules`: `{ domain?: string }` → domain-grouped module summaries (`id`, `name`, `domain`, `dir`, `summary`, `apiCount`, `typeCount`, `usedByCount`, `architectureDoc`).
   - `get_module`: `{ id: string }` (accepts `module.id`, `module.name`, or `module.dir`) → full `ArchitectureModuleNode` + linked doc routes.
   - `read_doc`: `{ id: string }` (accepts repo-relative file path, `doc.id`, `adr.id`, or `module.id` / `module.name` to read its `ARCHITECTURE.md`) → `ArchitectureDoc`.
   - `lookup_symbol`: `{ id: string, file?: string }` (accepts `symbolName` or `pkg#symbolName` or `moduleId#symbolName`) → matching `ModuleApi` + owning module summary + rules; returns `isError: true` with disambiguation list if multiple modules export the same unqualified symbol name.
   - `lookup_type`: `{ id: string, field?: string }` (accepts `TypeName`, `file#TypeName`, or `TypeName.nested.field`) → `TypePage` or specific `TypeField` with `referencedBy`.

---

### 5.6 What's Left to the Builder

- Exact CSS variables, typography, and SVG box dimensions/spacing for the static HTML portal (`site-html.ts` / `svg-graph.ts`), provided pages remain dependency-free, keyboard-accessible, light/dark-mode friendly, and deterministic.
- Exact internal file decomposition inside `@architecture-kit/analyzers` and `@architecture-kit/renderers` (`discover.ts`, `ts-analyzer.ts`, `go-analyzer.ts`, `rule-binder.ts`, `doc-linter.ts`, `change-context.ts`, `svg-graph.ts`, `site-html.ts`, `agent-artifacts.ts`).
- Exact token-scoring weights in `search_architecture` as long as exact ID/symbol matches rank highest and ties break deterministically via `compareStrings`.
