# Action-Driver 100% Documentation Coverage & Error-Correcting Doc Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan inline on `main` (per `AGENTS.md` Rule 6 & Rule 7: subagents are reserved strictly for independent read-only review). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade `architecture-kit` with plugin/subpath AST extraction, deterministic `docs/architecture/reference/` Markdown compilation, and mechanical error-correcting doc checks, then deliver 100% module/subpackage/component/plugin documentation coverage and an adversarial error-correcting doc-agent workflow in `action-driver`.

**Architecture:** First extend `architecture-kit` (`core-ir`, `config`, `analyzers`, `renderers`, `cli`, `dev-server`) so `architecture generate` compiles deterministic interface/plugin/source reference books with a cryptographic input digest while `architecture check` and `gate run --only architecture-docs` enforce universal module `ARCHITECTURE.md` presence, inline backtick path validity, `README.md` sludge hygiene, and reference-doc sync. Next, isolate `action-driver`'s 7 historical/baseline docs into `docs/baselines/`, overhaul `docs/agent-auto-review/action-driver-full-docs-prompt.md` with bidirectional `Doc <-> Code` error correction, author deep file-level `ARCHITECTURE.md` guides across all 49 modules + 15 Go kernel subpackages + 44-file Swift helper, compile `docs/architecture/reference/*.md`, and verify with all gates plus an independent read-only review.

**Tech Stack:** TypeScript 5.9 (`strict`), Node.js `v24.20.0` (`/opt/homebrew/bin/node`), Zod v4, TypeScript Compiler API (`ts.createSourceFile` / `ts.Program`), `lychee`.

**Spec:** `docs/superpowers/specs/2026-12-02-action-driver-full-doc-coverage-design.md`

## Global Constraints

- Prepend `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH"` on all `node`/`pnpm` commands so Node `v24.20.0` is active.
- Never reset, revert, stage, or commit in-flight working-tree edits in `/Users/jiangtao/coding/action-driver`; do **not** run `git commit` inside `/Users/jiangtao/coding/action-driver`.
- Read every `action-driver` file immediately before editing so concurrent user modifications are preserved.
- All generated Markdown reference files must be 100% deterministic: stable lexical sorting, zero wall-clock timestamps, zero machine absolute paths, zero network calls.

## Review Focus

1. **`gate run --only architecture-docs` ignoring root `docsPolicy`:** `loadConfig(file, 'gate')` previously skipped loading `flows.architecture.docsPolicy`, causing `gate run` to fall back to default policy while `architecture check` used configured policy; pinned by test in Task 1.
2. **False positives on inline backtick code spans (`broken-inline-code-path`):** Code spans containing globs (`apps/*`), placeholders (`plugins/<name>/src/catalog.ts`), `:line-range` suffixes (`apps/web/src/App.tsx:31-116`), Go module import paths (`github.com/...`), or gitignored local secret files (`config/secrets/local.env`) must be parsed/filtered cleanly while genuinely missing repo paths (`apps/local-runtime/src/docker-assistant`) fail with `broken-inline-code-path`; pinned by test in Task 1.
3. **Zero code execution when extracting plugin `src/catalog.ts`:** Plugin catalogs import `@action-driver/native-plugin-sdk` and have unbuilt TS sources; `analyzePluginModule` must parse `src/catalog.ts` purely via `ts.createSourceFile` AST traversal (handling both `plugins/*/plugin.json` and `plugins/session-*/session-renderer.json`), pinned by test in Task 1.
4. **Reference doc drift detection without slow TypeScript program compilation during `kit:check`:** `computeReferenceSourceDigest` hashes sorted discovered module manifests, `ARCHITECTURE.md` files, and non-test source files so modifying any component `Props` or plugin `catalog.ts` triggers `stale-reference-doc` in `< 200ms` until `architecture generate` refreshes `docs/architecture/reference/*.md`; pinned by test in Task 1.
5. **Dangling relative links after moving 7 baseline docs to `docs/baselines/` and retiring `modules/*.md` + `explorer.html`:** Every relative link across `AGENTS.md`, `README.md`, `docs/**`, `contracts/**`, `packages/**`, `scripts/analysis/**`, and active `openspec/changes/**` must pass both `pnpm kit:check` and `pnpm docs:check -- --all`; verified in Task 2 & Task 5.

---

### Task 1: `architecture-kit` Plugin/Subpath Analyzer, Reference Suite Generator & Error-Correcting Doc Linter

**Files:**
- Modify: `packages/core-ir/src/architecture.ts`
- Modify: `packages/config/src/index.ts`
- Create: `packages/analyzers/src/plugin-analyzer.ts`
- Modify: `packages/analyzers/src/architecture-collector.ts`
- Modify: `packages/analyzers/src/documents.ts`
- Modify: `packages/analyzers/src/change-context.ts`
- Modify: `packages/analyzers/src/doc-linter.ts`
- Modify: `packages/analyzers/src/index.ts`
- Create: `packages/renderers/src/reference-docs.ts`
- Modify: `packages/renderers/src/agent-artifacts.ts`
- Modify: `packages/renderers/src/index.ts`
- Modify: `apps/cli/src/main.ts`
- Modify: `apps/dev-server/src/workspace.ts`
- Modify: `tests/architecture-compiler.test.mjs`

**Interfaces:**
- Produces:
  - `ArchitectureDocsPolicy` with `requireAllModuleArchitectureDocs`, `verifyInlineCodePaths`, `checkReadmeSludge`, `referenceDocsDir` + root `architecture-kit.config.json#docsPolicy` support (propagated into both `architecture` and `gate` flows).
  - `REFERENCE_DOC_FILENAMES` & `REFERENCE_DIGEST_HEADER_PREFIX` in `@architecture-kit/core-ir`.
  - `analyzePluginModule(root: string, mod: ScanEntry): Promise<PluginManifestDetails | undefined>` and `computeReferenceSourceDigest(root: string, storageRoot: string, modules?: readonly ScanEntry[]): Promise<string>` in `@architecture-kit/analyzers`.
  - `ArchitectureModuleNode.sources` (`string[]`), `ArchitectureModuleNode.pluginDetails`, `ModuleApi.subpath`, `ArchitectureGraph.sourceDigest`, and nearest `sub-architecture` resolution in `resolveChangeContext`.
  - `renderReferenceDocs(graph: ArchitectureGraph): ReadonlyMap<string, string>` in `@architecture-kit/renderers` (generating `README.md`, `ui-component-interfaces.md`, `workbench-interfaces.md`, `plugin-catalog-and-tools.md`, `platform-and-contracts-api.md`, `source-file-inventory.md`) and uncapped `renderModuleAgentCard`.
  - `lintArchitectureDocs` enforcing `missing-module-architecture-doc`, `broken-inline-code-path`, `README.md` `no-changelog-sludge`, and `stale-reference-doc`.

- [x] **CODE-1:**
  - Extend `packages/core-ir/src/architecture.ts` with `PluginToolPropertySchema`, `PluginToolSpecSchema`, `PluginManifestDetailsSchema`, `REFERENCE_DOC_FILENAMES`, `REFERENCE_DIGEST_HEADER_PREFIX`, new `ArchitectureDocsPolicySchema` fields, `ArchitectureModuleNodeSchema` (`sources`, `pluginDetails`), `ArchitectureGraphSchema` (`sourceDigest`), and `ArchitectureDocRuleIdSchema` (`missing-module-architecture-doc`, `broken-inline-code-path`, `stale-reference-doc`).
  - Update `packages/config/src/index.ts` (`RootConfigSchema` + `loadConfig`) to accept top-level `docsPolicy` and populate `flows.architecture.docsPolicy` even when `only === 'gate'`.
  - Implement `packages/analyzers/src/plugin-analyzer.ts` (`analyzePluginModule`) parsing `plugin.json` / `session-renderer.json`, AST-extracting `src/catalog.ts` tools (`id`, `modelName`, `version`, `description`, `risk`, `timeoutMs`, `sideEffects`, `requiredParams`, `properties`), and scanning `skills/**/SKILL.md`.
  - Update `packages/analyzers/src/discover.ts` (also recognize `session-renderer.json` as `pluginManifest` when `plugin.json` is absent), `packages/analyzers/src/documents.ts` (exclude `<referenceDocsDir>/*.md` from `System Guides` indexing while permitting `mcp-servers/*/(?:engine|editor|native/*)/ARCHITECTURE.md`), `packages/analyzers/src/architecture-collector.ts` (populate `sources`, `subpath` on `apis`, `pluginDetails`, and `sourceDigest`), `packages/analyzers/src/change-context.ts` (nearest ancestor `sub-architecture` selection), and `packages/analyzers/src/doc-linter.ts` (`computeReferenceSourceDigest` + 4 error-correcting checks).
  - Implement `packages/renderers/src/reference-docs.ts` (`renderReferenceDocs`), remove the 80-symbol cap in `packages/renderers/src/agent-artifacts.ts` (adding `pluginDetails` and `sources`), wire `referenceDocsDir` emission into `apps/cli/src/main.ts` (`architecture generate`), and update `apps/dev-server/src/workspace.ts` (`initDocs` links `reference/README.md` when `referenceDocsDir` is configured).
- [x] **VERIFY-1:**
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm exec prettier --write packages/core-ir/src/architecture.ts packages/config/src/index.ts packages/analyzers/src/*.ts packages/renderers/src/*.ts apps/cli/src/main.ts apps/dev-server/src/workspace.ts && PATH="/opt/homebrew/bin:$PATH" pnpm gate` (Expected: exit 0, all 5 gate checks pass).
- [x] **TEST-1:**
  - Add contract tests in `tests/architecture-compiler.test.mjs` covering: (a) `analyzePluginModule` extracting `plugin.json` + `src/catalog.ts` tool JSON Schema properties & `session-renderer.json` views without executing plugin code, (b) `resolveChangeContext` selecting `packages/agent/platform/harness/ARCHITECTURE.md` over `packages/agent/platform/ARCHITECTURE.md` for `packages/agent/platform/harness/service/turn.go`, (c) `lintArchitectureDocs` catching `missing-module-architecture-doc`, `broken-inline-code-path` (while ignoring globs, `<placeholder>`, `config/secrets/local.env`, and `:line-range` on valid files), `README.md` `no-changelog-sludge`, and `stale-reference-doc` after source mutation, and (d) `gate run --only architecture-docs` honoring root `architecture-kit.config.json#docsPolicy` + `architecture generate` writing deterministic `docs/architecture/reference/*.md`.
  - Run `PATH="/opt/homebrew/bin:$PATH" node --test tests/architecture-compiler.test.mjs` (Expected: PASS) and commit Task 1 on `architecture-kit` `main`.

---

### Task 2: `action-driver` Baseline Isolation, Duplicate Retirement, README Fact Fixes & Error-Correcting Doc-Agent Prompt

**Files (in `/Users/jiangtao/coding/action-driver`):**
- Modify: `architecture-kit.config.json` (enable `docsPolicy` with `maxArchitectureLines: 260`, `requirePublicPackageSummary: true`, `requireAllModuleArchitectureDocs: true`, `verifyInlineCodePaths: true`, `checkReadmeSludge: true`, `referenceDocsDir: "docs/architecture/reference"`)
- Create: `docs/baselines/README.md` and move 7 historical/baseline files (`codex-0.166.0-alpha.6-capability-baseline.md`, `codex-0.166.0-alpha.6-roadmap-audit.md`, `codex-user-operations.md`, `go-harness-spike.md`, `infrastructure-audit.md`, `logging-and-i18n-design.md`, `phase1-codex-parity-boundary.md`) + `docs/architecture/figures/phase1-*` -> `docs/baselines/` & `docs/baselines/figures/`
- Delete: `docs/architecture/explorer.html` and `docs/architecture/modules/{apps-and-tools,foundation-and-ui,agent-and-contracts,first-party-plugins}.md`
- Modify: `docs/agent-auto-review/action-driver-full-docs-prompt.md` (bidirectional `Doc <-> Code` error-correction workflow + 100% interface/plugin/file coverage standard)
- Modify: `AGENTS.md`, `README.md`, `docs/architecture/{README,system-architecture,key-flows,interfaces,module-coverage-matrix,known-gaps-and-defects}.md`, `docs/architecture/subsystems/*.md`, `docs/governance/coding-rules.md`, `docs/development/repository-layout.md`, `docs/roadmap.md`, `packages/README.md`, `config/README.md`, `deploy/local-dev/README.md`, `mcp-servers/onlyoffice/README.md`, `apps/desktop/AGENTS.md`, `packages/ui/AGENTS.md`, `contracts/app-server/ARCHITECTURE.md`, `scripts/analysis/{platform-framework-selection,platform-target-boundary-review,vscode-chromium-module-design}.md`, `openspec/changes/align-phase1-*/{design,proposal,acceptance}.md`

**Interfaces:**
- Consumes Task 1 `architecture-kit` build; produces clean baseline isolation (`0` stale audits/spikes in `docs/architecture/`), `0` sludge in `README.md`s, updated incoming links, and the upgraded `action-driver-full-docs-prompt.md`.

- [ ] **CODE-2:**
  - Move the 7 baseline/audit/spike files and 7 `phase1-*` figures into `docs/baselines/` (`docs/baselines/figures/`), add `docs/baselines/README.md` clarifying point-in-time status, and update all incoming links across `AGENTS.md`, `docs/roadmap.md`, `contracts/app-server/ARCHITECTURE.md`, `apps/desktop/AGENTS.md`, `packages/ui/AGENTS.md`, `scripts/analysis/*.md`, and active `openspec/changes/*`.
  - Delete `docs/architecture/explorer.html` and `docs/architecture/modules/*.md`; update `README.md`, `docs/architecture/{README,system-architecture,key-flows,interfaces,module-coverage-matrix,known-gaps-and-defects}.md`, and `docs/architecture/subsystems/*.md` (adding all 15 Go subpackages in `subsystems/agent-platform.md` and all 21 v3 tools + 4-engine dual-track details in `subsystems/mcp-servers.md` & `interfaces.md`).
  - Fix `packages/README.md` (`workbench/session-view-ui`), `config/README.md` (`kit-gates.json`, `kit-agent.json`), `deploy/local-dev/README.md` (Web workbench status), `docs/governance/coding-rules.md` (universal `ARCHITECTURE.md` + `docs/architecture/reference/`), and clean ticket/report sludge from `mcp-servers/onlyoffice/README.md`.
  - Rewrite `docs/agent-auto-review/action-driver-full-docs-prompt.md` with the 6-class bidirectional error-correction (`Doc <-> Code` falsification) workflow, prohibition of plugin/component pattern-grouping shortcuts, and adversarial independent review loop; update `architecture-kit.config.json` with `docsPolicy`.
- [ ] **VERIFY-2:**
  - Verify `ls /Users/jiangtao/coding/action-driver/docs/architecture` contains only current architecture guides, `subsystems/`, `reference/` (generated in Task 5), and `figures/` (`*.svg` + `*.diagram.yaml`).
- [ ] **TEST-2:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" node bin/architecture-kit.mjs config validate --config /Users/jiangtao/coding/action-driver/architecture-kit.config.json` (Expected: `Configuration valid`).

---

### Task 3: Deep File-Level `ARCHITECTURE.md` Coverage for Apps, Go Kernel (15 Subpackages), MCP Servers & Contracts

**Files (in `/Users/jiangtao/coding/action-driver`):**
- Create/Expand Apps: `apps/eval-runner/ARCHITECTURE.md` (create), `apps/{cli,cloud-service,desktop,local-runtime,playground,web}/ARCHITECTURE.md` (expand internal file maps, ports, lifecycle & failure modes)
- Expand/Create Go Kernel (15/15 subpackages): `packages/agent/platform/ARCHITECTURE.md` (list all 15 subpackages), `packages/agent/platform/runtime/ARCHITECTURE.md` (create), `packages/agent/platform/workspacehost/ARCHITECTURE.md` (create), `packages/agent/platform/{envcfg,httpx,logging,safego}/ARCHITECTURE.md` (create concise boundary & file maps), verify/enrich existing 9 subpackage `ARCHITECTURE.md` files
- Create/Expand MCP & Native: `mcp-servers/onlyoffice/ARCHITECTURE.md` (create — 3-tier Inversify DI, `src/{composition,transport,handlers}`, `engine/source/{core,infra,sandbox-runtime,native,contracts,word,spreadsheet,presentation,pdf}`, `engine/build.mjs` Track 1/Track 2 bundles, 21 v3 tools, F3 & conflict invariants), `mcp-servers/cua/ARCHITECTURE.md` (expand), `mcp-servers/cua/native/macos/ARCHITECTURE.md` (expand from 3 lines to cover all 44 Swift files across `ComputerUseCore` & `ComputerUseHelper`)
- Create Contracts: `contracts/evaluation/ARCHITECTURE.md`, `contracts/localization/ARCHITECTURE.md`
- Create/Expand Shared Packages: `packages/foundation/{capability-contracts,configuration,platform-core,telemetry}/ARCHITECTURE.md` (create), `packages/communication/communication-protocol/ARCHITECTURE.md` (create), `packages/workbench/session-view-ui/ARCHITECTURE.md` (create), `packages/ui/{components,icons,tokens,i18n}/ARCHITECTURE.md` (expand component families, `UiProvider`/`ClipboardProvider`/`Overlay` context contracts, token solver & icon catalog), `packages/workbench/{core,features,ui}/ARCHITECTURE.md` (expand all 6 feature slices in `features`, all 33 subpaths + Environment ports + frozen `src/shared` boundary in `ui`), `packages/communication/{app-client,app-contracts,app-client-go,app-contracts-go}/ARCHITECTURE.md` & `packages/plugins/{plugin-contracts,native-plugin-sdk,plugin-manager,native-plugin-host-node}/ARCHITECTURE.md` (enrich file maps & invariants)

**Interfaces:**
- Consumes real working-tree sources across `apps/*`, `packages/*/*`, `mcp-servers/*`, `contracts/*`; produces complete `ARCHITECTURE.md` coverage for 32 non-plugin modules + 15 Go subpackages + SwiftPM root + 4 contract domains.

- [ ] **CODE-3:**
  - Inspect source files of each target directory and write accurate, zero-sludge `ARCHITECTURE.md` (`<= 260` lines each) covering responsibility boundary, entrypoint & DI assembly, complete subdirectory/core-file codemap, primary execution & state transitions, limits/persistence/error semantics, verification commands, and cross-links to `docs/architecture/reference/*.md`.
- [ ] **VERIFY-3:**
  - Verify every non-plugin module directory (32/32), all 15 `packages/agent/platform/*` subdirectories, `mcp-servers/cua/native/macos`, and all 4 `contracts/*` directories contain `ARCHITECTURE.md` within the 260-line budget.
- [ ] **TEST-3:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" node bin/architecture-kit.mjs architecture check --config /Users/jiangtao/coding/action-driver/architecture-kit.config.json` and confirm `0` errors on all Task 3 files (only the 17 `plugins/*` and pending `reference/*` remain for Tasks 4–5).

---

### Task 4: Per-Plugin Deep `ARCHITECTURE.md` & Manifest Summary Coverage for All 17 First-Party Plugins

**Files (in `/Users/jiangtao/coding/action-driver`):**
- Create 17 `ARCHITECTURE.md` files:
  - `plugins/browser-use/ARCHITECTURE.md`
  - `plugins/chart-echarts/ARCHITECTURE.md`
  - `plugins/command/ARCHITECTURE.md`
  - `plugins/computer-use/ARCHITECTURE.md`
  - `plugins/files/ARCHITECTURE.md`
  - `plugins/google/ARCHITECTURE.md`
  - `plugins/image-export/ARCHITECTURE.md` (including `renderer/` isolated Chromium/SVG capture service, seccomp profile, limits, data-image/SVG policies)
  - `plugins/memory/ARCHITECTURE.md` (including `operations.ts` 65,536B body cap, latest-64 index, `memory.index` 16,384B context provider, kebab-case topic & `userQuote` invariants)
  - `plugins/notion/ARCHITECTURE.md`
  - `plugins/office-workflows/ARCHITECTURE.md` (including `doc-condense.ts`, `sheet-reconcile.ts`, and bundled skills)
  - `plugins/session-statistics/ARCHITECTURE.md` (`session-renderer.json` + 10 `ui/*` metrics/table/jump controller files)
  - `plugins/session-trajectory/ARCHITECTURE.md` (`session-renderer.json` + 7 `ui/*` timeline/inspector/turn-table files)
  - `plugins/skills/ARCHITECTURE.md` (including `skill-creator` bundle & host snapshot flow)
  - `plugins/task-notes/ARCHITECTURE.md` (`operations.ts` quota transaction schema & invariants)
  - `plugins/todoist/ARCHITECTURE.md`
  - `plugins/visual-creation/ARCHITECTURE.md` (including `execution.ts`, `html-libraries.ts`, `limits.ts`, `src/runtime/*`, and `scripts/entries/cursor-canvas*` & `svelte-*` bundles)
  - `plugins/web/ARCHITECTURE.md` (including `composition/*`, `provider-service.ts`, `providers/*`, `limits.ts`, `contracts.ts`)

**Interfaces:**
- Consumes each plugin's `plugin.json` / `session-renderer.json`, `src/*`, `ui/*`, `renderer/*`, `scripts/*`, `skills/*`; produces 17/17 plugin `ARCHITECTURE.md` files so 49/49 workspace modules have complete hand-authored implementation guides.

- [ ] **CODE-4:**
  - Read every source file and manifest across all 17 `plugins/*` directories and author dedicated `plugins/<name>/ARCHITECTURE.md` files detailing: (1) plugin identity, placement, capabilities (`requires`), activation & `contextProviders`/`sessionViews`, (2) exposed tools/skills/views & link to `docs/architecture/reference/plugin-catalog-and-tools.md`, (3) complete internal file-by-file codemap (including sub-packages like `image-export/renderer/` and `visual-creation/scripts/`), (4) execution path, storage/quota/size limits, and error codes, and (5) verification commands.
- [ ] **VERIFY-4:**
  - Verify all 49 discovered modules have `<dir>/ARCHITECTURE.md` (`missing-module-architecture-doc = 0`).
- [ ] **TEST-4:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver check:package-exports` (Expected: exit 0).

---

### Task 5: Generate `docs/architecture/reference/` Suite, Run Mechanical Error-Correction Gates & Independent Adversarial Review

**Files:**
- Generate (tracked in `action-driver`): `docs/architecture/reference/{README,ui-component-interfaces,workbench-interfaces,plugin-catalog-and-tools,platform-and-contracts-api,source-file-inventory}.md`
- Generate (gitignored in `action-driver`): `.architecture-kit/architecture/*` (`current.json`, HTML/SVG portal, `llms.txt`, `llms-full.txt`, uncapped `site/agent/modules/*.md`)
- Update checklist: `docs/superpowers/plans/2026-12-02-action-driver-full-doc-coverage.md`

**Interfaces:**
- Consumes Tasks 1–4; produces synchronized `docs/architecture/reference/*.md` + `.architecture-kit/architecture/current.json`, passes all mechanical error-correction gates, and passes independent read-only adversarial review.

- [ ] **CODE-5:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver kit:generate` to compile `docs/architecture/reference/*.md` and `.architecture-kit/architecture/` portal & agent artifacts, and verify `docs/architecture/README.md` & `module-coverage-matrix.md` link cleanly to all 6 reference volumes and 49 module `ARCHITECTURE.md`s.
- [ ] **VERIFY-5:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver kit:check` (Expected: `PASS`, `0 error(s)`, `0 warning(s)` — confirming 49/49 `ARCHITECTURE.md`, 0 broken links, 0 broken inline backtick paths, 0 README/arch sludge, and matching `reference/` SHA-256 source digest).
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" node bin/architecture-kit.mjs gate run --only validate-config,package-exports,architecture-docs --config /Users/jiangtao/coding/action-driver/architecture-kit.config.json` (Expected: 3/3 PASS).
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver docs:check -- --all` and `lychee --offline --no-progress --include-fragments=anchor-only` across all `docs/**/*.md`, `README.md`, `**/ARCHITECTURE.md`, `**/AGENTS.md` (Expected: exit 0, 0 broken links/anchors).
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver codex:check` and `pnpm --dir /Users/jiangtao/coding/action-driver check:test-guard` (Expected: exit 0) and `PATH="/opt/homebrew/bin:$PATH" pnpm gate` in `architecture-kit` (Expected: 5/5 PASS).
- [ ] **TEST-5:**
  - Verify MCP stdio queries (`list_modules`, `get_module` on `ui-components` & `memory-plugin`, `get_change_context` on `packages/agent/platform/harness/service/turn.go` & `plugins/image-export/renderer/src/server.ts`, `lookup_type` on `ButtonProps`) against `action-driver`'s published snapshot.
  - Dispatch an independent read-only `research` subagent executing the adversarial `Doc <-> Code` error-correction audit from `docs/agent-auto-review/action-driver-full-docs-prompt.md`; fix any factual errors or coverage gaps surfaced, re-run `kit:generate` + `kit:check` + `docs:check`, and record final verification evidence.
