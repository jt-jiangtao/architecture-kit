# Action-Driver Clean-Slate Architecture v2 Migration Design

- **Date:** 2026-12-02
- **Status:** Approved
- **Repositories:** `/Users/jiangtao/coding/architecture-kit` (v2 compiler micro-refinements) & `/Users/jiangtao/coding/action-driver` (consumer migration & cleanup)

## 1. Goal & Scope

Migrate `/Users/jiangtao/coding/action-driver` onto the Clean-Slate Architecture Compiler v2 (`81d2f04`), eliminating all 197 documentation hygiene findings (`165` `*.architecture-kit.*` legacy files, `5` leaf-sprawl checks, `11` changelog-sludge hits, `1` line-budget overflow, and `15` missing public module summaries), wiring the `architecture-docs` gate check into `config/quality/kit-gates.json`, enabling the `architecture-kit` MCP server in `pnpm codex:configure`, and generating the v2 polyglot static HTML/SVG portal and `llms.txt` / `site/agent/modules/*.md` artifacts.

### Workspace Safety Rule
`/Users/jiangtao/coding/action-driver` is on `main` with active uncommitted working-tree modifications in `apps/desktop`, `apps/cli`, `apps/playground`, and `packages/*`.
- Read all source/doc files from the **current working tree** (never `git checkout` / `git reset` / `git stash`), preserving all user in-flight edits.
- Per `action-driver/AGENTS.md` (`main` 上禁止自动 `git commit`), do **not** auto-commit inside `action-driver`; commit only the `architecture-kit` refinements on `architecture-kit`'s `main` branch.

---

## 2. `architecture-kit` Polyglot Refinements

1. **Dual-Manifest Go Modules (`packages/analyzers/src/discover.ts`):**
   - `apps/cli`, `apps/local-runtime`, and `apps/eval-runner` contain both `go.mod` and a script-only `package.json` (`0` `.ts`/`.tsx` source files, `.go` sources present).
   - Update `discoverModules` so any directory with `bucket.hasGoMod` and zero TypeScript source files (`tsSources.length === 0`) is classified as `kind: 'go'` (`manifest: go.mod`), unlocking Go symbol extraction and `go.mod` `require` dependency edges across all 7 Go modules in `action-driver`.
2. **Permitted `ARCHITECTURE.md` Boundaries (`packages/analyzers/src/documents.ts`):**
   - Permit SwiftPM package roots (`allFilesSet.has(posix.join(dir, 'Package.swift'))`, e.g., `mcp-servers/cua/native/macos/ARCHITECTURE.md`).
   - Permit 1st-level Go domain directories under a Go module (`parentMod?.kind === 'go'` or `allFilesSet.has(posix.join(parentDir, 'go.mod'))`) when `.go` files exist anywhere inside that domain subtree (`candidate.startsWith(dir + '/')`, supporting Go `handler/service/model/data` sub-packages like `packages/agent/platform/storage/ARCHITECTURE.md`), as well as `<goDir>/cmd/<bin>/ARCHITECTURE.md` (`allFilesSet.has(posix.join(grandParentDir, 'go.mod'))`).
3. **Governance Doc List Cleanup (`packages/agent-tooling/src/content.ts`):**
   - Remove `'apps/desktop/development-agent.architecture-kit.md'` from `allGovernanceDocuments`.

---

## 3. `action-driver` Document & Registry Migration

### 3.1 `*.architecture-kit.*` Disposition (165 files -> 0)
1. **Rename 5 UI Component Inventory JSON Catalogs (`registry.architecture-kit.json` -> `component-registry.json`):**
   - `packages/ui/registry.architecture-kit.json` -> `packages/ui/component-registry.json`
   - `packages/ui/components/registry.architecture-kit.json` -> `packages/ui/components/component-registry.json`
   - `packages/ui/icons/registry.architecture-kit.json` -> `packages/ui/icons/component-registry.json`
   - `packages/ui/tokens/registry.architecture-kit.json` -> `packages/ui/tokens/component-registry.json`
   - `packages/workbench/ui/registry.architecture-kit.json` -> `packages/workbench/ui/component-registry.json`
   - Update `packages/ui/components/package.json` (`"./catalog": "./component-registry.json"`) and the 4 `scripts/analysis/*.mjs` readers (`audit-codex-foundation-parity.mjs`, `build-codex-component-inventory.mjs`, `product-localization-inventory.mjs`, `sync-codex-component-catalog.mjs`).
2. **Delete 116 Leaf UI/Icon/Eval Boilerplate `*.architecture-kit.md` Files:**
   - `packages/ui/components/src/**/README.architecture-kit.md` (73)
   - `packages/workbench/ui/src/**/README.architecture-kit.md` & `mcp.architecture-kit.md` (36) — distill genuine transcript/composer rendering invariants from `packages/workbench/ui/src/transcript/README.architecture-kit.md` into `packages/workbench/ui/ARCHITECTURE.md` before deletion.
   - `packages/ui/icons/src/*.architecture-kit.md` (4)
   - `packages/workbench/features/src/features/command-keybindings/README.architecture-kit.md` (1)
   - `evals/{cua,onlyoffice-full}/README.architecture-kit.md` (2; preserve any unique operational notes in `README.md` if absent).
3. **Consolidate & Delete 8 Duplicate Legacy Docs (Sibling `ARCHITECTURE.md` Already Exists):**
   - `apps/desktop/development-agent.architecture-kit.md` (covered by `docs/development/codex-development.md` & `apps/desktop/ARCHITECTURE.md`)
   - `packages/workbench/features/README.architecture-kit.md` (273-line `ACT-xxx` receipt log; sibling `packages/workbench/features/ARCHITECTURE.md` already exists)
   - `packages/agent/platform/{apps-modules,contracts-modules,packages-modules,platform,plugins-modules,terminology}.architecture-kit.md` (6 files; verify `GLOSSARY.md` retains canonical terminology and `packages/agent/platform/ARCHITECTURE.md` retains kernel boundary facts, then delete).
4. **Migrate Core Package/Process Docs & Replace Thin Plugin Boilerplate (36 files):**
   - Convert substantive boundary docs into concise `ARCHITECTURE.md` (`<= 150` lines, 0 ticket/changelog sludge):
     - `apps/desktop/src/main/ARCHITECTURE.md` (from `README.architecture-kit.md`)
     - `mcp-servers/cua/ARCHITECTURE.md` (from `README.architecture-kit.md`)
     - `packages/agent/agent-contracts/ARCHITECTURE.md`
     - `packages/communication/app-client/ARCHITECTURE.md`
     - `packages/communication/app-contracts/ARCHITECTURE.md`
     - `packages/plugins/plugin-contracts/ARCHITECTURE.md`
     - `packages/plugins/plugin-manager/ARCHITECTURE.md`
     - `packages/plugins/native-plugin-host-node/ARCHITECTURE.md`
     - `packages/plugins/native-plugin-sdk/ARCHITECTURE.md`
     - `packages/ui/components/ARCHITECTURE.md`
     - `packages/ui/i18n/ARCHITECTURE.md`
     - `packages/ui/icons/ARCHITECTURE.md`
     - `packages/ui/tokens/ARCHITECTURE.md`
     - `packages/workbench/core/ARCHITECTURE.md`
     - `packages/workbench/ui/ARCHITECTURE.md`
   - For the 15 thin `plugins/*/README.architecture-kit.md` files (4–16 lines) and 5 ultra-thin foundation/protocol contract packages (`communication-protocol`, `capability-contracts`, `configuration`, `platform-core`, `telemetry`, `session-view-ui`), delete `README.architecture-kit.md` and populate accurate 1-sentence `description` fields in `package.json` (and `plugin.json` where present).

### 3.2 Leaf `ARCHITECTURE.md` Consolidation, Sludge Removal & Line Budgets
- Merge valid boundary invariants from `apps/web/src/app/ARCHITECTURE.md` into `apps/web/ARCHITECTURE.md` and delete `apps/web/src/app/ARCHITECTURE.md`.
- Merge valid slice invariants from `packages/workbench/features/src/features/conversation/ARCHITECTURE.md` into `packages/workbench/features/ARCHITECTURE.md` and delete `packages/workbench/features/src/features/conversation/ARCHITECTURE.md`.
- Remove `ACT-xxx` / `CHAT-xxx` / `openspec/changes/` / `artifacts/test-reports/` sludge from:
  - `apps/playground/ARCHITECTURE.md`
  - `contracts/app-server/ARCHITECTURE.md`
  - `packages/agent/platform/appserver/ARCHITECTURE.md` (also condense from 220 lines to `<= 180` lines)
  - `packages/agent/platform/execution/ARCHITECTURE.md`
  - `packages/agent/platform/storage/ARCHITECTURE.md`
- Ensure all 15 previously flagged public `packages/*/*` manifests carry concise `description` fields (`public-module-missing-summary` -> `0` warnings).

---

## 4. Governance References, Gate Wiring & MCP Provisioning

1. **Governance & Reference Link Updates:**
   - Update `AGENTS.md`, `docs/governance/coding-rules.md`, `docs/development/codex-development.md`, `docs/development/repository-layout.md`, `docs/architecture/codex-user-operations.md`, `docs/architecture/phase1-codex-parity-boundary.md`, and `scripts/analysis/*` references so zero links point to deleted `*.architecture-kit.*` files; document the v2 pre-edit workflow (`pnpm kit:context <path...>` / MCP `get_change_context` + `ARCHITECTURE.md` + `AGENTS.md`).
   - Run `architecture-kit architecture init-docs --force` to regenerate `docs/architecture/README.md`.
2. **Quality Gate & Package Scripts:**
   - Add `{ "id": "architecture-docs", "title": "Architecture & Agent documentation hygiene", "group": "guards", "required": true, "profiles": ["local", "presubmit", "ci", "release"], "kind": "builtin", "builtin": "architecture-docs" }` to `config/quality/kit-gates.json`.
   - Add `"kit:check": "node scripts/check/check-node.mjs && pnpm exec architecture-kit architecture check --config architecture-kit.config.json"` and `"kit:context": "node scripts/check/check-node.mjs && pnpm exec architecture-kit architecture context --config architecture-kit.config.json"` to `package.json`.
3. **Automatic MCP Provisioning (`pnpm codex:configure`):**
   - Update `scripts/lib/codex-development.mjs`, `config/agent-development/mcp.example.json`, `config/agent-development/codex.config.example.toml`, and `config/agent-development/policy.json` (if tool list is policy-driven) to register `[mcp_servers.architecture-kit]` (Codex) and `mcpServers["architecture-kit"]` (`.mcp.json`) invoking `<REPO_ROOT>/node_modules/.bin/architecture-kit architecture mcp --config <REPO_ROOT>/architecture-kit.config.json`.
   - Run `pnpm codex:configure && pnpm codex:check` in `action-driver`.
