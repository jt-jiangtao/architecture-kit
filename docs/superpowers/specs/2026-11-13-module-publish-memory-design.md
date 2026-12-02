# Module publication memory design

Approved 2026-11-13 as the cross-repository extension of Action-Driver OpenSpec `repair-typecheck-lint-entrypoints`.

## Problem and contract

The original Action-Driver publication failed with heap exhaustion at both the default limit and a one-process 8 GiB override. Facts and annotation collection complete at about 295/145 MiB RSS. Its 71 modules contain 1,049 entry points but no annotated APIs or type pages. The published baseline has 278 documents. Isolation localized a remaining single-module failure to the shared base configuration; the separately approved package projects address that scope.

Keep entry discovery, module order, public export flattening/deduplication, TypeDoc options, configuration/entry/conversion errors, source locations, generated schemas and publication gates unchanged. Existing uncommitted multi-entry changes are inputs to this work and must be preserved.

## Design

Run the existing TypeDoc public-export conversion in one fresh child process per module, sequentially. The parent sends `{ root, config }`, receives the existing serialized declaration list through IPC, and accepts it only after a successful child exit. A missing result, launch failure, nonzero exit or signal aborts the parent operation. Parent cancellation terminates and awaits the active worker; loss of the parent IPC channel terminates the worker. Diagnostic stdout/stderr remain inherited.

No-entry modules retain their existing empty return. Type catalogs with no starting APIs still read and parse configuration, then return an empty map before constructing a TypeScript Program. Nonempty catalogs remain unchanged. Do not bypass TypeDoc conversion for unannotated modules because conversion also performs validations.

The worker owns Program/reflection memory and releases it on exit. This bounds cross-module accumulation, not the memory required by one module. Keep default Node heap settings and measure the actual result.

## Scope and acceptance

Production files: `apps/architecture/src/module-graph.ts`, `module-exports.ts`, `module-exports-worker.ts`, `type-catalog.ts`; current behavior documentation in README. No Kit dependency, CLI, configuration or schema changes.

Build the Kit, compare real module output before/after, exercise actual worker termination/cancellation, run scoped security review, then publish the real Action-Driver working tree with the default heap and compare all published document bodies to sources. Record diagnostics and limits instead of relaxing gates.

User authorization excludes unit tests. The subsequent Action-Driver full typecheck/lint batch was separately approved and is recorded by its encompassing OpenSpec. No unit tests are added, modified or run. No branch switch, commit, archive or push is included. Original OpenSpec full-static acceptance is complete with retained diagnostics; it is not a clean whole-repository result.

## Approved consumer configuration extension

User approved 2026-11-13: add Action-Driver packages/ui/{codex-tokens,components,i18n}/tsconfig.json inheriting ../../../tsconfig.base.json, including **/*.ts, **/*.tsx and **/*.mts, excluding node_modules and dist. These are the only three discovered modules using the compiler-options-only root base as a whole-repository project. That implicit project has 31,335 files and still exhausts the isolated worker; the approved package projects have 5/259/4 roots. Dependencies/types continue to resolve normally; unrelated unreferenced global declarations are intentionally no longer automatic inputs. Preserve necessary globals through actual dependency wiring. Unit tests remain unauthorized; the later approved Action-Driver static batch is tracked in its OpenSpec.
