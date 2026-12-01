---
name: safe-change-guard
description: >-
  Universal pre-change workflow: read the target file first, inspect all related
  files and callers, understand the full context before editing or adding any
  code, implement robustly so existing working features never break, and
  self-verify afterwards. Use BEFORE any edit, new file creation, or feature work.
---

# Safe Change Guard — Read Target -> Inspect Related -> Understand Context -> Robust Code -> Self-Verify

Apply this exact discipline before **editing any file**, **adding any new file**, or **building any new feature**. Never guess or code from memory.

## Step 1: Read the Target File First
- **Modifying an existing file:** Read the file and its surrounding functions, state, error handling, and comments before planning any change.
- **Adding a new file or feature:** Inspect the target directory, sibling modules, shared types (`packages/shared-*`), existing helpers, and routing/registration files first so the new file fits cleanly without duplicating or colliding with existing code.

## Step 2: Inspect Everything Related & Trace Connections
Search across `frontend/`, `backend/`, and `packages/` and read every connected piece:
- **Upstream callers & downstream consumers:** Every component, page (`app/**/page.tsx`, `generateMetadata`, JSON-LD, `sitemap.ts`), hook, API route, service, repository, and store that calls or consumes this code.
- **Data & schema contracts:** Request/response shapes, Mongoose `.select()` projections, Zod schemas, visibility flags (`includeInMenu`, `isDeleted`, `showInMenu`, `menuGroup`, `isActive`), and fallback paths.
- **Sibling rules:** Check `.agents/rules/CODING_STANDARDS.md`, `.agents/rules/FILTER_LOGIC_RULE.md`, and `.agents/rules/ROADMAP_RULE.md` when applicable.

## Step 3: Understand Full Context & Breakage Risks (Before Writing Code)
Pause and verify with full context:
1. Why does the existing code work the way it does right now?
2. What existing working behavior could break if this file/API/query/route/cache changes?
3. What new bugs or edge cases (`null` vs `undefined`, offline backend during `next build`, Next.js 2 MB Data Cache limit, race conditions, missing images/data, invalid inputs) could arise?

## Step 4: Write / Add / Modify Robust Code (Old + New Both Work)
Only now implement cleanly using full context:
- Keep existing contracts, defaults, SEO data, visibility filters, and working flows intact.
- Prefer additive, backwards-compatible changes over breaking existing callers.
- Guard edge cases explicitly:
  - Keep dynamic SSR pages dynamic when live backend data is required; never cache empty/failed build-time responses.
  - Normalize `initialData: initialData || undefined` in TanStack Query so `null` never suppresses client fetches.
  - Use RAM TTL cache + `/api/revalidate` invalidation (e.g. `serverCategoryTreeCache.ts`) when a payload exceeds Next.js's 2 MB Data Cache limit.
  - Use exclusion projections (`.select("-heavyField")`) rather than fragile whitelists when downstream menu/visibility flags are needed.
  - Preserve presigned image URLs and `onError` fallback to original URLs in CDN/image helpers.
- Stay tightly scoped and preserve unrelated existing comments.

## Step 5: Self-Verify Everything After Editing
Before marking anything done:
1. Review `git diff` across every modified/added file to confirm zero unintended changes or broken logic.
2. Verify both **previously working flows** and **newly added/edited flows** (happy path + edge/failure cases).
3. Run typecheck (`tsc --noEmit`) and tests covering **both** your new/modified code and related consumers; add regression tests for any bug/edge case you prevented.
4. Report only exact checks run after the final edit and any skipped steps honestly.
