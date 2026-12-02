# Action-Driver 100% Code/Interface Documentation Coverage & Error-Correcting Doc Workflow Design

- **Date:** 2026-12-02
- **Status:** Approved (Plan A + Error-Correcting Doc Agent Workflow)
- **Repositories:**
  - `/Users/jiangtao/coding/architecture-kit` (compiler, plugin/subpath AST extractor, deterministic reference generator, error-correcting doc linter)
  - `/Users/jiangtao/coding/action-driver` (49/49 module `ARCHITECTURE.md`, 15/15 Go kernel subpackage coverage, 44-file Swift helper coverage, `docs/architecture/reference/` interface books, `docs/baselines/` separation, `docs/agent-auto-review/action-driver-full-docs-prompt.md` adversarial fact-correction workflow)

## 1. Intent & Goals

### Why
`action-driver`'s existing documentation succeeded at high-level orientation (`README.md`, `system-architecture.md`, `key-flows.md`, `interfaces.md`) and removed legacy `*.architecture-kit.*` boilerplate, but stopped short of **100% code, interface, and implementation-detail coverage**:
1. **25 of 49 discovered modules lack `ARCHITECTURE.md`** (including all 17 `plugins/*`, `mcp-servers/onlyoffice` with 717 TS files, `apps/eval-runner`, `packages/foundation/*`, `communication-protocol`, and `session-view-ui`), while the remaining 24 `ARCHITECTURE.md` files average only 10–23 lines.
2. **Component library Props & public interfaces (`ui-components` 36 families / 411 exports, `workbench-ui` 33 subpaths / 757 exports)** are invisible in Git-tracked Markdown and truncated at 80 symbols in `.architecture-kit` agent cards.
3. **Plugin implementation & manifest/tool contracts** (`plugin.json` permissions/placement/activation/contextProviders, `src/catalog.ts` tool `inputSchema`/risk/timeout, `session-renderer.json`, and internal subsystems like `plugins/image-export/renderer/` or `plugins/visual-creation/scripts/entries/`) are neither extracted by `architecture-kit` nor documented per plugin.
4. **Real subpackage & native omissions**: `packages/agent/platform` has **15 Go subdirectories** (`envcfg`, `httpx`, `logging`, `runtime`, `safego`, `workspacehost` were omitted by docs claiming "9 subdomains"), and `mcp-servers/cua/native/macos` (44 Swift files across `ComputerUseCore` & `ComputerUseHelper`) has only a 3-line stub.
5. **Dual-track drift & stale truth pollution**: `docs/architecture/` mixes current architecture with 7 point-in-time baselines/audits/spikes (e.g., `infrastructure-audit.md` falsely claiming "zero SQLite / no `.github/workflows/`"), duplicates module tables in `docs/architecture/modules/*.md`, and keeps a hardcoded JS `explorer.html`.
6. **Doc agent check workflow (`docs/agent-auto-review/action-driver-full-docs-prompt.md`) & `kit:check` focus on missingness rather than factual error correction (纠错)**, failing to catch stale negative claims, count mismatches, broken inline backtick paths, or sludge inside `README.md`.

### Goals
- **100% Module, Subpackage & File-Map Coverage:** Every one of the 49 discovered modules (including all 17 `plugins/*`), all 15 Go subpackages under `packages/agent/platform`, and `mcp-servers/cua/native/macos` owns an accurate, in-depth `ARCHITECTURE.md` mapping every internal directory and core source file, state/transaction invariant, limit constant, and failure mode.
- **100% Interface, Component `Props` & Plugin Tool Schema Coverage (Zero Truncation):** Deterministically extract and publish Git-tracked, drift-checked Markdown reference books under `docs/architecture/reference/` covering all UI component Props/subpaths, Workbench ports/types, 17 plugin manifests & `catalog.ts` tool `inputSchema`s, Go/TS/MCP APIs, and 100% source-file-to-module accountability, while removing the 80-symbol cap in `.architecture-kit` agent cards.
- **Single Source of Truth & Baseline Isolation:** Move the 7 historical/baseline/spike docs out of `docs/architecture/` into `docs/baselines/`, retire duplicate `docs/architecture/modules/*.md` and hardcoded `docs/architecture/explorer.html`, and keep `docs/architecture/subsystems/*.md` focused strictly on cross-package/subsystem orchestration.
- **Mechanical + Agentic Error Correction (双向纠错):** Upgrade both `architecture-kit architecture check` (mechanical inline code-path verification, full module `ARCHITECTURE.md` enforcement, `README.md` sludge detection, cryptographic `docs/architecture/reference/` sync verification, nearest sub-doc routing in `kit:context`) and `docs/agent-auto-review/action-driver-full-docs-prompt.md` (bidirectional `Doc -> Code` & `Code -> Doc` falsification, count/constant/status/symbol audits, and independent adversarial review gates).

### Non-Goals & Anti-Goals
- **Non-Goal:** Modifying any runtime/production behavior in `/Users/jiangtao/coding/action-driver` (all `action-driver` changes are strictly documentation, metadata descriptions, and config policy fields).
- **Anti-Goal:** Hand-copying 1,000+ TypeScript `Props` fields into prose where they would silently rot, or restoring legacy `*.architecture-kit.*` leaf component files.

## 2. Constraints & Workspace Safety

1. **`action-driver` Dirty Working-Tree Preservation:** `/Users/jiangtao/coding/action-driver` is on `main` with active uncommitted changes in `apps/desktop`, `mcp-servers/cua`, `mcp-servers/onlyoffice`, and `docs/*`. Read every file from disk immediately before editing; never run `git checkout`, `git reset`, `git stash`, or `git commit` inside `action-driver`.
2. **`architecture-kit` Quality Bar:** ESM, TypeScript `strict`, explicit exports, deterministic byte-for-byte output (stable sorting, zero timestamps, zero absolute paths, zero network calls), verified via `pnpm gate` and committed on `architecture-kit` `main`.
3. **Node Runtime:** Run all `node`/`pnpm` commands with `/opt/homebrew/bin` in `PATH` (Node `v24.20.0`).

## 3. Approaches Considered

1. **Approach A (Selected — Hybrid Authoritative Prose + AST-Compiled Git-Tracked Reference Suite + Mechanical/Agentic Error Correction):**
   - Author deep module/subpackage/plugin `ARCHITECTURE.md` files for behavioral mechanics, file maps, limits, and invariants; enhance `architecture-kit` to AST-extract plugin catalogs/manifests, full TS `Props`/types, Go symbols, and source inventories into `docs/architecture/reference/*.md` guarded by a fast SHA-256 input digest check in `pnpm kit:check`, paired with inline backtick path validation and an adversarial error-correction protocol in `action-driver-full-docs-prompt.md`.
   - *Trade-off:* Requires targeted `architecture-kit` compiler/renderer/linter enhancements upfront, but guarantees 100% interface accuracy with zero manual copy-drift and `< 2s` `kit:check` execution.
2. **Approach B (Rejected — Pure Hand-Written Interface Tables):**
   - Manually transcribe all 411 `ui-components` + 757 `workbench-ui` exports and 17 plugin schemas into Markdown. Immediate drift risk whenever source Props change.
3. **Approach C (Rejected — Keep Interfaces Only in Gitignored `.architecture-kit/`):**
   - Leaves repository Markdown readers blind to component `Props` and plugin tool schemas unless running a local preview server.

## 4. Technical Design

### 4.1 `architecture-kit` Enhancements

1. **Core IR & Docs Policy (`packages/core-ir/src/architecture.ts`):**
   - Extend `ArchitectureDocsPolicySchema`:
     - `maxArchitectureLines` default remains `200` (configured to `260` in `action-driver/architecture-kit.config.json` so complex multi-slice modules fit complete file maps without artificial omission).
     - `requireAllModuleArchitectureDocs: z.boolean().default(false)` (`true` in `action-driver`).
     - `verifyInlineCodePaths: z.boolean().default(false)` (`true` in `action-driver`).
     - `checkReadmeSludge: z.boolean().default(false)` (`true` in `action-driver`).
     - `referenceDocsDir: z.string().min(1).optional()` (`"docs/architecture/reference"` in `action-driver`).
   - Extend `ArchitectureModuleNodeSchema`:
     - `sources: z.array(z.string()).default([])`
     - `pluginDetails: PluginManifestDetailsSchema.optional()` (`kind`, `pluginId`, `version`, `providesTo`, `placement`, `activation`, `requires`, `contributions`, `contextProviders`, `tools` with `id`/`modelName`/`description`/`risk`/`timeoutMs`/`sideEffects`/`requiredParams`/`properties`, `skills`, `sessionViews`).
   - Add `ArchitectureDocRuleIdSchema` values: `'missing-module-architecture-doc'`, `'broken-inline-code-path'`, `'stale-reference-doc'`.

2. **Plugin & Subpath Extraction (`packages/analyzers/src/plugin-analyzer.ts`, `architecture-collector.ts`, `type-catalog.ts`):**
   - `analyzePluginModule(root, mod)`: reads `plugin.json` or `session-renderer.json`, parses `src/catalog.ts` via TypeScript AST (`ts.createSourceFile`) to extract every static tool definition (`id`, `modelName`, `description`, `risk`, `timeoutMs`, `sideEffects`, JSON Schema `required` & `properties`), and lists `skills/**/SKILL.md`.
   - `architecture-collector.ts`: populates `mod.sources` (`ScanEntry.sources`), attaches `subpath` onto `ModuleApi` when matched via `package.json#exports` subpaths, and attaches `pluginDetails` when `plugin.json` or `session-renderer.json` exists.
   - `change-context.ts`: resolves `architectureDoc` to the deepest matching `sub-architecture` document when a queried path lies inside a documented subpackage/process (e.g., `packages/agent/platform/harness/**` -> `packages/agent/platform/harness/ARCHITECTURE.md`, `apps/desktop/src/main/**` -> `apps/desktop/src/main/ARCHITECTURE.md`).
   - `documents.ts` & `doc-linter.ts`: skip `referenceDocsDir` files from `System Guides` duplication or treat `referenceDocsDir/README.md` cleanly while validating relative links; permit `mcp-servers/<srv>/(?:engine|editor|native/[^/]+)/ARCHITECTURE.md`.

3. **Deterministic Reference Suite & Zero-Truncation Agent Cards (`packages/renderers/src/reference-docs.ts`, `agent-artifacts.ts`, `apps/cli/src/main.ts`, `apps/dev-server/src/workspace.ts`):**
   - Remove the 80-symbol cap in `renderModuleAgentCard`; render `pluginDetails`, full `sources` list, and any `sub-architecture` summaries.
   - Implement `computeReferenceSourceDigest(root, modules)` and `renderReferenceDocs(graph, sourceDigest)` producing 6 deterministic Markdown files in `<referenceDocsDir>/`:
     1. `README.md` (index, module/API/type/plugin/source totals, regeneration & check commands)
     2. `ui-component-interfaces.md` (`ui-tokens`, `ui-icons`, `i18n`, `ui-components` 36 families + subpaths + exported symbols + full `*Props`/interface field tables, `session-view-ui`)
     3. `workbench-interfaces.md` (`workbench-core`, `workbench-ui` 33 subpaths + 757 APIs + Props/Environment interfaces, `workbench-features` 13 subpaths + 104 APIs + feature port interfaces)
     4. `plugin-catalog-and-tools.md` (4 `packages/plugins/*` packages + all 17 `plugins/*` manifests, capabilities, placement, activation, contextProviders, sessionViews, skills, and complete `catalog.ts` tool parameter schemas)
     5. `platform-and-contracts-api.md` (`agent-contracts`, `agent-platform` grouped across all 15 Go subpackages, `communication` 5 packages, `foundation` 4 packages, `apps/*`, `mcp-servers/*`)
     6. `source-file-inventory.md` (complete directory-grouped inventory of all non-test `.ts`/`.tsx`/`.mts`/`.mjs`/`.go`/`.swift` source files across all 49 modules + `mcp-servers/cua/native/macos`)
   - Wire `architecture generate` to write `<referenceDocsDir>/*.md` when configured, and update `initDocs` to preserve/link core architecture guides & `reference/README.md` if present.

4. **Mechanical Error-Correcting Linter (`packages/analyzers/src/doc-linter.ts`):**
   - **`missing-module-architecture-doc`:** error if `requireAllModuleArchitectureDocs` is true and any discovered module lacks `<dir>/ARCHITECTURE.md`.
   - **`broken-inline-code-path`:** when `verifyInlineCodePaths` is true, scan non-fenced lines in current-state Markdown docs (`README.md`, `AGENTS.md`, `GLOSSARY.md`, `**/ARCHITECTURE.md`, `**/AGENTS.md`, `{apps,packages,plugins,mcp-servers,config,deploy}/**/README.md`, `docs/{architecture,development,governance,testing}/**/*.md`) for single-backtick spans matching explicit repo-relative paths (`^(?:apps|packages|plugins|mcp-servers|contracts|config|scripts|deploy|evals|rules|thirdparty|\.github\/workflows)\/[A-Za-z0-9._/-]+(?::\d+(?:-\d+)?)?$`, excluding globs/placeholders and gitignored runtime paths like `config/secrets/local.env` / `config/secrets/sources.local.json`), strip `:line`, and report an error if the target path does not exist on disk.
   - **`no-changelog-sludge` on `README.md`:** when `checkReadmeSludge` is true, enforce `forbidPatterns` (`ACT-xxx`, `artifacts/test-reports/`, `openspec/changes/`) on root and module `README.md` files as well.
   - **`stale-reference-doc`:** when `referenceDocsDir` is set, compute `computeReferenceSourceDigest(root, modules)` (`< 200ms`) and verify all 6 expected `reference/*.md` files exist and carry matching `<!-- architecture-kit-source-digest: <hex> -->`.

### 4.2 `action-driver` Documentation Convergence, 100% Deep Coverage & Doc-Agent Prompt Overhaul

1. **Hierarchy Cleanup & Baseline Isolation:**
   - Move the 7 baseline/audit/spike docs (`codex-0.166.0-alpha.6-capability-baseline.md`, `codex-0.166.0-alpha.6-roadmap-audit.md`, `codex-user-operations.md`, `go-harness-spike.md`, `infrastructure-audit.md`, `logging-and-i18n-design.md`, `phase1-codex-parity-boundary.md`) + `figures/phase1-*` into `docs/baselines/` (with a clear `docs/baselines/README.md` disclaimer banner that historical audits/spikes are point-in-time records and NOT current implementation state), updating all ~25 incoming links across `AGENTS.md`, `docs/roadmap.md`, `contracts/app-server/ARCHITECTURE.md`, `packages/ui/AGENTS.md`, `apps/desktop/AGENTS.md`, `scripts/analysis/*.md`, and active `openspec/changes/*`.
   - Delete duplicate `docs/architecture/modules/{apps-and-tools,foundation-and-ui,agent-and-contracts,first-party-plugins}.md` (after absorbing every detail into each module's own `ARCHITECTURE.md` and `contracts/*/ARCHITECTURE.md`) and delete hardcoded `docs/architecture/explorer.html`, updating `README.md`, `docs/architecture/README.md`, `module-coverage-matrix.md`, `system-architecture.md`, and `key-flows.md` to point to module `ARCHITECTURE.md`s, `docs/architecture/reference/README.md`, and `pnpm dev:kit`.
   - Trim duplicate per-package file tables out of `docs/architecture/subsystems/*.md` where they merely duplicated local `ARCHITECTURE.md`, while updating `subsystems/agent-platform.md` (all 15 Go subpackages) and `subsystems/mcp-servers.md` (`onlyoffice` 21 v3 tools + 4-engine architecture + esbuild dual-track).
   - Fix factual errors & omissions found in existing docs: `packages/README.md` (add `workbench/session-view-ui`), `config/README.md` (add `kit-gates.json` & `kit-agent.json`), `deploy/local-dev/README.md` (fix stale Web workbench note), `mcp-servers/onlyoffice/README.md` (remove `ACT-xx`, `artifacts/test-reports/*`, `openspec/changes/*` sludge and organize cleanly), `docs/governance/coding-rules.md` (update line 101 to reflect universal `ARCHITECTURE.md` + `docs/architecture/reference/`), and unify directory counts across `repository-layout.md` & `module-coverage-matrix.md`.

2. **100% Deep Module, Subpackage, Component & Plugin `ARCHITECTURE.md` Coverage:**
   - **All 49 discovered modules** have rich `ARCHITECTURE.md` files:
     - Create missing 25 `ARCHITECTURE.md` files: `apps/eval-runner`, `mcp-servers/onlyoffice`, `packages/communication/communication-protocol`, `packages/foundation/{capability-contracts,configuration,platform-core,telemetry}`, `packages/workbench/session-view-ui`, and **all 17 `plugins/*/ARCHITECTURE.md`** (each covering manifest capabilities/placement/activation, tool/view contracts, file-by-file execution paths including `image-export/renderer/*`, `visual-creation/scripts/entries/*` & `runtime/*`, `web/src/providers/*`, `memory` & `task-notes` quota SQLite schemas & byte/entry caps, `office-workflows` condense/reconcile pipelines, and `session-{statistics,trajectory}` UI presenters).
     - Expand shallow `ARCHITECTURE.md` files with complete internal file maps, ports, limits, and invariants: `packages/agent/platform` (all 15 Go subpackages + create `ARCHITECTURE.md` for `runtime/` and `workspacehost/`), `mcp-servers/cua/native/macos/ARCHITECTURE.md` (all 44 Swift files grouped by domain across `ComputerUseCore` & `ComputerUseHelper`, JSON socket protocol, AX/OCR/Overlay/Permission/Esc mechanics), `packages/ui/components` (all 36 families, `UiProvider`/`ClipboardProvider`/`Overlay`, `testId` & visual-token invariants, link to `reference/ui-component-interfaces.md`), `packages/workbench/features` (all 6 slices: `account`, `appearance`, `configuration`, `command-keybindings`, `conversation`, `diagnostics`), `packages/workbench/ui` (all 33 subpaths, Environment injection ports, visualization sandbox, frozen `src/shared/*` boundary), `packages/workbench/core`, `apps/{desktop,web,playground,cli,local-runtime,cloud-service}`, `contracts/{evaluation,localization}` (`ARCHITECTURE.md` for all 4 `contracts/*` subdirs!).

3. **Error-Correcting Documentation Agent Workflow (`docs/agent-auto-review/action-driver-full-docs-prompt.md`):**
   - Rewrite `docs/agent-auto-review/action-driver-full-docs-prompt.md` to align with the single-source v2 + `reference/` architecture and replace missingness-only checks with a **Two-Way Adversarial Verification & Fact-Correction Protocol (双向核对与反向纠错协议)**:
     - **Rule against Grouping Shortcuts:** Forbid collapsing distinct plugins or component families into generic 1-line pattern tables; every module, plugin, subpackage, public subpath, Props interface, and tool schema must be individually verifiable.
     - **6-Class Factual Error Audit (`Doc -> Code` Falsification):** Extract and falsify (1) file/directory paths (including inline backticks), (2) exported symbol/type/method/tool/env-var names, (3) hard counts & enumerations (subpackages, tools, gates, config keys, byte/entry limits), (4) implementation status claims ("已实现 / 未实现 / 待接入") across ALL repo READMEs/docs, (5) "single-source / generated" claims vs hardcoded files, and (6) baseline/spike separation (`docs/baselines/` vs `docs/architecture/`).
     - **Mechanical + Fresh-Context Adversarial Review Loop:** Require `pnpm kit:generate && pnpm kit:check && pnpm docs:check -- --all` (0 errors) followed by independent read-only subagent adversarial audits whose prompt explicitly hunts for **false/stale statements, count drift, unmapped source files, and missing Props/tool parameters**, fixing every defect before completion.
