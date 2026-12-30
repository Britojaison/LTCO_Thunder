# Thunder SaaS — Phase 1 Security & Stability Implementation Report

**Date:** 2026-12-30  
**Scope:** Phase 1 fixes based on `THUNDER_PROJECT_AUDIT.md`, verified against the codebase and validated via `tsc --noEmit`, `eslint`, `vitest run`, and `next build`.  
**Deployment / DB Safety:** No production migrations were applied automatically, and no commits were pushed or deployed.

---

## 1. Workspace Security & RBAC

- **Original Problem:** `workspace_members_thunder.role` (`owner | admin | member | viewer`) was not enforced in Postgres RLS, `wm_update_self` allowed any member to update their own `role` to `owner`, `wm_delete` allowed non-owners to remove owners or the last owner, and several app routes/actions lacked fail-closed role checks.
- **Confirmed Root Cause:**
  - `supabase/migrations/20261118000001_foundation.sql` defined `wm_update_self`, `wm_delete`, `ws_update`, and `wi_all` using only `is_member(...)`.
  - `src/lib/auth.ts` had no centralized `requireWorkspaceRole` guard.
  - `src/app/(app)/settings/actions.ts`, `src/lib/services/team.ts`, `src/app/(app)/campaigns/[id]/deals/export/route.ts`, and `src/app/api/mobile/bot/route.ts` did not enforce workspace roles.
- **Solution Implemented:**
  - Created forward-only migration `supabase/migrations/20261230000040_phase1_rbac_and_schema_repairs.sql` adding `thunder_private.member_role()`, `thunder_private.has_role()`, triggers `guard_workspace_member_role` (blocks self-role escalation and non-owner role changes) and `guard_last_workspace_owner` (blocks removing the last owner), and tightened RLS policies across `workspaces_thunder`, `workspace_members_thunder`, `workspace_invites_thunder`, core business tables, CRUD tables, and `mobile_bot_conversations_thunder` (blocking `viewer` from writes).
  - Added `WorkspaceRole`, `WORKSPACE_WRITE_ROLES`, `WORKSPACE_ADMIN_ROLES`, `getWorkspaceMemberRole()`, and `requireWorkspaceRole()` (fail-closed) in `src/lib/auth.ts`.
  - Enforced `WORKSPACE_ADMIN_ROLES` on `inviteAction`, `revokeInviteAction`, `removeMemberAction`, and `brandingAction` in `src/app/(app)/settings/actions.ts`, and owner/admin + last-owner checks in `removeMember()` (`src/lib/services/team.ts`).
  - Enforced `WORKSPACE_WRITE_ROLES` on `GET /campaigns/[id]/deals/export` (`src/app/(app)/campaigns/[id]/deals/export/route.ts`) and `POST /api/mobile/bot` (`src/app/api/mobile/bot/route.ts`, which now also validates optional `workspaceId` in the request body against `workspaces`).
- **Modified File Paths:**
  - `supabase/migrations/20261230000040_phase1_rbac_and_schema_repairs.sql`
  - `src/lib/auth.ts`
  - `src/lib/services/team.ts`
  - `src/app/(app)/settings/actions.ts`
  - `src/app/(app)/campaigns/[id]/deals/export/route.ts`
  - `src/app/api/mobile/bot/route.ts`
- **Required Database Migrations:** Apply `supabase/migrations/20261230000040_phase1_rbac_and_schema_repairs.sql` to Supabase.
- **Test Results:** Covered by new tests in `tests/phase1-security-stability.test.ts` (`getWorkspaceMemberRole` fail-closed, `requireWorkspaceRole` blocking `viewer`/`member`, `removeMember` blocking `admin` from removing `owner`).
- **Remaining Limitations:** Additional desktop Server Actions (e.g., `campaigns/actions.ts`, `influencers/actions.ts`, `brands/actions.ts`) rely on the tightened DB RLS (`has_role`) until individual Server Action UI guards are added in a follow-up pass.

---

## 2. Password Reset & OTP Security

- **Original Problem:** `POST /api/auth/forgot-password/reset` accepted `{ email, otp, newPassword }` without incrementing `attempts` on failed OTP checks, did not atomically claim the OTP before updating the password, lacked IP-based rate limiting, and `resetSecret()` fell back to a hardcoded string even in production if env vars were missing.
- **Confirmed Root Cause:** Verified in `src/app/api/auth/forgot-password/reset/route.ts`, `send-otp/route.ts`, `verify-otp/route.ts`, and `src/lib/auth/password-reset.ts`.
- **Solution Implemented:**
  - Added `extractClientIp()` and `checkOtpIpRateLimit()` in `src/lib/auth/password-reset.ts` and enforced IP rate limiting on `send-otp`, `verify-otp`, and `reset` routes.
  - Updated `resetSecret()` to throw in `production` if neither `PASSWORD_RESET_SECRET` nor `SUPABASE_SERVICE_ROLE_KEY` is configured.
  - Updated `reset/route.ts` to increment `attempts` atomically (`attempts = currentAttempts + 1`, locking `used = true` at `OTP_MAX_ATTEMPTS`) on failed OTP checks, and to atomically claim `used = true` (`where id = otpId and used = false`) **before** calling `admin.auth.admin.updateUserById(...)`, preventing OTP replay and concurrent abuse.
- **Modified File Paths:**
  - `src/lib/auth/password-reset.ts`
  - `src/app/api/auth/forgot-password/send-otp/route.ts`
  - `src/app/api/auth/forgot-password/verify-otp/route.ts`
  - `src/app/api/auth/forgot-password/reset/route.ts`
- **Required Database Migrations:** None (uses existing `thunder.password_reset_otps`).
- **Test Results:** Verified in `tests/password-reset.test.ts` (4 tests) and `tests/phase1-security-stability.test.ts` (IP rate limit + `reset/route.ts` attempt increment and lock at 5).
- **Remaining Limitations:** `checkOtpIpRateLimit` is in-memory per serverless isolate (while the 60s per-email cooldown and `OTP_MAX_ATTEMPTS` are persisted in Postgres).

---

## 3. Supabase Migration Corrections

- **Original Problem:** Migrations `20261215000025`, `20261215000026`, and `20261224000036` referenced `public.*` tables even though `20261215000024_move_to_thunder_schema.sql` moved all `*_thunder` tables into the `thunder` schema.
- **Confirmed Root Cause:** Verified in the three migration files.
- **Solution Implemented:**
  - Updated `public.` → `thunder.` in `20261215000025_import_job_campaign_snapshot.sql`, `20261215000026_user_login_history.sql`, and `20261224000036_deal_email_status.sql` for clean database replays.
  - Included idempotent `ADD COLUMN IF NOT EXISTS` / constraint checks for all three in `supabase/migrations/20261230000040_phase1_rbac_and_schema_repairs.sql` so already-deployed databases are safely repaired forward-only.
- **Modified File Paths:**
  - `supabase/migrations/20261215000025_import_job_campaign_snapshot.sql`
  - `supabase/migrations/20261215000026_user_login_history.sql`
  - `supabase/migrations/20261224000036_deal_email_status.sql`
  - `supabase/migrations/20261230000040_phase1_rbac_and_schema_repairs.sql`
- **Remaining Limitations:** Live Supabase migration execution was not run in this environment; verify against staging/production before applying.

---

## 4. Campaign Closure & Adaptive Reel Sync

- **Original Problem:** `setCampaignStatus` in `src/lib/services/campaigns.ts` updated `campaigns_thunder.status` without invoking `handleCampaignClosureSync` or `handleCampaignReopenSync`.
- **Confirmed Root Cause:** `updateCampaign` had inline lifecycle sync logic, while `setCampaignStatus` only ran `.update({ status })`.
- **Solution Implemented:** Extracted `syncCampaignLifecycleTransition(db, workspaceId, id, prevStatus, nextStatus)` in `src/lib/services/campaigns.ts` and invoked it from both `updateCampaign` and `setCampaignStatus`.
- **Modified File Paths:** `src/lib/services/campaigns.ts`
- **Test Results:** Verified in `tests/phase1-security-stability.test.ts` (closing `live` → `completed` calls `handleCampaignClosureSync`; reopening `completed` → `live` calls `handleCampaignReopenSync`) and `tests/adaptive-reels-sync.test.ts` (9 tests).

---

## 5. Dashboard Search Fix

- **Original Problem:** Global search (`GET /api/dashboard/search`) silently returned empty brand and report results.
- **Confirmed Root Cause:** `src/app/api/dashboard/search/route.ts` queried `brands_thunder.industry` (actual column: `category`) and `campaign_reports_thunder` (actual table: `reports_thunder` with `deleted_at`).
- **Solution Implemented:** Updated `brands_thunder` query/response to use `category`, and updated `campaign_reports_thunder` → `reports_thunder` with `.is("deleted_at", null)`.
- **Modified File Paths:** `src/app/api/dashboard/search/route.ts`
- **Test Results:** Verified in `tests/phase1-security-stability.test.ts` and `tests/dashboard.test.ts` (3 tests).

---

## 6. Consolidations & Legacy Code Cleanup

- **Thunder Bot Consolidation:** Replaced the duplicate `ThunderBotShell` server page in `src/app/bot/page.tsx` with a clean redirect to the canonical `/mobile/bot` route (preserving `?install=1`), maintaining backward compatibility for `/bot` links while keeping `/mobile/bot` as the single Bot implementation.
- **Legacy Code Cleanup:** Deleted verified-unused `src/app/(app)/dashboard/dashboard-financial-overview.tsx` (0 imports across `src/` and `tests/`).
- **Smart Finder & Reporting Inspection:** Confirmed that `smart-finder.ts` (`scoreDiscoveredInfluencer`) is actively shared by `discovery-jobs.ts` and `tests/smart-finder.test.ts`, `creator-discovery.ts` is actively used by `/api/influencers/discover` and `tests/niche-search.test.ts`, and `reports.ts` / `brand-reports.ts` already share `Metrics` from `metrics.ts` and `report_deals_thunder` / `report_post_metrics_thunder` views—left intact to avoid breaking active routes or tests.

---

## 7. Overall Verification Status

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **Passed** (0 errors) |
| ESLint | `npm run lint` | **Passed** (0 errors, 6 pre-existing unused-var warnings in `campaigns/[id]/page.tsx` and `import-wizard.tsx`) |
| Test Suite | `npx vitest run` | **Passed** — **39 test files, 245 tests passed, 0 failed** |
| Production Build | `npm run build` | **Passed** (exit code 0, all routes compiled) |

### Required Deployment Actions
1. Review and apply `supabase/migrations/20261230000040_phase1_rbac_and_schema_repairs.sql` to your Supabase database.
2. Ensure `PASSWORD_RESET_SECRET` (or `SUPABASE_SERVICE_ROLE_KEY`) is set in production environment variables.
3. Deploy via your normal release workflow after staging verification.
