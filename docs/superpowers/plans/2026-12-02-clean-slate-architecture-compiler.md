# Clean-Slate Architecture Compiler, Doc Linter & Agent Context Implementation Plan

> **For agentic workers:** Implementation is executed inline on `main` by the main agent per `AGENTS.md` Rules 4, 6, and 7 (`CODE-` → `VERIFY-` → `TEST-` per batch). Subagents are used strictly for independent read-only review. Steps use checkbox (`- [ ]`) syntax for live progress and recovery.

**Goal:** Replace the legacy JSDoc-annotation/TypeDoc/Rspress/`.architecture-kit.md` architecture subsystem with a fast, zero-subprocess polyglot (TS + Go) code-fact compiler, mechanical `ARCHITECTURE.md`/`AGENTS.md` linter gate, zero-bundler HTML5/SVG portal, and dual static/CLI (`architecture context`, `architecture check`) + MCP (`get_change_context`, `search_architecture`) agent interfaces.

**Architecture:** Define clean workspace-native v2 `ArchitectureGraph`, `ArchitectureCheckResult`, and `ChangeContextResult` schemas in `@architecture-kit/core-ir` (L0) and ports in `@architecture-kit/ports` (L1); remove `LegacyModule` and default `flows.architecture` in `@architecture-kit/config` (L2); implement polyglot TS/Go discovery, in-process TS Compiler API export/type extraction, Go module scanning, `layers.mjs`/`kit-gates.json` rule binding, and `ARCHITECTURE.md`/`AGENTS.md` linting in `@architecture-kit/analyzers` (L3); emit deterministic HTML5 + clickable SVG graphs + `llms.txt` + per-module agent cards in `@architecture-kit/renderers` (L3); wire MCP v2 tools, watch preview, `architecture check`, and `architecture context` in `apps/{mcp-server,dev-server,cli}` (L4–L5).

**Tech Stack:** Node >=22.20 (`/opt/homebrew/bin/node`), pnpm 12.4.1, TypeScript 5.9.3 (`tsc -b`), Zod 4.6.7, InversifyJS 8.3.0, TypeScript Compiler API, `oxc-parser` 0.155.0, `get-tsconfig` 4.14.3, `resolve-pkg-maps` 1.0.0, `markdown-it` 14.3.3, `entities` 6.0.1, `@modelcontextprotocol/sdk` 1.32.2, `chokidar` 4.0.3, `yaml` 2.9.1.

**Spec:** [2026-12-02-clean-slate-architecture-compiler-design.md](../specs/2026-12-02-clean-slate-architecture-compiler-design.md)

## Global Constraints

- Always prepend `/opt/homebrew/bin` to `PATH` when invoking `node` or `pnpm` (`engines.node` requires `>=22.20.0`).
- Work directly on local `main`. Preserve pre-existing untracked files in `docs/superpowers/{specs,plans}/2026-11-{06,13}-*`.
- Zero new npm dependencies; prune `@rspress/core`, `typedoc`, `likec4`, and `@likec4/core` from `package.json` while keeping `react` and `react-dom`.
- Strict 5-level acyclic DAG across all 13 `packages/*` and 4 `apps/*` enforced by `tests/boundaries.test.mjs` and `dependency-cruiser.config.cjs`.
- Maintain strict ESM (`"type": "module"`, `.js` relative import extensions), `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, and 100% deterministic outputs (stable sorting via `compareStrings`, POSIX relative paths, zero timestamps or host-absolute paths).
- Non-architecture CLI contracts (`cleanup`, `optimize`, `gate`, `agent`, `tools`, `skill`, `init`, `config`) keep exact flags, JSON receipts, and exit codes (`0`, `1`, `2`, `130`).

## Review Focus

1. **Dirty or uninitialized Git working tree during `architecture generate`:** Developers and CI preview scripts run `architecture generate` with uncommitted edits or without an `origin` remote; collector must record `dirty: true` / `revision: 'uncommitted'` and fall back to relative source links instead of throwing git errors. Pinned in Task 2 test (`collectArchitectureGraph succeeds on dirty and non-git worktrees with deterministic relative links`).
2. **Planned (non-existent) target file paths in `architecture context` and MCP `get_change_context`:** Agents query context *before* creating a new file (e.g., `packages/workbench/features/src/chat/presentation/NewCard.tsx`); `resolveChangeContext` must normalize paths, reject `..` escapes, match owning module by directory prefix, and match `layers.mjs` / `kit-gates.json` globs without `stat`/`realpath` failing on missing leaf files. Pinned in Task 2 test (`resolveChangeContext binds module, consumers, and layer rules for non-existent planned file paths`).
3. **Markdown fenced code blocks containing bracket links or ticket strings in `lintArchitectureDocs`:** Code examples inside ` ``` ` fences in `ARCHITECTURE.md` or `AGENTS.md` may contain `[array](0)` syntax or sample IDs; link validation must ignore fenced code blocks and inline code spans so valid code snippets never trigger false-positive `broken-doc-code-link` errors. Pinned in Task 2 test (`lintArchitectureDocs ignores links inside fenced and inline code while catching real broken links, line budgets, sludge, legacy filenames, and leaf sprawl`).
4. **Module slug collisions between TS and Go packages (e.g., `apps/cli` Go vs `@architecture-kit/cli` TS, or duplicate leaf names across domains):** `deriveModuleIds` must deterministically disambiguate colliding slugs using domain/kind prefixes so URLs, `c4Id`s, and `site/agent/modules/<id>.md` filenames never overwrite one another. Pinned in Task 2 test (`discoverModules deterministically disambiguates colliding TS and Go module slugs and honors workspace exclusions`).
5. **Path traversal & XSS safety in static HTML/preview server and SVG labels:** Module names, TSDoc summaries, or query paths containing `<script>` or `../` must be HTML/XML-escaped in `svg-graph.ts` and `site-html.ts` and path-confined in `watch.ts` / `workspace.ts`. Pinned in Task 3 & Task 4 tests (`publishArchitectureSite escapes untrusted HTML/SVG text and emits valid deterministic portal + agent artifacts`).

---

### Task 1: Core IR v2, Ports, Config Defaults, Dependency Pruning & Full 13-Package DAG Gate

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Modify: `packages/core-ir/src/architecture.ts`, `packages/core-ir/src/index.ts`
- Modify: `packages/ports/src/index.ts`
- Modify: `packages/config/src/index.ts`
- Modify: `packages/agent-tooling/src/garden.ts`
- Modify: `tests/boundaries.test.mjs`, `dependency-cruiser.config.cjs`
- Modify: `tests/config.test.mjs`
- Delete: `playground/harness-cloud/`, `playground/plugin-contracts-graph/`, `playground/action-driver-workspace/`

**Interfaces:**
- Produces in `@architecture-kit/core-ir`:
  - `ArchitectureDocsPolicySchema`, `DEFAULT_ARCHITECTURE_DOCS_POLICY`, `ArchitectureDocsPolicy`
  - `ModuleSubpathSchema`, `ModuleApiSchema`, `ModuleRuleBindingSchema`, `ArchitectureModuleNodeSchema`, `ArchitectureDomainSchema`, `ArchitectureRelationSchema`, `ArchitectureDocSchema`, `ArchitectureDecisionSchema`, `TypeFieldSchema`, `TypePageSchema`, `ArchitectureGraphSchema` (`schemaVersion: 2`)
  - `ArchitectureDocFindingSchema`, `ArchitectureCheckResultSchema`, `ChangeContextResultSchema`, `ArchitectureSearchHitSchema`, `ArchitectureSearchResultSchema`, `ArchitectureIndexResult`
- Produces in `@architecture-kit/ports`:
  - Updated `ScanEntry`, `ArchitectureConfig`, `ModuleArtifacts`, `ArchitectureCollectorPort`, `ArchitectureRendererPort`, `AgentToolingConfig` (`changesDir?: string`), removed `LegacyModule`
- Produces in `@architecture-kit/config`:
  - `RootConfigSchema` without `architectureModule` / `LegacyModuleSchema`
  - `ArchitectureConfigSchema` with optional `docsPolicy`
  - Default `flows.architecture` resolution when omitted from `architecture-kit.config.json` and no `profile` is active (while preserving error on explicit missing flow file path)
  - `resolveArchitectureDocsPolicy(raw?: unknown): ArchitectureDocsPolicy`

- [x] **CODE-1:**
  - Remove `@rspress/core`, `typedoc`, `likec4`, and `@likec4/core` from root `package.json` via `pnpm remove` (keeping `react` and `react-dom`) and delete obsolete prototype directories `playground/{harness-cloud,plugin-contracts-graph,action-driver-workspace}`.
  - Rewrite `packages/core-ir/src/architecture.ts` with the v2 Zod schemas and exported TypeScript types (`ArchitectureGraph` v2, `ArchitectureCheckResult`, `ChangeContextResult`, `ArchitectureSearchResult`, `DEFAULT_ARCHITECTURE_DOCS_POLICY`, `ArchitectureIndexResult`).
  - Update `packages/ports/src/index.ts` to remove `LegacyModule`, update `ScanEntry`, `ArchitectureConfig`, `ModuleArtifacts`, `ArchitectureCollectorPort`, `ArchitectureRendererPort`, and add `changesDir?: string` on `AgentToolingConfig`.
  - Update `packages/config/src/index.ts` to remove `LegacyModuleSchema` and `architectureModule`, add `ArchitectureDocsPolicySchema` to `ArchitectureConfigSchema` and `generateConfigJsonSchema()`, apply default `flows.architecture` when `only === 'architecture'` (or `only === undefined` with no `flows.architecture` key) unless a configured file path is missing, and support `agent.changesDir`.
  - Update `packages/agent-tooling/src/garden.ts` to accept optional `changesDir` (defaulting to `'openspec/changes'`) and handle missing `openspec` binary cleanly in `--check-archive`.
  - Update `tests/boundaries.test.mjs` (`presets: 0`, `flow-gate: 3`, `agent-tooling: 3`) and `dependency-cruiser.config.cjs` to enforce 5-level DAG boundaries across all 13 `packages/*` and remove stale `likec4` allow/deny references where superseded.
- [x] **VERIFY-1:**
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm check:boundaries` (Expected: PASS across all 13 packages and 4 apps).
  - Verify `packages/{core-ir,ports,runtime,config,agent-tooling,flow-gate,presets}` compile cleanly via `PATH="/opt/homebrew/bin:$PATH" pnpm --filter @architecture-kit/config build`.
- [x] **TEST-1:**
  - Update `tests/config.test.mjs`: replace the deleted `architectureModule: 'missing-module.json'` test with assertions covering (a) `RootConfigSchema` rejecting legacy `architectureModule` as unrecognized, (b) default `flows.architecture` + `docsPolicy` loading when `flows.architecture` is omitted from root config, and (c) `ArchitectureDocsPolicySchema` validation in `generateConfigJsonSchema()`.
  - Run `PATH="/opt/homebrew/bin:$PATH" node --test tests/boundaries.test.mjs tests/config.test.mjs` (Expected: PASS, 0 failures).

---

### Task 2: Polyglot Discovery, In-Process TS/Go Analyzers, Rule Binder, Doc Linter & Change Context (`@architecture-kit/analyzers`)

**Files:**
- Delete: `packages/analyzers/src/annotations.ts`, `packages/analyzers/src/likec4.ts`, `packages/analyzers/src/module-exports.ts`, `packages/analyzers/src/module-exports-worker.ts`
- Rewrite: `packages/analyzers/src/discover.ts`, `packages/analyzers/src/type-catalog.ts`, `packages/analyzers/src/documents.ts`, `packages/analyzers/src/architecture-collector.ts`
- Create: `packages/analyzers/src/ts-analyzer.ts`, `packages/analyzers/src/go-analyzer.ts`, `packages/analyzers/src/rule-binder.ts`, `packages/analyzers/src/doc-linter.ts`, `packages/analyzers/src/change-context.ts`
- Modify: `packages/analyzers/src/boundaries.ts`, `packages/analyzers/src/index.ts`
- Delete obsolete tests: `tests/architecture-annotations.test.mjs`, `tests/named-module-inputs.test.mjs`
- Modify/Create tests: `tests/multi-entry-discovery.test.mjs`, `tests/architecture-compiler.test.mjs`

**Interfaces:**
- Consumes from Task 1: `ArchitectureGraph`, `ArchitectureModuleNode`, `ModuleApi`, `TypePage`, `ModuleRuleBinding`, `ArchitectureDoc`, `ArchitectureDecision`, `ArchitectureDocsPolicy`, `ArchitectureCheckResult`, `ChangeContextResult`, `ArchitectureSearchResult`, `ScanEntry`, `FactSnapshot`, `GateConfig`.
- Produces in `@architecture-kit/analyzers`:
  - `discoverModules(root: string, storage: string, input?: (p: string, label: string) => Promise<string>): Promise<ScanEntry[]>`
  - `analyzeTsModule(root: string, mod: ScanEntry, sourceUrl: (file: string, line: number) => string): { apis: ModuleApi[]; types: TypePage[] }`
  - `analyzeGoModule(root: string, mod: ScanEntry, allModules: readonly ScanEntry[], sourceUrl: (file: string, line: number) => string): Promise<{ goModulePath: string; apis: ModuleApi[]; goDeps: string[] }>`
  - `collectArchitectureDocs(root: string, storage: string, modules: readonly ScanEntry[]): Promise<{ documents: ArchitectureDoc[]; decisions: ArchitectureDecision[]; byModule: Map<string, { title?: string; summary?: string; architectureDoc?: string; agentsDoc?: string; docs: string[] }> }>`
  - `loadRepositoryRules(root: string, gate?: GateConfig, documents?: readonly ArchitectureDoc[]): Promise<ModuleRuleBinding[]>`
  - `lintArchitectureDocs(root: string, storageRoot: string, policy?: Partial<ArchitectureDocsPolicy>): Promise<ArchitectureCheckResult>`
  - `resolveChangeContext(options: { root: string; storageRoot: string; paths: readonly string[]; graph?: ArchitectureGraph; gate?: GateConfig }): Promise<ChangeContextResult>`
  - `searchArchitecture(graph: ArchitectureGraph, options: { query: string; kind?: 'all' | 'module' | 'api' | 'type' | 'doc' | 'adr' | 'rule'; limit?: number }): ArchitectureSearchResult`
  - `collectArchitectureGraph(root: string, options?: { modules?: ScanEntry[]; facts?: FactSnapshot; gate?: GateConfig; preview?: boolean; signal?: AbortSignal }): Promise<{ graph: ArchitectureGraph; previewSources?: Map<string, string> }>`
  - `runBuiltinGateCheck` supporting `case 'architecture-docs'`.

- [x] **CODE-2:**
  - Delete `annotations.ts`, `likec4.ts`, `module-exports.ts`, `module-exports-worker.ts`.
  - Implement `discover.ts`: discover all non-`!`-excluded pnpm workspace packages, standalone `mcp-servers/*` packages, and `go.mod` modules; ignore dot-directories (`.agents/`, `.claude/`, `.codex/`, `.serena/`, `.superpowers/`, `.github/`, `.local/`); omit private unexported monorepo root `package.json` when child workspace modules exist; compute deterministic `id`, `c4Id`, `domain`, `hasPublicExports`, and public `entries` (preserving subpath/wildcard/tsconfig resolution).
  - Implement `ts-analyzer.ts` & `type-catalog.ts`: single `ts.createProgram` pass per exported TS module (`mod.kind === 'ts' && mod.hasPublicExports && mod.entries.length > 0`) extracting exported symbols, 1-line declaration signatures, TSDoc summaries, and transitive in-repo `TypePage` field/link/back-reference tables.
  - Implement `go-analyzer.ts`: parse `go.mod` (`module` path + `require` directives) and non-`_test.go` `.go` sources (stopping at nested `go.mod` dirs, ignoring `vendor/`, `testdata/`, `*.pb.go`) for intra-repo Go imports and exported top-level `type`/`func` declarations with Go doc comments.
  - Implement `documents.ts`: collect `ARCHITECTURE.md` (`system`, `architecture`, permitted `sub-architecture`), `AGENTS.md` (`agents`), `docs/architecture/**/*.md` (`system`), and `docs/adr/*.md` (`adr` + `decisions`), with clean prose summary extraction.
  - Implement `rule-binder.ts`: load `GateConfig` + dynamic-import `layers.mjs` (`layeredArchitecture`) + builtin guard directory scopes + Layer-2 `AGENTS.md` scopes into `ModuleRuleBinding[]`, matching both modules and arbitrary file paths via `path.matchesGlob`.
  - Implement `doc-linter.ts` (`lintArchitectureDocs`) enforcing all 7 rules (`legacy-doc-filename`, `architecture-doc-line-budget`, `agents-doc-line-budget`, `no-changelog-sludge`, `no-leaf-component-doc-sprawl`, `broken-doc-code-link` ignoring code fences/spans, `public-module-missing-summary`) and wire `case 'architecture-docs'` into `boundaries.ts`.
  - Implement `change-context.ts` (`resolveChangeContext` + `searchArchitecture`) and `architecture-collector.ts` (`collectArchitectureGraph` + `architectureCollector` + deterministic domain-grouped `model.c4` DSL generator, tolerating dirty/non-git worktrees cleanly). Export all public APIs from `packages/analyzers/src/index.ts`.
- [x] **VERIFY-2:**
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm --filter @architecture-kit/analyzers build` (Expected: exit 0, zero TS strict errors).
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm check:boundaries` (Expected: PASS).
- [x] **TEST-2:**
  - Delete obsolete `tests/architecture-annotations.test.mjs` and `tests/named-module-inputs.test.mjs`; update `tests/multi-entry-discovery.test.mjs` for automatic workspace + Go discovery (without requiring `.architecture-kit.md` opt-in).
  - Create `tests/architecture-compiler.test.mjs` exercising:
    1. Polyglot TS + Go + `mcp-servers/*` discovery, `!excluded` filtering, `.agents/` filtering, and TS/Go slug collision disambiguation (Review Focus #4).
    2. In-process TS export + TSDoc + nested `TypePage` `referencedBy` extraction and Go `go.mod` + exported `type`/`func` extraction.
    3. Dirty and non-git worktree graph generation (Review Focus #1).
    4. `lintArchitectureDocs` + `runBuiltinGateCheck(..., 'architecture-docs', ...)` across all 7 rules including fenced-code link immunity (Review Focus #3).
    5. `resolveChangeContext` on both existing files and non-existent planned `presentation/NewCard.tsx` paths with `layers.mjs` + `kit-gates.json` + `AGENTS.md` bindings, plus `..` path rejection (Review Focus #2), and `searchArchitecture` ranking determinism.
  - Run `PATH="/opt/homebrew/bin:$PATH" node --test tests/multi-entry-discovery.test.mjs tests/architecture-compiler.test.mjs` (Expected: PASS, 0 failures).

---

### Task 3: Flow Deduplication, Zero-Bundler HTML/SVG Portal & Agent Static Artifacts (`@architecture-kit/flow-architecture`, `@architecture-kit/renderers`)

**Files:**
- Modify: `packages/flow-architecture/src/generate.ts`, `packages/flow-architecture/src/publish.ts`
- Delete: `packages/renderers/src/site-rspress.ts`, `packages/renderers/site/rspress.config.mjs`, `packages/renderers/site/index.mdx`, `packages/renderers/site/decision.mdx`, `packages/renderers/site/guide.css`
- Create: `packages/renderers/src/svg-graph.ts`, `packages/renderers/src/site-html.ts`, `packages/renderers/src/agent-artifacts.ts`
- Modify: `packages/renderers/src/markdown.ts`, `packages/renderers/src/index.ts`
- Delete obsolete test: `tests/architecture-reading.test.mjs`
- Modify: `tests/architecture.test.mjs`

**Interfaces:**
- Consumes from Tasks 1–2: `ArchitectureGraph` v2, `ArchitectureModuleNode`, `ArchitectureCheckResult`, `ChangeContextResult`, `ArchitectureRendererPort`, `ModuleArtifacts`.
- Produces in `@architecture-kit/flow-architecture`:
  - `generate(facts: FactSnapshot, outputs: readonly string[]): { result: ArchitectureIndexResult; report: string }` (condensed conditional subpath formatting in `report`, unchanged `result` schema)
  - `publishArchitectureModule(options): Promise<ModuleArtifacts>`
- Produces in `@architecture-kit/renderers`:
  - `renderDomainOverviewSvg(graph: ArchitectureGraph): string`
  - `renderModuleNeighborhoodSvg(graph: ArchitectureGraph, moduleId: string): string`
  - `renderLlmsTxt(graph: ArchitectureGraph): { llmsTxt: string; llmsFullTxt: string }`
  - `renderModuleAgentCard(graph: ArchitectureGraph, mod: ArchitectureModuleNode): string`
  - `renderChangeContextMarkdown(ctx: ChangeContextResult): string`
  - `renderArchitectureCheckMarkdown(check: ArchitectureCheckResult): string`
  - `publishArchitectureSite(options): Promise<ModuleArtifacts>` & `architectureRenderer`

- [x] **CODE-3:**
  - Upgrade `packages/flow-architecture/src/generate.ts` to condense multi-condition rows of the same `(package, subpath)` in `report.md` while keeping `ArchitectureIndexResult` unchanged; update `publish.ts` to match the v2 `ArchitectureCollectorPort` / `ArchitectureRendererPort` signatures.
  - Delete `site-rspress.ts` and `packages/renderers/site/*`; remove duplicate `renderArchitectureIndex`, `renderModuleMarkdown`, and `renderDecisionMarkdown` from `packages/renderers/src/markdown.ts`.
  - Implement `svg-graph.ts` (`renderDomainOverviewSvg` + 3-column `renderModuleNeighborhoodSvg` with clickable `<a href="...">` nodes, CSS-variable light/dark styling, and strict XML escaping).
  - Implement `agent-artifacts.ts` (`renderLlmsTxt` producing compact domain-grouped `llms.txt` + rich `llms-full.txt`, `renderModuleAgentCard`, `renderChangeContextMarkdown`, `renderArchitectureCheckMarkdown`).
  - Implement `site-html.ts` (`publishArchitectureSite`): pure zero-bundler HTML5 portal (`/index.html`, `/modules/<id>/index.html`, `/types/<moduleId>/<Type>.html`, `/docs/<path>.html`, `/adr/<id>.html`, `/assets/{style.css,search.js}`, `/search-index.json`, `architecture.graph.json`, `source-index.json`, `model.c4`, `llms.txt`, `llms-full.txt`, `agent/index.json`, `agent/modules/<id>.md`, and preview `/sources/<path>.html`), escaping all untrusted text and resolving relative links inside rendered `ARCHITECTURE.md` / `ADR` Markdown.
- [x] **VERIFY-3:**
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm --filter @architecture-kit/flow-architecture build && PATH="/opt/homebrew/bin:$PATH" pnpm --filter @architecture-kit/renderers build` (Expected: exit 0).
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm check:boundaries` (Expected: PASS, confirming `renderers` remains 100% parser-free).
- [x] **TEST-3:**
  - Delete `tests/architecture-reading.test.mjs` and upgrade `tests/architecture.test.mjs` to assert:
    1. Deterministic `renderLlmsTxt` on v2 `ArchitectureGraph` (`llmsFullTxt.length > llmsTxt.length`, domain grouping, APIs, dependencies, guardrails, ADRs).
    2. `publishArchitectureSite` producing valid HTML pages, clickable SVG neighborhood links, `agent/modules/<id>.md` cards, `search-index.json`, `source-index.json`, and escaping `<script>` in summaries/names (Review Focus #5).
    3. Condensed subpath export rows in `generate().report`.
  - Run `PATH="/opt/homebrew/bin:$PATH" node --test tests/architecture.test.mjs` (Expected: PASS, 0 failures).

---

### Task 4: CLI (`architecture check` & `context`), Watch, MCP v2 Tools & Repo Self-Dogfooding

**Files:**
- Modify: `apps/mcp-server/src/mcp.ts`
- Modify: `apps/dev-server/src/workspace.ts`, `apps/dev-server/src/watch.ts`
- Modify: `apps/cli/src/main.ts`
- Create: `ARCHITECTURE.md`
- Modify: `config/kit-gates.json`, `README.md`
- Modify/Create tests: `tests/architecture-workspace.test.mjs`, `tests/architecture-check-context.test.mjs`

**Interfaces:**
- Consumes from Tasks 1–3: v2 `ArchitectureGraph`, `collectArchitectureGraph`, `lintArchitectureDocs`, `resolveChangeContext`, `searchArchitecture`, `publishArchitectureModule`, `renderChangeContextMarkdown`, `renderArchitectureCheckMarkdown`.
- Produces:
  - MCP tools in `@architecture-kit/mcp-server`: `get_change_context`, `search_architecture`, `list_modules`, `get_module`, `read_doc`, `lookup_symbol`, `lookup_type`.
  - `initDocs(config, configFile, options?: { force?: boolean; modules?: ScanEntry[] })` and upgraded `watchWorkspace` in `@architecture-kit/dev-server`.
  - CLI commands in `@architecture-kit/cli`: `architecture check [--json]`, `architecture context <path...> [--json]`, `architecture init-docs [--force]`, `architecture generate`, `architecture watch`, `architecture mcp`.

- [x] **CODE-4:**
  - Rewrite `apps/mcp-server/src/mcp.ts` for v2 `ArchitectureGraph` (loading `architecture.graph.json` + optional `gate` config from `architecture-kit.config.json`, caching by `snapshot.version`), registering `get_change_context`, `search_architecture`, `list_modules`, `get_module`, `read_doc`, `lookup_symbol`, and `lookup_type`.
  - Rewrite `apps/dev-server/src/workspace.ts` (`initDocs` with domain-grouped module table, CLI + MCP quickstart, and `--force` overwrite support) and update `apps/dev-server/src/watch.ts` for v2 `ArchitectureGraph` (`graph.modules`, `graph.types`, `graph.documents`).
  - Update `apps/cli/src/main.ts`:
    - Register `architecture check` and `architecture context` in `commands` & `help()`.
    - Add `--force` boolean flag validated strictly for `architecture init-docs`.
    - Allow `--json` on `architecture check` and `architecture context`, and allow zero-config fallback when `--config` is omitted and `architecture-kit.config.json` does not exist in `cwd`.
    - Pass `{ modules, facts, gate: config.gate }` into `publishArchitectureModule` during `architecture generate` and always publish `current.json` upon completion.
  - Add concise root `ARCHITECTURE.md` (`<= 120` lines, 4 standard sections: Purpose & Boundary, Core Data Flow, Code Map, Key Invariants), register `"builtin": "architecture-docs"` in `config/kit-gates.json`, and update `README.md` to document the v2 workflow and commands.
- [x] **VERIFY-4:**
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm build && PATH="/opt/homebrew/bin:$PATH" pnpm typecheck && PATH="/opt/homebrew/bin:$PATH" pnpm lint` (Expected: all exit 0).
  - Run `PATH="/opt/homebrew/bin:$PATH" node bin/architecture-kit.mjs gate run --profile presubmit` (Expected: PASS including `architecture-docs` self-gate!).
  - Dogfood `architecture generate`, `architecture check`, and `architecture context packages/analyzers/src/architecture-collector.ts` on `architecture-kit` itself (cleaning up `.architecture-kit/` scratch output afterward if untracked) and run Semgrep security scan on modified CLI, server, and path-handling files.
- [x] **TEST-4:**
  - Update `tests/architecture-workspace.test.mjs` for v2 `initDocs` (`--force` vs preserve) and all 7 MCP tools (`get_change_context`, `search_architecture`, `list_modules`, `get_module`, `read_doc`, `lookup_symbol` disambiguation, `lookup_type` nested field lookup, live round pointer updates).
  - Create `tests/architecture-check-context.test.mjs` testing end-to-end CLI execution of `architecture generate --json`, `architecture check [--json]` (exit `0` on clean repo, exit `1` on `.architecture-kit.md` or sludge violation), and `architecture context <paths...> [--json]` (both from published `current.json` and zero-config live fallback).
  - Run `PATH="/opt/homebrew/bin:$PATH" node --test tests/architecture-workspace.test.mjs tests/architecture-check-context.test.mjs tests/cli.test.mjs tests/boundaries.test.mjs` (Expected: PASS, 0 failures) and dispatch an independent read-only review subagent over the full diff.
