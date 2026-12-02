# Module Publication Memory Implementation Plan

> **For agentic workers:** Use executing-plans for inline implementation by the main agent. Independent read-only final review only.

**Goal:** Restore real module publication without retaining TypeDoc memory between modules or constructing empty type catalogs.

**Architecture:** Sequential child processes own complete TypeDoc conversions; the coordinator accepts serialized declarations only after exit 0. Empty catalog starts preserve configuration reading and parsing before returning.

**Tech Stack:** Node 24.20.0, TypeScript 5.9.3, TypeDoc 0.28.20, existing ESM build.

**Spec:** ../specs/2026-11-13-module-publish-memory-design.md

## Global constraints

- Work on current main; preserve pre-existing multi-entry changes and all unrelated dirty files.
- No unit tests. CODE → VERIFY → TEST stages use real entry execution in TEST; this is an explicit user override of generic TDD defaults. Action-Driver full static scans require their own batch authorization.
- No commits, branch changes, dependency/CLI/schema changes or heap increases. Consumer configuration edits are limited to the three separately approved package projects.
- Evidence lives in Action-Driver artifacts/test-reports/typecheck-lint-repair; temporary scripts in its ignored workbench.

## Review focus

Retain diagnostics and multi-entry order; reject worker exit without result; clean up on parent/child cancellation; retain configuration errors for empty catalogs; do not claim a full scan or real annotated API coverage from empty results.

## Task 1: Isolate module conversions

Files: modify module-graph.ts; add module-exports.ts and module-exports-worker.ts in apps/architecture/src/.

Interface: `publicExports(root: string, config: Pick<ArchitectureModule, "entry" | "tsconfig"> & { entries?: string[] }): Promise<JSONOutput.DeclarationReflection[]>`. IPC sends the two arguments as one object and returns `{ exports }`. No-entry lists return before launch.

- [x] CODE-1 Capture current real-module output and existing dirty source hashes. Move the exact bootstrap/convert/serializer/flatten/dedupe body into the worker; module-graph imports the coordinator. Parent forks the built sibling URL with argument arrays and a separate IPC channel, one worker at a time. Clear inherited execArgv so a caller's --input-type does not break file execution. Record errors; resolve only after result plus exit 0. Signal handling kills and awaits the active worker, removes handlers, and rejects. Worker exits on parent disconnect.
- [x] VERIFY-1 Run `pnpm build` (expected exit 0), inspect this change's diff against the captured pre-change files, and run Semgrep on changed process boundaries (expected zero findings/errors).
- [x] TEST-1 Invoke the real moduleGraph entry for selected current Action-Driver modules before/after; compare graph/API/source results and diagnostics. Kill an actual worker and cancel an actual parent; expected nonzero exits, no next module/success publication, no surviving worker. These are real process/consumer checks, not unit-test files.

## Task 2: Avoid empty type Programs and publish

Files: modify apps/architecture/src/type-catalog.ts and README.md.

Interface: existing packageTypes/typeCatalog signatures and return types unchanged. Add the empty-start return after current configuration parsing and before createProgram; no other behavior change.

- [x] CODE-2 Add the guarded return and document process/resource ownership and error behavior in README.
- [x] VERIFY-2 Rebuild only if changed since VERIFY-1; inspect all final diffs and obtain independent read-only review. Resolve material findings and repeat only affected checks. Confirm original dirty changes remain.
- [x] CODE-2a Add the three approved consumer tsconfig.json files with inherited base options and package-local TS roots (5/259/4 files in the read-only preview); check all real discovered entries remain in each parsed project and review imports/global declarations.
- [x] TEST-2 Invoke the actual architecture generate CLI used by watch against the current Action-Driver working tree, default heap, with full logs and exit status. Expected successful publication with 71 modules and 278 documents; compare every published body to its source and record worker/coordinator memory. If an individual module still OOMs, retain evidence and diagnose that failure without disabling validation or inflating the heap.
- [x] CODE-3 Update this checklist, the original OpenSpec tasks/evidence and Linear. The encompassing OpenSpec owns the separately authorized full-static acceptance and final goal closure.

## Pre-flight and execution ledger

Pre-flight: Task 2 consumes Task 1's unchanged moduleGraph output; JSONOutput types come from installed TypeDoc. No contract mismatch. Reviewed scope, commands, cancellation/IPC failure paths, and user validation limits before implementation.

Ruling: generic skill requests for new unit tests, per-task commits, worktrees or renewed plan confirmation do not apply; explicit user authorization and repository rules control. Real-entry verification cannot establish all unexercised configurations; report that limitation.

2026-11-13: build passed; first scoped Semgrep scanned four files with zero findings/errors. The original three-module call OOMed; isolation localized the remaining failure to codex-tokens using the root base config. Two other real modules (platform-core/icons) now match old graph/source/diagnostic output exactly; coordinator RSS 437104 → 212896 KiB. Read-only review found SIGTERM suppression in watch; after worker cleanup, default signal termination is restored when the caller had no prior handler. Verify through the real watch entry. Approved consumer configuration extension is now part of CODE-2a; no new test files.

Completion evidence: final production build exit 0; four-file Semgrep plus the changed coordinator rescan have zero findings/errors. Actual worker termination yields parent exit 1; actual watchWorkspace + publicExports SIGTERM yields -15 with no worker left. The original full CLI watcher did not reach a worker within the observation window and is not claimed as signal coverage. Two real-module outputs/source snapshots/diagnostics match; sampled process-lifetime maxRSS for two workers is 307008/329264 KiB and coordinator 203376 KiB.

The three consumer projects include all 1/154/3 public entries with 5/259/4 roots and no configuration errors. Publication first cleared conversion but rejected a relative link to a document outside its registered directory. After correcting that source reference, default-heap publication exited 0: fde27878-1f18-42ef-b165-d4d43cdb1c2a/001-generate, 71 modules, 278 documents, all bodies equal current sources, zero annotated APIs/type pages, 13 retained icon-entry warnings. Source references and package config responsibilities are documented. Original packages/config files match captured hashes; existing multi-entry modifications remain.

This Kit extension is complete. The encompassing Action-Driver OpenSpec has 10/10 tasks complete. After the user explicitly authorized the batch, pnpm typecheck exited 1 with 1,989 diagnostics in unchanged local-runtime tests/fixtures; pnpm lint completed the full visual scan under the default heap in 47.844 seconds and exited 1 for 141,460 candidates. The lazy declaration check exits 0. This meets the scoped toolchain acceptance, not a clean whole-repository result. Linear progress is synchronized. No unit tests, commit, archive or push. Evidence: Action-Driver artifacts/test-reports/typecheck-lint-repair/{kit-publish,kit-published-body-check,kit-worker-lifecycle,kit-module-comparison,kit-consumer-configs,kit-resource-metrics}.json.
