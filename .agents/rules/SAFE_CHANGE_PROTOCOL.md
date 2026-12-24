# Safe Change, Full-Context Understanding & Self-Verification Rule (MANDATORY)

> **CRITICAL:** Never write, add, or edit code blindly. Before modifying an existing file, adding a new file, or building anything new, follow this exact sequence so nothing already working breaks and every change is robust.

## Phase 1: Read First -> Inspect Related -> Understand Full Context (BEFORE ANY EDIT/ADD)
1. **Read the Target File First:** Before editing any file, read its relevant code, surrounding logic, and constraints completely. If adding a new file, inspect the folder, sibling files, types, and existing exports first.
2. **Inspect All Related Files & Callers:** Search across `frontend/`, `backend/`, and `packages/` and read connected callers, consumers, hooks, API endpoints, DB queries/models, validators, middleware, and SSR/SEO usage.
3. **Understand the Complete Context Before Coding:**
   - Understand *why* the existing code is written the way it is and what relies on it.
   - Check what existing working behavior could break (`null`/empty states, build vs runtime, caching, visibility flags, API/type contracts) and what new bugs/conflicts could be introduced.

## Phase 2: Implement Robust Code Based on Full Context
- Only after understanding the target file + all related context, write/add/modify code so **both** existing working features and the new/updated logic work cleanly and reliably together.
- **Think Ahead & Solve End-to-End (No Half-Fixes):**
  - **Audit all sibling paths in one pass:** Whenever fixing or adding logic for one flow, status, endpoint, tab, card, or handler, immediately inspect and update every sibling path sharing the same contract or behavior so the entire feature stays consistent.
  - **Trace both writers and readers:** Never add a query, filter, calculation, or UI display without verifying every upstream writer (APIs, webhooks, sync/cron jobs, migrations, forms) actually stores accurate, normalized data for both new and historical records.
  - **Never defer known bugs as "caveats":** If you spot a gap, mismatch, race condition, or missing guard while working, fix it immediately in the same pass instead of shipping a partial solution and calling it out as a limitation.
  - **Cover real-world edge cases upfront:**
    - Data & legacy states: `null`/`undefined`/empty collections, missing or backfilled fields, stale/drifting timestamps, duplicate or out-of-order events, idempotency, and partial failures.
    - Logic & boundaries: timezones (IST `Asia/Kolkata` where business dates apply), numeric/pagination/validation boundaries, reversed or invalid inputs, fallback leaks, and strict parity between summary counts and underlying lists.
    - Concurrency, caching & state: cache key scoping and invalidation, race conditions, stale client/server state, error rollback, and timeouts/retries.
    - Contracts & security: shared TypeScript types, Zod validation, auth/role guards, error handling with proper `AppError` subclasses, and backwards compatibility for existing callers.
- Keep edits tightly scoped; never alter or break unrelated working behavior.
- Reuse existing helpers, services, validators, and UI components instead of rewriting or duplicating them.
- Handle edge cases, timeouts, errors, and fallbacks explicitly.

## Phase 3: Mandatory Self-Verification After Every Change
1. **Review Your Changes:** Inspect your diff and re-read changed code to confirm zero regressions or unintended edits.
2. **Trace Old + New Flows:** Verify mentally and via tests that previously working features still behave identically AND the new/updated path handles edge cases properly.
3. **Run Checks:** Run TypeScript/lint (`tsc --noEmit`) and unit/integration tests covering both the edited code and its related consumers before reporting done.

*(For multi-file edits, routes, APIs, DB queries, caching, or performance/UI refactors, also activate `.agents/skills/safe-change-guard/SKILL.md`.)*
