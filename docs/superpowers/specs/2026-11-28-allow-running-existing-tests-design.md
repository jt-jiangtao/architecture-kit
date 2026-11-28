# Allow Running Existing Tests in `agent guard hook`

## Goal & Scope

Update `architecture-kit agent guard hook` (`packages/agent-tooling/src/guard.ts`) to align with the approved Action-Driver verification policy (2026-11-28):

- **Allowed by default:** Running existing repository test suites via `Bash` (`vitest`, `jest`, `pytest`, `go test`, `playwright test`, `pnpm test`, etc.).
- **Blocked by default (unchanged):** Creating or editing test files (`__tests__/`, `tests/`, `*.test.*`, `*.spec.*`, `*_test.go`, `test_*.py`, `*_test.py`) outside exempted directories unless `ACTION_DRIVER_ALLOW_TESTS=1` is set; `agent guard check` continues to fail (`exit 1`) on uncommitted test file additions/edits without `ACTION_DRIVER_ALLOW_TESTS=1`, and emits mock-abuse warnings when `ACTION_DRIVER_ALLOW_TESTS=1` is set.

## Key Trade-offs

1. `Bash` events in `runTestGuard(..., 'hook')` return `0` immediately instead of matching `TEST_RUNNER_PATTERNS`, removing `TEST_RUNNER_PATTERNS`, `NON_RUNNER_PROGRAMS`, `splitShellSegments`, and `isTestRunnerCommand` dead code.
2. Shell-based writes to test files remain caught deterministically by `architecture-kit agent guard check` (`pnpm check:test-guard` and `lefthook` `pre-commit`), which inspects `git diff HEAD` and untracked files.
3. Error text in `blockReason` is updated to state accurately that running existing tests is allowed while creating/modifying test files requires explicit approval and `ACTION_DRIVER_ALLOW_TESTS=1`.
