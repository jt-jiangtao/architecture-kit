# Multi-entry discovery implementation plan

Spec: ../specs/2026-11-06-multi-entry-discovery-design.md

Approved cross-repository compatibility repair; main agent executes inline on existing main. No commits, branch changes, full-suite runs, generated target barrels, or edits to target manifests. Repository CODE → VERIFY → TEST overrides the skill's default test-first and commit steps.

## Task 1: Preserve all package entry roots
- [x] CODE-1: Extend `ScanEntry` in packages/config/src/index.ts with optional entries. Update packages/config/src/discover.ts to resolve all export targets (conditional/subpath/wildcard plus compiler mapping), exclude declaration-only roots, sort/deduplicate, fallback to package sources only when exports is absent, and find nearest package/ancestor tsconfig.json or tsconfig.base.json. Keep entry as first sorted root and input validation for every root/config.
- [x] VERIFY-1: Inspect diff and build/typecheck. Expected no TypeScript errors; invalid declared exports must still throw. Preserve opt-in ownership and source realpath checks.
- [x] TEST-1: Add tests/multi-entry-discovery.test.mjs alongside tests/named-module-inputs.test.mjs with multi-root/wildcard/app/config/invalid-target fixtures. Run `node --test tests/named-module-inputs.test.mjs`; expect all pass.

## Task 2: Consume roots without losing APIs/types
Depends on Task 1's optional entries, defaulting to [entry].
- [x] CODE-2: Update apps/architecture/src/module-graph.ts TypeDoc roots and source capture; flatten entry module containers and deduplicate re-exported declarations. Update apps/architecture/src/type-catalog.ts to search exports from all roots and match by name plus declaration location. Preserve legacy configuration behavior.
- [x] VERIFY-2: Inspect diff and typecheck, run Semgrep for path-handling changes. Expected no new diagnostics; no path-validation bypass or source writes.
- [x] TEST-2: Add scoped integration coverage for secondary-root APIs/types and repeated exports; run existing related tests and real Action-Driver discovery. Capture failures honestly; discovery alone does not prove all downstream architecture generation or UI parity.

Self-review: contract remains backward compatible for single roots and explicit scan; no duplicate package records; both public API and type consumers included. Test scope targets discovery and source graph, not full suite. Wildcards resolve only known package sources/output mappings. App fallback and ancestor config are necessary for the observed Action-Driver manifests. Public name collisions require explicit error rather than silent overwrite.

## Execution evidence
- Pre-flight: Tasks 1/2 share optional entries; both readers retain [entry] fallback. No conflicting interface.
- Ripwire: discoverModules reaches loadConfig, CLI/watch consumers; limited index coverage means targeted consumer tests remain required.

- Validated discovery: 72 packages / 958 source roots, including UI components 106 roots and codex-tokens 0 roots. Input realpaths and shared base config existence validated; evidence in Action-Driver artifacts/test-reports/codex-source-rebuild/scanner-discovery-validated.json.
- Build passed; 9 focused discovery/annotation/type tests passed. Final Semgrep: 0 findings, 0 errors. Independent read-only review identified wildcard override/null masking and a non-matching symlink fixture; both corrected and covered in the final passing tests.
- Formal generate reaches existing commit-input gate at apps/desktop/package.json, run 13282a6d-97fd-41e0-8016-7297665648e4 / 001-generate. No automatic commit or gate bypass. Full architecture generation remains incomplete.
- config show has a separate stale registered test path (runtime-storage/tests/rollout/request-event-cache.test.ts); not repaired in this scanner scope.

- Review ruling: collect source roots across all export condition branches, preserving existing conditional-union behavior; this is a static architecture inventory, not a runtime condition selector. Exact keys and more-specific patterns still mask broad patterns. No deferred review findings remain.
