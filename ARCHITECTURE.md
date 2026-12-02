# Architecture Kit

Architecture Kit is a deterministic, code-native architecture compiler and repository governance toolkit for polyglot (TypeScript + Go) monorepos and coding agents.

## Purpose & Boundary

- **Owns:** Workspace fact normalization, polyglot (TS/Go) architecture knowledge compilation, mechanical `ARCHITECTURE.md` / `AGENTS.md` linting, zero-bundler HTML5/SVG architecture portals, pre-edit agent change-context queries (CLI & MCP), dead-code cleanup auditing, unified quality gates, and optimization baseline comparisons.
- **Does Not Own:** Consumer runtime execution, LLM-generated summaries, online SaaS hosting, or historical specification archives (Git history is the sole historical record).

## Core Concepts & Data Flow

1. **Repository Facts & Standard Docs:** Analyzers scan `pnpm-workspace.yaml`, `package.json`, `go.mod`, `plugin.json`, TypeScript AST/exports, Go exported declarations, `ARCHITECTURE.md`, `AGENTS.md`, `docs/adr/*.md`, and `kit-gates.json` / `layers.mjs` without spawning bundler or TypeDoc child processes.
2. **Normalized IR (`@architecture-kit/core-ir`):** Facts compile into immutable, schema-validated `FactSnapshot`, `ArchitectureGraph` (v2), `ArchitectureCheckResult`, `ChangeContextResult`, `CleanupResult`, `GateResult`, and `OptimizeResult`.
3. **Renderers & Agent Interfaces (`@architecture-kit/renderers`, `@architecture-kit/mcp-server`):** Pure renderers consume IR to emit static HTML5 + inline clickable SVG dependency diagrams, `llms.txt`, per-module `agent/modules/<id>.md` cards, SARIF 2.1.0, CLI `architecture context`, and read-only stdio MCP tools.

## Code Map

- [packages/core-ir](packages/core-ir/src/index.ts): Level 0 pure Zod v4 schemas and normalizers (zero `node:*` imports).
- [packages/presets](packages/presets/package.json): Level 0 shared ESLint, Prettier, Ruff, and TSConfig presets.
- [packages/ports](packages/ports/src/index.ts): Level 1 hexagonal ports, `ProfilePlugin` SPI, and `DI_TOKENS`.
- [packages/runtime](packages/runtime/src/index.ts) & [packages/config](packages/config/src/index.ts): Level 2 safe path confinement, process execution, round pointers, and Zod configuration loaders.
- [packages/analyzers](packages/analyzers/src/index.ts): Level 3 polyglot discovery, TS/Go export & type analyzers, rule binder, doc linter, redundant-code audit, and builtin gate checks.
- [packages/renderers](packages/renderers/src/index.ts): Level 3 parser-free HTML5/SVG portal, Markdown, `llms.txt`, agent cards, and SARIF renderers.
- [packages/flow-architecture](packages/flow-architecture/src/index.ts), [packages/flow-cleanup](packages/flow-cleanup/src/index.ts), [packages/flow-gate](packages/flow-gate/src/index.ts), [packages/flow-optimize](packages/flow-optimize/src/index.ts): Level 3 pure orchestrators.
- [packages/agent-tooling](packages/agent-tooling/src/index.ts): Level 3 Codex/Claude guardrails, secret scan, link checks, and workflow garden.
- [packages/profile-action-driver](packages/profile-action-driver/src/index.ts), [apps/mcp-server](apps/mcp-server/src/index.ts), [apps/dev-server](apps/dev-server/src/index.ts): Level 4 profile plugin, stdio MCP server, and live-reload preview server.
- [apps/cli](apps/cli/src/main.ts) & [apps/project-panel](apps/project-panel/README.md): Level 5 InversifyJS CLI composition root and standalone execution panel.

## Key Invariants

- **Strict 5-Level Acyclic DAG:** Enforced by [boundaries.test.mjs](tests/boundaries.test.mjs) and [dependency-cruiser.config.cjs](dependency-cruiser.config.cjs); lower levels never import higher levels, and Level 3 packages never import sibling Level 3 packages.
- **Deterministic & Side-Effect Free Outputs:** All arrays sort by code-point (`compareStrings`), paths stay POSIX repo-relative, and outputs never embed wall-clock timestamps or host-absolute paths.
- **Three-Artifact Documentation Discipline:** Repositories maintain only `AGENTS.md` (`<= 120` lines in subdirectories), `ARCHITECTURE.md` (`<= 200` lines at module/subsystem boundaries, zero ticket receipts), and standard TSDoc/Go Doc + `docs/adr/*.md`, mechanically gated by `architecture check`.
