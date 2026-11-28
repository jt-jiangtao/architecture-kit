# Plan: Allow Running Existing Tests in `agent guard hook`

Spec: `docs/superpowers/specs/2026-11-28-allow-running-existing-tests-design.md`
Authorization: Confirmed by user on 2026-11-28 ("1. 默认放开" + "确认，一起处理"). Per active session test-guard rules, no new test files are created; existing repository checks and live stdin hook invocations verify behavior.

## Checklist

- [x] `CODE-1` Update `packages/agent-tooling/src/guard.ts`: allow `Bash` events in `hook` mode, remove unused runner command parser/patterns, and update `blockReason` message to reflect write-only blocking.
- [x] `VERIFY-1` Run `pnpm build`, `pnpm exec tsc --noEmit -p apps/project-panel/tsconfig.ui.json`, `pnpm exec prettier --check packages/agent-tooling/src/guard.ts`, and `pnpm check:boundaries` in `architecture-kit`.
- [x] `VERIFY-2` Exercise `architecture-kit agent guard hook` with stdin payloads:
  1. `Bash` with `pnpm test && vitest run && go test ./...` → exit `0`
  2. `Write` targeting `packages/foo/bar.test.ts` without `ACTION_DRIVER_ALLOW_TESTS=1` → exit `2`
  3. `Write` targeting `packages/foo/bar.test.ts` with `ACTION_DRIVER_ALLOW_TESTS=1` and `vi.mock(...)` → exit `0` + mock warning JSON
  4. `Write` targeting `packages/foo/bar.ts` → exit `0`
