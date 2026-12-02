# Action-Driver Clean-Slate Architecture v2 Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan inline on `main` (per `AGENTS.md` Rule 6 & Rule 7: subagents are reserved strictly for independent read-only review). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refine `architecture-kit` polyglot discovery for dual-manifest Go / SwiftPM roots and migrate `/Users/jiangtao/coding/action-driver` to 0 architecture-doc errors/warnings with full v2 portal, gate, and MCP integration.

**Architecture:** First update `architecture-kit` (`discover.ts`, `documents.ts`, `content.ts`) and rebuild so `action-driver`'s `link:../architecture-kit` immediately picks up dual-manifest Go (`go.mod` + script `package.json`), Go domain subtrees, and `Package.swift` roots. Next, migrate `action-driver`'s 5 UI component registries, convert substantive module docs to clean `ARCHITECTURE.md`, delete 124 boilerplate/duplicate `*.architecture-kit.md` files, fix sludge/line-budgets/summaries, wire `kit-gates.json` + `codex:configure` MCP, and generate the v2 site & agent artifacts.

**Tech Stack:** TypeScript 5.9 (`strict`), Node.js `>= 22.20` (`/opt/homebrew/bin/node` v24.20.0), pnpm workspaces, `smol-toml`, `lychee` (`agent docs`).

**Spec:** `docs/superpowers/specs/2026-12-02-action-driver-architecture-migration-design.md`

## Global Constraints

- Prepend `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH"` on all `node` / `pnpm` commands so Node `v24.20.0` is active.
- Never reset, revert, stage, or commit unrelated uncommitted files in `/Users/jiangtao/coding/action-driver`; do **not** run `git commit` inside `/Users/jiangtao/coding/action-driver` (`main` auto-commit is forbidden by `action-driver/AGENTS.md`).
- Read current working-tree files before editing so in-flight changes in `action-driver` are preserved.
- Zero `*.architecture-kit.*` files may remain anywhere in `/Users/jiangtao/coding/action-driver` (excluding gitignored `.architecture-kit/` runtime output).

## Review Focus

1. **Dual-manifest Go apps (`apps/cli`, `apps/local-runtime`, `apps/eval-runner`):** When a directory has both `go.mod` and a script-only `package.json` (`0` `.ts`/`.tsx` files), `discoverModules` must classify it as `kind: 'go'` (`manifest: '<dir>/go.mod'`) while keeping TS+Go hybrid directories (with `.ts` sources) as TS; pinned by test in Task 1.
2. **SwiftPM (`Package.swift`) & nested Go domain (`storage/{data,model}/*.go`) `ARCHITECTURE.md` roots:** `lintArchitectureDocs` must permit `mcp-servers/cua/native/macos/ARCHITECTURE.md` and `packages/agent/platform/storage/ARCHITECTURE.md` while still rejecting leaf React/TS folders like `apps/web/src/app/ARCHITECTURE.md`; pinned by test in Task 1.
3. **UI component catalog export compatibility (`@action-driver/ui-components/catalog`):** Renaming `registry.architecture-kit.json` -> `component-registry.json` must update `packages/ui/components/package.json#exports["./catalog"]`, `check-package-exports.mjs`, and all 4 `scripts/analysis/*.mjs` scripts without breaking `pnpm gate run --only package-exports`; verified in Task 2 & Task 4.
4. **Dangling Markdown links after deleting 150+ `*.architecture-kit.md` files:** Every link in `AGENTS.md`, `docs/governance/*.md`, `docs/development/*.md`, `docs/architecture/*.md`, and `scripts/analysis/*.{md,html}` must resolve cleanly under both `architecture check` and `pnpm docs:check` (`lychee`); verified in Task 3 & Task 4.
5. **Idempotent `pnpm codex:configure` & `pnpm codex:check`:** Adding `[mcp_servers.architecture-kit]` / `mcpServers["architecture-kit"]` in `scripts/lib/codex-development.mjs` must pass Python `tomllib.loads` validation and round-trip `pnpm codex:check` with exit code `0`; verified in Task 3 & Task 4.

---

### Task 1: `architecture-kit` Polyglot Refinements (Dual-Manifest Go, SwiftPM & Go Domain Subtrees)

**Files:**
- Modify: `packages/analyzers/src/discover.ts`
- Modify: `packages/analyzers/src/documents.ts`
- Modify: `packages/agent-tooling/src/content.ts`
- Modify: `tests/architecture-compiler.test.mjs`

**Interfaces:**
- Produces updated `discoverModules` (classifying `hasGoMod` dirs with zero `.ts`/`.tsx` sources as `kind: 'go'`) and `isPermittedArchitectureDocLocation` (permitting `Package.swift` dirs, Go `<goDir>/<domain>/ARCHITECTURE.md` with nested `.go` files, and `<goDir>/cmd/<bin>/ARCHITECTURE.md` even before module map lookup).

- [x] **CODE-1:**
  - Update `packages/analyzers/src/discover.ts`: check `const hasTsSources = bucket.sources.some((f) => /\.[cm]?tsx?$/.test(f))` and enter the Go module branch whenever `bucket.hasGoMod && (!bucket.hasPackageJson || !hasTsSources)`.
  - Update `packages/analyzers/src/documents.ts` (`isPermittedArchitectureDocLocation`):
    - Return `true` when `allFilesSet.has(posix.join(dir, 'Package.swift'))`.
    - Detect parent/grandparent Go root via `modulesByDir.get(...)?.kind === 'go' || allFilesSet.has(posix.join(..., 'go.mod'))` and permit 1st-level Go domain directories or `cmd/<bin>` directories when any non-test `.go` file exists at `posix.dirname(candidate) === dir || candidate.startsWith(dir + '/')`.
  - Remove `'apps/desktop/development-agent.architecture-kit.md'` from `allGovernanceDocuments` in `packages/agent-tooling/src/content.ts`.
- [x] **VERIFY-1:**
  - Run `PATH="/opt/homebrew/bin:$PATH" pnpm exec prettier --write packages/analyzers/src/discover.ts packages/analyzers/src/documents.ts packages/agent-tooling/src/content.ts tests/architecture-compiler.test.mjs && PATH="/opt/homebrew/bin:$PATH" pnpm gate` (Expected: exit 0, 5/5 checks pass).
- [x] **TEST-1:**
  - Add assertions to `tests/architecture-compiler.test.mjs` covering: (a) a Go service directory containing both `go.mod` and a script-only `package.json` (`apps/local-runtime`) discovered as `kind: 'go'` with Go `require` edges, (b) `mcp-servers/cua/native/macos/Package.swift` + `ARCHITECTURE.md` passing `lintArchitectureDocs`, and (c) `packages/agent/platform/storage/data/store.go` + `packages/agent/platform/storage/ARCHITECTURE.md` passing `lintArchitectureDocs`.
  - Run `PATH="/opt/homebrew/bin:$PATH" node --test tests/architecture-compiler.test.mjs` (Expected: PASS) and commit Task 1 on `architecture-kit` `main`.

---

### Task 2: `action-driver` Component Registries, `ARCHITECTURE.md` Migrations & Legacy File Deletion

**Files (in `/Users/jiangtao/coding/action-driver`):**
- Rename `registry.architecture-kit.json` -> `component-registry.json` in `packages/ui`, `packages/ui/components`, `packages/ui/icons`, `packages/ui/tokens`, `packages/workbench/ui` and update `packages/ui/components/package.json` + 4 `scripts/analysis/*.mjs` files.
- Create concise `ARCHITECTURE.md` (`<= 150` lines, zero ticket sludge) for 15 core packages/processes (`apps/desktop/src/main`, `mcp-servers/cua`, `packages/agent/agent-contracts`, `packages/communication/{app-client,app-contracts}`, `packages/plugins/{plugin-contracts,plugin-manager,native-plugin-host-node,native-plugin-sdk}`, `packages/ui/{components,i18n,icons,tokens}`, `packages/workbench/{core,ui}`).
- Consolidate & delete leaf `apps/web/src/app/ARCHITECTURE.md` and `packages/workbench/features/src/features/conversation/ARCHITECTURE.md` into their module-root `ARCHITECTURE.md`s.
- Clean changelog/ticket sludge and >200-line overflow in `apps/playground/ARCHITECTURE.md`, `contracts/app-server/ARCHITECTURE.md`, and `packages/agent/platform/{appserver,execution,storage}/ARCHITECTURE.md`.
- Populate missing `description` fields in `packages/*/*/package.json` (15 public packages) and delete all 160 remaining `*.architecture-kit.md` files.

**Interfaces:**
- Consumes Task 1 `architecture-kit` v2 build; produces a repository with `0` `*.architecture-kit.*` files and `0` `lintArchitectureDocs` errors/warnings (except any governance doc links updated in Task 3).

- [ ] **CODE-2:**
  - Rename the 5 `registry.architecture-kit.json` files to `component-registry.json`; update `packages/ui/components/package.json` (`"./catalog"`) and `scripts/analysis/{audit-codex-foundation-parity,build-codex-component-inventory,product-localization-inventory,sync-codex-component-catalog}.mjs`.
  - Read existing `README.architecture-kit.md` + source layout for the 15 core packages/processes, write clean `ARCHITECTURE.md` files (`<= 150` lines each), verify `GLOSSARY.md` covers `terminology.architecture-kit.md`, merge the 2 leaf `ARCHITECTURE.md` files into `apps/web/ARCHITECTURE.md` and `packages/workbench/features/ARCHITECTURE.md`, and clean sludge/line-count in the 5 flagged `ARCHITECTURE.md` files.
  - Add concise 1-sentence `description` fields to public `packages/*/*/package.json` (and `plugins/*/package.json` where missing), then delete all 160 `*.architecture-kit.md` files and the 2 merged leaf `ARCHITECTURE.md` files.
- [ ] **VERIFY-2:**
  - Run `PATH="/opt/homebrew/bin:$PATH" node bin/architecture-kit.mjs gate run --only package-exports --config /Users/jiangtao/coding/action-driver/architecture-kit.config.json` (Expected: PASS).
- [ ] **TEST-2:**
  - Run `PATH="/opt/homebrew/bin:$PATH" node bin/architecture-kit.mjs architecture check --config /Users/jiangtao/coding/action-driver/architecture-kit.config.json` and confirm `legacy-doc-filename = 0`, `no-leaf-component-doc-sprawl = 0`, `no-changelog-sludge = 0`, `architecture-doc-line-budget = 0`, `public-module-missing-summary = 0`.

---

### Task 3: `action-driver` Governance Links, `kit-gates.json`, Package Scripts & MCP Provisioning

**Files (in `/Users/jiangtao/coding/action-driver`):**
- Modify: `AGENTS.md`, `docs/governance/coding-rules.md`, `docs/development/codex-development.md`, `docs/development/repository-layout.md`, `docs/architecture/codex-user-operations.md`, `docs/architecture/phase1-codex-parity-boundary.md`, `scripts/analysis/{open-source-architecture-field-guide.html,platform-framework-selection.md,vscode-chromium-decisions.html,vscode-chromium-module-design.md}`
- Regenerate: `docs/architecture/README.md`
- Modify: `config/quality/kit-gates.json`, `package.json`
- Modify: `scripts/lib/codex-development.mjs`, `config/agent-development/mcp.example.json`, `config/agent-development/codex.config.example.toml`

**Interfaces:**
- Consumes Task 2 migrated `ARCHITECTURE.md` & `component-registry.json` paths; produces zero broken links, active `architecture-docs` gate check, `pnpm kit:check` / `pnpm kit:context` scripts, and configured `architecture-kit` MCP server in `.mcp.json` & `.codex/config.toml`.

- [ ] **CODE-3:**
  - Update all references to `*.architecture-kit.*` across `AGENTS.md`, `docs/{governance,development,architecture}/*.md`, and `scripts/analysis/*` to point to the v2 `ARCHITECTURE.md`, `component-registry.json`, `GLOSSARY.md`, or source entrypoints, and update workflow instructions in `AGENTS.md` & `coding-rules.md` to reference `ARCHITECTURE.md` + `pnpm kit:context` / MCP `get_change_context`.
  - Add `"architecture-docs"` builtin check to `config/quality/kit-gates.json` and `"kit:check"` / `"kit:context"` scripts to `package.json`.
  - Update `scripts/lib/codex-development.mjs` (`renderConfig` & `renderMcpConfig`), `config/agent-development/mcp.example.json`, and `config/agent-development/codex.config.example.toml` to register `architecture-kit` MCP (`command = "<REPO_ROOT>/node_modules/.bin/architecture-kit"`, `args = ["architecture", "mcp", "--config", "<REPO_ROOT>/architecture-kit.config.json"]`).
  - Run `architecture-kit architecture init-docs --force --config /Users/jiangtao/coding/action-driver/architecture-kit.config.json` and `pnpm --dir /Users/jiangtao/coding/action-driver codex:configure`.
- [ ] **VERIFY-3:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver codex:check` (Expected: exit 0).
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver kit:check` (Expected: PASS, 0 errors, 0 warnings).
- [ ] **TEST-3:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver docs:check -- --all` (Expected: exit 0, 0 broken links via `lychee`).

---

### Task 4: Full v2 Portal Generation, MCP End-to-End Smoke & Independent Read-Only Review

**Files:**
- Generate runtime output (gitignored): `/Users/jiangtao/coding/action-driver/.architecture-kit/architecture/*`
- Update checklist: `docs/superpowers/plans/2026-12-02-action-driver-architecture-migration.md`

**Interfaces:**
- Consumes Tasks 1–3; verifies end-to-end `pnpm kit:generate`, `gate run --only architecture-docs`, `kit:context`, live stdio MCP tool calls against `action-driver`'s generated v2 graph, and independent read-only review.

- [ ] **CODE-4:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" pnpm --dir /Users/jiangtao/coding/action-driver kit:generate` to compile the v2 polyglot graph, static HTML5/SVG portal, `llms.txt`, `llms-full.txt`, and `site/agent/modules/*.md`.
- [ ] **VERIFY-4:**
  - Run `PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH" node bin/architecture-kit.mjs gate run --only validate-config,package-exports,architecture-docs --config /Users/jiangtao/coding/action-driver/architecture-kit.config.json` (Expected: PASS, 3/3 passed).
  - Verify `git -C /Users/jiangtao/coding/action-driver grep -n "architecture-kit\.\(md\|json\|c4\|likec4\)"` returns empty across tracked/working files (except historical archived `openspec/changes/archive/**` if any).
- [ ] **TEST-4:**
  - Run a Node MCP stdio client verification against `action-driver`'s published snapshot testing `list_modules` (confirming TS + all 7 Go modules + standalone MCP servers), `get_change_context` (TS & Go paths), `search_architecture`, and `lookup_type`, then dispatch an independent read-only `research` subagent review.
