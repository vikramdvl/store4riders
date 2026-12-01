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
- Keep edits tightly scoped; never alter or break unrelated working behavior.
- Reuse existing helpers, services, validators, and UI components instead of rewriting or duplicating them.
- Handle edge cases, timeouts, errors, and fallbacks explicitly.

## Phase 3: Mandatory Self-Verification After Every Change
1. **Review Your Changes:** Inspect your diff and re-read changed code to confirm zero regressions or unintended edits.
2. **Trace Old + New Flows:** Verify mentally and via tests that previously working features still behave identically AND the new/updated path handles edge cases properly.
3. **Run Checks:** Run TypeScript/lint (`tsc --noEmit`) and unit/integration tests covering both the edited code and its related consumers before reporting done.

*(For multi-file edits, routes, APIs, DB queries, caching, or performance/UI refactors, also activate `.agents/skills/safe-change-guard/SKILL.md`.)*
