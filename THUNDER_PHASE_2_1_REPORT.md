# Thunder Phase 2.1 — Quick Productivity Features Report

**Date:** 2026-12-30  
**Scope:** Implementation of the 6 Phase 2.1 Quick Productivity Features based on `THUNDER_PHASE_2_FEATURE_AUDIT.md`, reusing existing services, components, and database architecture.

---

## 1. Features Implemented

1. **Pin Campaign**
   - Added a `⋯` action menu (`CampaignCardMenu`) on both Campaign cards and Campaign table rows with **Pin campaign / Unpin campaign**.
   - Displays a small `#FB923C` pin icon (`PinBadgeIcon`) next to pinned campaigns in both card and table views.
   - Sorts pinned campaigns first within their existing status groups without changing campaign `status`.
   - Persists pin preferences per `user_id` + `workspace_id` in `thunder.user_pinned_campaigns_thunder`.

2. **Duplicate Campaign**
   - Added **Duplicate campaign** inside `CampaignCardMenu` and a **Duplicate** button in the Campaign detail header (`/campaigns/[id]`).
   - Opens `DuplicateCampaignDialog` allowing the user to set a new campaign name, start date, end date, and an optional **Copy influencer assignments** checkbox.
   - Reuses `createCampaign()` (preserving validation and initial report creation), copies `brand_id`, `objective`, `brief`, `deliverables`, `target_profile`, `card_color`, and `poc_id`, sets status to `planning`, and optionally copies assigned `influencer_id`s to the first stage (`Shortlisted`) via `addInfluencersToCampaign()`.
   - Never copies Reels, performance metrics, payments, invoices, completed deliverables, or client report links.

3. **Favourite Influencers**
   - Added `FavouriteButton` (heart icon) on `CreatorCard`, `ResultsTable` list rows, and `/influencers/[id]`.
   - Added a **Favourites** filter pill on `/influencers` (`?favourites=1`) and a **Favourites only** checkbox on `/campaigns/[id]/add` (when selecting influencers for a campaign).
   - Persists favourites per `user_id` + `workspace_id` in `thunder.user_favourite_influencers_thunder` without modifying `influencers_thunder`.

4. **Recently Viewed**
   - Tracks views of `/campaigns/[id]`, `/influencers/[id]`, and `/brands/[id]` via `recordRecentView()` (upsert on `(workspace_id, user_id, entity_type, entity_id)` to prevent duplicates).
   - Displays up to 8 recent records inside the global search dropdown (`DashboardGreeting` and `Ctrl/Cmd + K` search modal) when focused before typing a query, with a **Clear history** action.
   - Excludes soft-deleted (`deleted_at is not null`) or inaccessible records and isolates history by `user_id` + `workspace_id`.

5. **Quick Copy**
   - Added reusable `CopyButton` with hover tooltip and minimal `"Copied"` confirmation (never opens external websites).
   - Added copy actions for Instagram `@username`s, Instagram profile URLs, and Reel links across `CreatorCard`, `ResultsTable`, `/influencers/[id]`, and `/reels` (cards & list rows).

6. **Keyboard Shortcuts**
   - Added global `KeyboardShortcuts` component in `AppShellFrame`:
     - `Ctrl/Cmd + K`: Focuses `#global-search-input` on `/dashboard` or opens the global Quick Search modal on any other page.
     - `Esc`: Closes the active search or shortcuts modal.
     - `?`: Opens the Keyboard Shortcuts reference modal (ignored when typing inside `input`, `textarea`, `select`, or `contentEditable` elements).

---

## 2. Existing Code Reused
- `createCampaign`, `addInfluencersToCampaign` (`src/lib/services/campaigns.ts`)
- `requireWorkspace`, `requireWorkspaceForApi`, `requireWorkspaceRole` (`src/lib/auth.ts`)
- `ServiceError`, `fromDb` (`src/lib/services/errors.ts`)
- `apiErrorResponse` (`src/lib/import/api-response.ts`)
- Existing `/api/dashboard/search` endpoint (`src/app/api/dashboard/search/route.ts`)
- Existing UI tokens (`btnPrimary`, `btnSecondary`, `inputCls`, `#FB923C`, `#F9FBFA`)

---

## 3. Modified & Added Files

### Added
- `supabase/migrations/20261230000041_phase2_1_productivity.sql`
- `src/lib/services/productivity.ts`
- `src/app/api/recent-views/route.ts`
- `src/app/(app)/campaigns/campaign-card-menu.tsx`
- `src/app/(app)/influencers/favourite-button.tsx`
- `src/components/ui/copy-button.tsx`
- `src/components/keyboard-shortcuts.tsx`
- `tests/phase2-1-productivity.test.ts`

### Modified
- `src/lib/services/campaigns.ts` (`duplicateCampaign`)
- `src/app/(app)/campaigns/actions.ts` (`togglePinCampaignAction`, `duplicateCampaignAction`)
- `src/app/(app)/campaigns/campaign-cards.tsx`, `campaign-table.tsx`, `campaigns-browser.tsx`, `page.tsx`, `[id]/page.tsx`
- `src/app/(app)/influencers/actions.ts` (`toggleFavouriteInfluencerAction`)
- `src/app/(app)/influencers/creator-card.tsx`, `results-table.tsx`, `page.tsx`, `[id]/page.tsx`
- `src/app/(app)/campaigns/[id]/add/page.tsx`
- `src/app/(app)/brands/[id]/page.tsx`
- `src/app/(app)/reels/reels-client.tsx`
- `src/app/(app)/dashboard/dashboard-greeting.tsx`
- `src/app/(app)/app-shell-frame.tsx`

---

## 4. Database Changes & Migration Requirements
- New forward-only migration: `supabase/migrations/20261230000041_phase2_1_productivity.sql` creating:
  - `thunder.user_pinned_campaigns_thunder`
  - `thunder.user_favourite_influencers_thunder`
  - `thunder.user_recent_views_thunder`
- All 3 tables enforce `unique` constraints (no duplicate preferences), composite workspace foreign keys where applicable, and RLS policies restricted to `auth.uid() = user_id AND thunder_private.is_member(workspace_id)`.
- **Action required:** Apply `supabase/migrations/20261230000041_phase2_1_productivity.sql` in the Supabase SQL Editor. Until applied, `productivity.ts` degrades gracefully (returning empty lists/no-oping recent views).

---

## 5. Verification & Test Results

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **Passed** (0 errors) |
| ESLint | `npm run lint` | **Passed** (0 errors, 6 pre-existing warnings) |
| Vitest Suite | `npx vitest run` | **Passed** — **40 test files, 250 tests passed** (includes 5 new test suites in `tests/phase2-1-productivity.test.ts`) |
| Production Build | `npm run build` | **Passed** (exit code 0, all 72 routes compiled) |

### Known Limitations
- **Favourites pagination in `/influencers`:** Currently filters the current `searchInfluencers` page (`PAGE_SIZE = 50`) by `favouriteSet` rather than pushing `favouriteIds` into the Postgres `search_influencers_thunder` RPC, so a workspace with >50 influencers may see fewer than 50 favourites per page when `?favourites=1` is active.
- **Live browser & DB testing:** Automated tests used mocked DB clients; live UI interactions (`Ctrl/Cmd+K`, clipboard copy, modal flows) and live Supabase execution of `20261230000041_phase2_1_productivity.sql` require manual verification after applying the migration.
