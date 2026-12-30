# Thunder SaaS — Comprehensive Technical & Functional Audit

**Audit Date:** 2026-12-30  
**Scope:** Full read-only inspection of `d:\88GB\LTCO_Thunder` (Next.js App Router, APIs, Server Actions, services, Supabase migrations/RLS, PWA, and deployment configuration).  
**Constraint Compliance:** Inspection-only; zero code, schema, UI, or environment mutations were performed. All findings below cite verified file paths and symbols; items that require live production/database inspection are explicitly marked as **Unverified / Requires Runtime Check**.

---

## A. Executive Summary

Thunder is a multi-tenant influencer marketing agency SaaS built on **Next.js 16.4.6 (App Router + Turbopack)**, **React 19.3.0**, **TypeScript 5**, **Tailwind CSS 4.3.3**, and **Supabase** (Auth, Postgres in schema `thunder`, and private Storage bucket `thunder-files`), deployed on **Vercel** (`hnd1` region).

Overall, Thunder has a **rich, production-grade core** across Campaign/Deal management, Universal Spreadsheet Import, Adaptive Instagram Reel Sync, Client/Brand Reporting, Calendar/Reminders, Audience Insights OAuth, and a dual-PWA mobile architecture (**Thunder** + **Thunder Bot**). However, the audit uncovered several **critical architectural, security, and maintainability gaps**:

1. **Role-Based Access Control (RBAC) is largely unenforced:** `workspace_members_thunder.role` (`owner | admin | member | viewer`) is never checked in any Postgres RLS policy, and `wm_update_self` allows a member to update their own `workspace_members_thunder` row without column restrictions (enabling self-escalation to `owner`). In app code, only Imports, Dashboard financials, Calendar, Reminders, and Mobile Campaigns check `getMemberRole`.
2. **Three post-schema-move migrations target `public.*` instead of `thunder.*`:** Migrations `20261215000025`, `20261215000026`, and `20261224000036` alter `public.*` tables after `20261215000024_move_to_thunder_schema.sql` moved all tables to `thunder`.
3. **OTP Brute-Force Gap in Password Reset:** `POST /api/auth/forgot-password/reset` accepts raw `{ email, otp, newPassword }` without incrementing `attempts` on failed OTP verification (unlike `verify-otp`).
4. **Silent Global Search Bug:** `GET /api/dashboard/search` queries `brands_thunder.industry`, whereas the column is `category`, causing brand search results to silently return empty.
5. **Duplicate Subsystems:** Smart Finder has two separate backends (`smart-finder.ts` + `creator-discovery.ts` vs. active `discovery-jobs.ts`), Reporting has three overlapping pipelines (`reports.ts`, `client-report.ts`, `brand-reports.ts`), and Thunder Bot is mounted on two routes (`/mobile/bot` and `/bot`).
6. **End-to-End Agency Workflow Gaps:** Missing native client-facing shareable report links (currently print/PDF or authenticated JSON), missing influencer payment/invoice workflow automation (email notifications, TDS/GST ledger export), and missing campaign deliverable approval/brief-sharing links.

---

## B. Architecture Overview

### 1. Technology Stack & Versions (`package.json`)
| Layer | Technology / Package | Version |
|---|---|---|
| Framework | `next` (App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true`) | `16.4.6` |
| UI Runtime | `react`, `react-dom` | `19.3.0` |
| Language | `typescript` (`@types/node` ^20) | `^5` |
| Styling | `tailwindcss` (`@tailwindcss/turbopack`), DM Sans (`next/font/google`) | `4.3.3` |
| Animations | `framer-motion`, `gsap`, `@gsap/react` | `^14.14.0`, `^3.15.1`, `^2.1.2` |
| Database / Auth | `@supabase/supabase-js`, `@supabase/ssr` | `^2.119.1`, `^0.12.7` |
| Validation | `zod` | `^4.6.7` |
| Import / Parsing | `papaparse`, `xlsx`, `fuse.js`, `libphonenumber-js` | `^5.7.1`, `^0.18.5`, `^7.5.0`, `^1.13.17` |
| AI (Optional) | `@google/genai` (Gemini `gemini-3.5-flash-lite` for mapping & brief search) | `^3.12.0` |
| Email | `nodemailer` | `^10.6.7` |
| Testing | `vitest` (38 test files, 239 tests) | `^3.2.7` |
| Runtime | Node.js | `22.x` |

### 2. Project Folder Structure
- `src/app/(app)/`: Authenticated workspace shell (`AppLayout`, `AppHeader`, `AppShellFrame`, `RemindersProvider`) containing `dashboard`, `campaigns`, `influencers`, `brands`, `reels`, `calendar`, `reports`, `import`, `quick-add`, `settings`.
- `src/app/mobile/`: Mobile PWA shell (`MobileLayout`, `MobilePwaRegister`) for `/mobile` (redirects to `/mobile/bot`), `/mobile/bot`, and `/mobile/share` (Android Web Share Target).
- `src/app/bot/`: Standalone `/bot` route alias rendering `ThunderBotShell`.
- `src/app/login/`, `src/app/forgot-password/`, `src/app/auth/`, `src/app/onboarding/`, `src/app/invite/[token]/`, `src/app/register/[token]/`, `src/app/connect/instagram/[token]/`, `src/app/print/reports/[reportId]/`: Auth, onboarding, public/external flows, and A4 print layout.
- `src/app/api/`: 31 REST/webhook/cron route handlers.
- `src/lib/services/`: 32 domain service modules (`server-only` business logic).
- `src/lib/import/`: Deterministic CSV/XLSX parser, destination registry (52 targets), mapper, cleaner, financial calculator, pipeline.
- `src/lib/mobile/bot/`: Rule-based FSM conversation engine, intent parser, command registry, rate limiter, share handler.
- `supabase/migrations/`: 40 SQL migrations.
- `public/`: `manifest.webmanifest`, `sw.js`, `mobile/manifest.webmanifest`, `mobile/sw.js`, icons, and chat wallpaper.

### 3. Frontend, Backend, Caching & Deployment Architecture
- **Frontend & Rendering:** Next.js 16 `cacheComponents: true` and `partialPrefetching: true` (`next.config.ts`). Pages render a static shell with `<ThunderLoadingBoundary>` (`Suspense`) streaming dynamic server components.
- **Database Access & Caching:**
  - `createClient()` (`src/lib/supabase/server.ts`) calls `await connection()` before reading cookies so dynamic DB queries never prerender.
  - `getCachedWorkspaceSession()` (`src/lib/auth.ts`) uses `"use cache: private"` with `cacheTag("workspace-session")` and `cacheLife({ stale: 60 })`, calling `createCachedClient()`.
  - Mutations call `revalidatePath` and `updateTag("workspace-session")`.
- **Authentication & Proxy:**
  - `src/proxy.ts` invokes `updateSession()` (`src/lib/supabase/proxy.ts`), which calls `supabase.auth.getUser()` (server-verified) and redirects unauthenticated `GET` page visits to `/login?next=<path>`.
  - Server Components use `requireUser()` / `requireWorkspace()`; API routes use `requireWorkspaceForApi()`.
  - Active workspace is stored in `thunder_ws` (`httpOnly`, `sameSite: "lax"`).
- **External API Integrations:**
  - **Meta Graph API** (`META_GRAPH_VERSION` || `v24.0`, `META_ACCESS_TOKEN`, `META_IG_USER_ID`): Business Discovery (`lookupProfile`), Hashtag Search (`searchHashtagMedia`), Own Media, and Creator OAuth (`instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`) for Audience Insights.
  - **Google Gemini** (`@google/genai`): Optional column mapping assist (`/api/imports/ai-assist`) and brief-to-filter search (`brief-search.ts`).
  - **Search Providers (Smart Finder):** Google Custom Search JSON API / Serper API (`google-search-provider.ts`), plus Apify / Wikipedia / Wikidata in `creator-discovery.ts`.
  - **SMTP (`nodemailer`):** Password reset OTPs (`src/lib/mailer.ts`, `src/lib/auth/password-reset.ts`) and team invites (if configured).
- **Deployment & Scheduled Jobs (`vercel.json`):**
  - Region: `hnd1`.
  - Vercel Cron: `30 3 * * *` (9:00 AM IST daily) → `GET /api/cron/reels-sync` (`CRON_SECRET` timing-safe bearer auth), running Adaptive Smart Sync + Weekly Audience Sync across workspaces.
  - Postgres `pg_cron` (`20261118000004_storage_and_cron.sql`): `thunder-purge-soft-deleted` (`0 22 * * *`) purges soft-deleted rows older than 30 days.

---

## C. Complete Feature Inventory & Status Classification

| Feature / Module | Primary Files | Classification | Notes |
|---|---|---|---|
| **Dashboard KPIs & Charts** | `src/app/(app)/dashboard/page.tsx`, `dashboard.ts` | **Fully implemented** | Viewer financial hiding works via `canViewDashboardFinancials`. |
| **Dashboard Financial Overview (old)** | `src/app/(app)/dashboard/dashboard-financial-overview.tsx` | **Duplicate functionality** | Superseded by `DashboardFinancialPerformance` inside `dashboard-greeting.tsx`. |
| **Global Dashboard Search** | `src/app/api/dashboard/search/route.ts` | **Broken or outdated** | Brand search fails silently (`brands_thunder.industry` vs `category`); missing `deleted_at` filter on reports/calendar. |
| **Campaigns CRUD, Pipeline & Deals** | `src/app/(app)/campaigns/`, `campaigns.ts`, `deals.ts` | **Fully implemented** | Desktop views/actions lack `viewer` role checks; `setCampaignStatus` skips closure sync. |
| **Influencer Directory & Profiles** | `src/app/(app)/influencers/`, `influencers.ts` | **Fully implemented** | `workspaceVocab` scans max 5,000 rows; no `viewer` role checks on write actions. |
| **Influencer Self-Registration** | `src/app/register/[token]/`, `influencers/pending/` | **Fully implemented** | Public token form with honeypot + approval deduplication. |
| **Brands CRUD & Detail** | `src/app/(app)/brands/`, `brands.ts` | **Fully implemented** | Missing search/filter UI on `/brands`. |
| **Reels Directory, Matrix & Overrides** | `src/app/(app)/reels/`, `reels.ts`, `metric-overrides.ts` | **Fully implemented** | Manual override > API snapshot > null; graceful fallback if migration missing. |
| **Calendar & Reminders** | `src/app/(app)/calendar/`, `calendar.ts`, `reminders.ts` | **Fully implemented** | Strictly enforces `getMemberRole` (`viewer` blocked). |
| **Campaign & Brand Reports + Print** | `src/app/(app)/reports/`, `campaigns/[id]/report/`, `brands/[id]/report/`, `print/reports/[reportId]/` | **Fully implemented / Duplicate** | 3 overlapping report pipelines (`reports.ts`, `client-report.ts`, `brand-reports.ts`). |
| **Quick Add** | `src/app/(app)/quick-add/`, `campaigns/quick-add.tsx` | **Fully implemented / Duplicate** | Standalone `/quick-add` caps influencer dropdown at 100 rows. |
| **Universal Import Engine** | `src/app/(app)/import/`, `src/lib/import/`, `imports.ts` | **Fully implemented** | 52 targets, deterministic + Gemini AI assist, rollback, campaign assignment. |
| **Smart Finder (Job Pipeline)** | `src/app/(app)/influencers/finder/`, `discovery-jobs.ts` | **Partially implemented** | Depends on Search API keys; Meta Hashtag API omits usernames; migration-dependent fallback. |
| **Smart Finder (Legacy Staged & `/discover`)** | `smart-finder.ts`, `creator-discovery.ts`, `api/influencers/discover/` | **Backend only / Duplicate** | Superseded by `discovery-jobs.ts`; not called by `finder-client.tsx`. |
| **Instagram Sync & Adaptive Cron** | `instagram.ts`, `reels-sync.ts`, `api/cron/reels-sync/` | **Fully implemented** | In-memory locks/rate-limit cooldowns are per-instance only. |
| **Audience Insights & Creator OAuth** | `audience-insights.ts`, `api/oauth/instagram/*`, `connect/instagram/[token]` | **Fully implemented** | AES-256-GCM encrypted tokens; 48h one-time invite links; weekly cron sync. |
| **Thunder Bot (Mobile PWA)** | `src/app/mobile/bot/`, `src/lib/mobile/bot/server-engine.ts` | **Fully implemented** | `/bot` route duplicates `/mobile/bot`; `engine.ts` `processBotInput` is dead Phase 1 stub. |
| **Dual PWA Installation** | `public/manifest.webmanifest`, `public/mobile/manifest.webmanifest`, `settings/thunder-bot-section.tsx` | **Implemented but not verified** | Verified via build/tests; live Chrome/Android install prompts require manual verification. |
| **Workspace & Team Management** | `src/app/(app)/settings/`, `team.ts`, `workspaces.ts` | **Partially implemented** | Role UI/DB column exists, but Settings/Team actions do not enforce `role`. |
| **Custom Field Definitions (`custom_field_defs_thunder`)** | `20261118000002_core_tables.sql` | **Not implemented (DB only)** | Table exists in DB with 0 references in `src/`; import uses ad-hoc JSONB keys instead. |
| **Workspace Plan Limits (`plan_limits`)** | `20261118000001_foundation.sql` | **Not implemented (DB only)** | Column exists in `workspaces_thunder` with 0 references in `src/`. |

---

## D. Module-wise Inspection

### 1. Dashboard (`src/app/(app)/dashboard/`, `src/lib/services/dashboard.ts`)
- **Features & Actions:** Greeting, 4 KPI cards (mobile swaps Brands/Reels for Revenue/Profit when `canViewDashboardFinancials`), "Needs Your Attention" card (pending payments, overdue Reels, upcoming schedule), `DashboardCampaignOverview` donut, `DashboardFinancialPerformance` SVG area chart (`this_month`, `last_3_months`, `last_6_months`, `all_time`), Top 3 Performing Reels (`classifyAndRankReels`), global search (`GET /api/dashboard/search`).
- **Automated Workflows:** Derives `isAwaitingClosure` (`live` with `end_date < today`), overdue deliverables, overdue payments, and upcoming schedule.
- **Permissions:** `canViewDashboardFinancials(role)` hides revenue/profit from `viewer`.
- **Limitations:** `api/dashboard/search/route.ts` line 61 selects `industry` instead of `category` on `brands_thunder`, and omits `.is("deleted_at", null)` on `campaign_reports_thunder` and `calendar_items_thunder`. Unused `dashboard-financial-overview.tsx` remains in the folder.

### 2. Campaigns (`src/app/(app)/campaigns/`, `campaigns.ts`, `deals.ts`, `financial-calc.ts`)
- **Features & Actions:** List/Table/Card views, status (`planning | live | completed | archived`) & POC filters, card colors, Kanban Pipeline (`MAX_PIPELINE_BOARDS = 8`), Deals table + CSV export, Deal detail (GST/TDS `netPayable`, signed URL contract/invoice upload, contact logs, posts/snapshots), Inline Cost Management (`updateCampaignDealCosts`), Performance Workspace + manual metric overrides, Campaign Import Reels modal, Report Builder.
- **Automated Workflows:** `createCampaign` calls `ensureInitialCampaignReport`; `updateCampaign` triggers `handleCampaignClosureSync` / `handleCampaignReopenSync`; `updatePayment` auto-derives `payment_status` & `paid_on`; `computeRowFinancials` derives missing financial value from 2 of 3.
- **Limitations:** Desktop `CampaignsBrowser`, campaign sub-pages, `/deals/export`, and write actions do not check `getMemberRole` (`viewer` can see financials & trigger writes); `setCampaignStatus` (line 326) bypasses `handleCampaignClosureSync`/`ReopenSync`.

### 3. Influencers (`src/app/(app)/influencers/`, `influencers.ts`, `lists.ts`, `saved-searches.ts`)
- **Features & Actions:** Grid/List directory, CRUD, portrait upload, blacklist/unblacklist, soft delete + 30-day restore, bulk delete with link check, competitor promo tracking, IG lookup & bulk IG refresh, saved searches, AI brief-to-filter (`briefSearchAction`), public self-registration (`/register/[token]`) + pending review queue (`/influencers/pending`).
- **Filters & Search:** RPC `search_influencers_thunder` + NL query parser (`parseCreatorSearchQuery`), sorting (`fit | followers | er | rate | recent`), pagination (`PAGE_SIZE = 50`).
- **Limitations:** `workspaceVocab` caps scan at 5,000 rows; no `viewer` role checks on mutations.

### 4. Brands (`src/app/(app)/brands/`, `brands.ts`)
- **Features & Actions:** Brand CRUD, duplicate name guard, logo upload, client contacts, competitor brands, link to 90-day competitor-free influencer search, Brand Client Report (`/brands/[id]/report`).
- **Limitations:** Zero search, category filter, or sorting UI on `/brands`.

### 5. Reels (`src/app/(app)/reels/`, `reels.ts`, `posts.ts`, `metrics.ts`, `metric-overrides.ts`, `reel-thumbnails.ts`)
- **Features & Actions:** Workspace & campaign Reels views (Cards/List), Views vs. Likes Quadrant Scatter Matrix, AutoSync popover, manual resync, per-deal post CRUD, manual metric overrides (`savePostMetricOverrides`: manual > API > null).
- **Filters:** URL-synced `brand`, `campaign`, `influencer`, `quadrant`, `sort`, `matrix`, `view`.
- **Limitations:** Graceful fallbacks silently no-op metric overrides if `post_metric_overrides_thunder` isn't migrated.

### 6. Calendar & Reminders (`src/app/(app)/calendar/`, `calendar.ts`, `reminders.ts`, `/api/calendar/*`, `/api/reminders/*`)
- **Features & Actions:** Monthly calendar + agenda aggregating campaign launches/deadlines, deal deliverable deadlines, payment deadlines, activity events, and custom `calendar_items_thunder` items (`todo`, `planning`, `content_deadline`, `campaign_event`, `note`, `reminder`), plus direct deal `payment_due_date` editing and personal/assigned reminders.
- **Permissions:** Strictly enforces `getMemberRole` (blocks `viewer`) and reminder ownership (`created_by` / `assigned_to`).

### 7. Reports & Client Reports (`src/app/(app)/reports/`, `reports.ts`, `client-report.ts`, `brand-reports.ts`)
- **Features & Actions:** Saved reports directory (with `isLiveFallback` rows), Campaign Report Builder (section/metric toggles, snapshot point, client price visibility, exclusions, brand templates), A4 Print/PDF (`/print/reports/[reportId]`), Brand Client Report (`/brands/[id]/report`), and `GET /api/campaigns/[id]/client-report`.
- **Limitations:** 3 overlapping report pipelines create drift; `isLiveFallback` rows cannot be printed directly without saving first; `/reports` lacks search/filters.

### 8. Quick Add (`src/app/(app)/quick-add/`, `campaigns/quick-add.tsx`)
- **Features & Actions:** Paste IG profile or Reel URL → auto-detect, duplicate-check, optional IG prefill, and create influencer or attach Reel (auto-creating deal if needed).
- **Limitations:** `/quick-add` caps influencer dropdown at `.limit(100)`; no `viewer` role check; duplicated in-context inside campaigns.

### 9. Universal Import Engine (`src/app/(app)/import/`, `src/lib/import/`, `imports.ts`, `/api/imports/*`)
- **Features & Actions:** CSV/TSV/TXT/XLSX/XLS, Google Sheets URL (SSRF-guarded), Quick URLs; 52 destination targets (44 influencer, 7 campaign/deal, 1 dynamic custom field); deterministic + Fuse.js + `import_mapping_knowledge_thunder` + optional Gemini AI Assist; inline cell editing, 2-level deduplication, financial mismatch acknowledgement, batch execution (`BATCH_SIZE = 50`), idempotency keys, optimistic concurrency merge, CSV error export, and safe rollback.
- **Limits:** 10 MB, 10,000 rows, 120 columns, 30 imports/hr/workspace. Enforces `requireImportPermission` (blocks `viewer`).

### 10. Smart Finder (`src/app/(app)/influencers/finder/`, `discovery-jobs.ts`, `smart-finder.ts`, `creator-discovery.ts`)
- **Features & Actions:** Background discovery job (`POST /api/influencers/discovery-jobs` via `after()`, polled every 1.2s) combining Google Custom Search / Serper + Meta Hashtag Search + Meta Business Discovery `lookupProfile` + scoring (`scoreDiscoveredInfluencer`) + save to databank.
- **Limitations:** Meta Hashtag Search API does not return publisher usernames (`usernameExposed: false`); requires external Search API keys for automated profile discovery; legacy `smart-finder.ts` and `/api/influencers/discover` are unused by the active UI.

### 11. Instagram Integration & Audience Insights (`instagram.ts`, `reels-sync.ts`, `audience-insights.ts`, `token-crypto.ts`)
- **Instagram Sync:** Meta Graph API (`v24.0`), `InstagramRateLimitError` backoff (capped 24h), Adaptive Smart Sync (0–7d: 1d, 8–30d: 2d, 31–90d: 7d, >90d: 30d at 9:00 AM IST), priority tiers, batch limit 40, thumbnail resolution (API + 256 KB OG scrape fallback).
- **Audience Insights:** AES-256-GCM encrypted OAuth tokens, 48h single-use hashed connect links (`/connect/instagram/[token]`), Meta OAuth CSRF cookie, weekly sync (batch 10, 7d cadence) for `follower_demographics`, `engaged_audience_demographics`, `reached_audience_demographics` across `country`, `city`, `age`, `gender`.

### 12. Settings, Workspace & Team Management (`src/app/(app)/settings/`, `team.ts`, `workspaces.ts`, `onboarding/`, `invite/`)
- **Features & Actions:** Profile name update, Dual PWA Install cards (Thunder + Thunder Bot), Team members list, email invites (14-day expiry, email-confirmed acceptance), member removal (self/last-member protected), Agency Branding (colors + logo), Reels Sync Admin (pause/resume/retry), Activity Log.
- **Limitations:** `settings/actions.ts` never checks `role`; `teamHistory` fetches up to 2,000 rows and filters in JS; `SettingsPrimary` eagerly loads all 6 tabs' data upfront.

### 13. Thunder Bot Inspection (`src/app/mobile/bot/`, `src/lib/mobile/bot/`)
- **Commands (`BOT_COMMANDS`):** `/start`, `/add_influencer`, `/add_reel`, `/back` (active workflow), `/cancel` (active workflow). Unknown commands and idle chitchat are silently ignored without typing indicators.
- **Conversation Flows:**
  - Direct IG profile URL / `@username` or `/add_influencer` → workspace duplicate check → IG `lookupProfile` → `add_influencer_confirm` (or `add_influencer_form` fallback) → `createInfluencer`.
  - Direct IG Reel URL or `/add_reel` → normalized shortcode duplicate check (`findWorkspaceReelByShortcode`) → select open campaign → select influencer (top 60 by followers, or create new) → confirm → `addDealToStage` + `addPost` + optional `retry_reel_sync`.
  - Workflow interruption (`confirm_interrupt`) & stale-state protection (`expectedState`).
- **PWA & Share Target:** Scoped to `/mobile/` (`manifest.webmanifest`, `sw.js`); `GET /mobile/share` extracts IG URLs from shared `url`/`text`.
- **Issues Found:**
  1. `POST /api/mobile/bot` reads `workspace` from cookie rather than validating `workspaceId` in the request body (multi-tab workspace switch race).
  2. `processMobileSharePayload` drops the shared URL when interrupting an active workflow (`confirm_interrupt`).
  3. `/bot` duplicates `/mobile/bot`; `src/lib/mobile/bot/engine.ts` (`processBotInput`) is dead Phase 1 code; `server-engine.ts` still contains legacy regex/state branches (`/help`, `/workspace`, `/clear`, `create_campaign_form`).
  4. `promptSelectInfluencerForReel` caps selection at 60 influencers.

### 14. End-to-End Agency Workflow Inspection
`Discovery (Smart Finder / Import / Quick Add)` → `Registration (/register/[token] + /pending)` → `Campaign Creation (/campaigns/new)` → `Assignment (Kanban / Import / Add)` → `Deliverables (Deal detail / Calendar)` → `Reel Import (Bot / Campaign / Quick Add)` → `Performance Tracking (Cron + Manual Overrides)` → `Payment Management (Deal detail / Edit Costs)` → `Client Reporting (Builder / Brand Report / Print)` → `Campaign Closure (Status → Completed + Closure Sync)`

- **Manual Friction & Missing Links:**
  1. No public/tokenized shareable Client Report URL (clients cannot view live interactive reports; agencies must print to PDF or export JSON).
  2. No automated influencer payment reminder / invoice submission link for creators (unlike `/register/[token]` and `/connect/instagram/[token]`).
  3. No automated campaign brief / deliverable confirmation link or creator-side post submission portal.
  4. `setCampaignStatus` inline action skips closure sync that `updateCampaign` performs.
  5. Workspace-wide financial / payout ledger & GST/TDS export does not exist (exports are per-campaign only).

---

## E. Database Overview

- **Migrations:** 40 files in `supabase/migrations/` (`20261118000001` through `20261229000039`).
- **Schemas & Objects:** 36 tables and 7 `security_invoker = true` views in `thunder`; helper/trigger functions in `thunder_private`; private storage bucket `thunder-files`.

### Key Database Findings
1. **Mis-targeted Post-Move Migrations (Broken on Clean Replay):**
   - `20261215000025_import_job_campaign_snapshot.sql` (`public.import_jobs_thunder`)
   - `20261215000026_user_login_history.sql` (`public.workspace_members_thunder`)
   - `20261224000036_deal_email_status.sql` (`public.deals_thunder`)
   *(All three target `public.*` after `20261215000024_move_to_thunder_schema.sql` moved tables to `thunder.*`.)*
2. **Duplicate Sequence & Reverted Seed:** `20261211000024_remove_negotiating_stage.sql` and `20261215000024_move_to_thunder_schema.sql` share sequence `000024`; `0024_move_to_thunder_schema` reverted `create_workspace_thunder` back to 9 stages (re-adding `'Negotiating'`).
3. **Unused / Orphaned Objects:** `thunder.custom_field_defs_thunder` (0 refs in `src/`), `thunder.workspaces_thunder.plan_limits` (0 refs), `thunder.recompute_fit_scores_thunder()` (0 refs). Parallel discovery tables (`influencer_discovery_thunder` vs. `discovery_jobs` + `discovered_profiles` + `discovery_job_profiles`).
4. **Missing Composite FKs & Indexes:**
   - Single-column FKs lacking `workspace_id` composite enforcement: `import_jobs_thunder.campaign_id`, `influencer_discovery_thunder.saved_influencer_id`, `discovered_profiles.saved_influencer_id`, `discovery_job_profiles`, `post_metric_overrides_thunder.post_id`.
   - Plain `uuid` columns without FKs: `rate_history_thunder.(campaign_id, deal_id)`, `pending_influencers_thunder.influencer_id`, `import_row_results_thunder.influencer_id`, `import_audit_records_thunder.influencer_id`.
   - Missing indexes: `rate_history_thunder(workspace_id, deal_id)` (hit on every deal payout update), `import_audit_records_thunder(workspace_id, influencer_id)`, `import_row_results_thunder(workspace_id, influencer_id)`, `calendar_items_thunder(workspace_id, deal_id|influencer_id|assigned_to)`.
5. **RLS & Isolation Gaps:**
   - `thunder_private.is_member(ws)` only checks membership, **never `role`**. Viewers can mutate/delete data at DB level.
   - `wm_update_self` on `workspace_members_thunder` allows any member to update their own `role` column to `'owner'`.
   - `wm_delete` allows any member to remove any other member (including `owner`).
   - `influencer_instagram_insights_thunder` `ALL` policy exposes `encrypted_access_token` and `connect_token_hash` to `SELECT` by any workspace member.
   - Newer tables (`calendar_items_thunder`, `discovery_*`, `post_metric_overrides_thunder`, etc.) allow hard `DELETE` and lack `set_updated_at` / `log_activity` triggers.

---

## F. Broken and Incomplete Features

1. **Global Brand Search (`src/app/api/dashboard/search/route.ts` line 61):** Selects `industry` instead of `category` on `brands_thunder`; errors are ignored, returning 0 brand matches.
2. **Workspace RBAC Enforcement:** `viewer` / `member` / `admin` / `owner` roles are defined in DB and shown in Settings, but not enforced in RLS or most app routes/actions.
3. **Inline Campaign Status Sync (`src/lib/services/campaigns.ts` line 326):** `setCampaignStatus` does not invoke `handleCampaignClosureSync` / `handleCampaignReopenSync`.
4. **Mobile Share During Active Bot Workflow (`src/lib/mobile/bot/share.ts`):** `processMobileSharePayload` drops the shared Instagram URL when entering `confirm_interrupt`.
5. **Smart Finder Username Discovery:** Meta Hashtag Search API does not expose publisher usernames, so hashtag discovery cannot automatically resolve creator profiles without external Search API keys.
6. **Three Post-Move Migrations (`0025`, `0026`, `0036`):** Reference `public.*` instead of `thunder.*` (unverified against live Supabase state; will fail on clean migration replay).

---

## G. Duplicate and Unnecessary Features

1. **Smart Finder Backends:** `smart-finder.ts` + `creator-discovery.ts` + `GET /api/influencers/discover` coexist alongside active `discovery-jobs.ts`.
2. **Report Pipelines:** 3 separate report engines (`reports.ts` + `report-config.ts`, `client-report.ts`, `brand-reports.ts` + `brand-report-config.ts`).
3. **Bot Routes & Legacy Engine:** `/bot` duplicates `/mobile/bot`; `src/lib/mobile/bot/engine.ts` (`processBotInput`) is an unused Phase 1 stub; `server-engine.ts` retains dead state/command branches (`create_campaign_form`, `/help`, `/workspace`, `/clear`).
4. **Quick Add:** Standalone `/quick-add` duplicates in-campaign `campaigns/quick-add.tsx`.
5. **Unused Dashboard Component:** `src/app/(app)/dashboard/dashboard-financial-overview.tsx` is superseded by `DashboardFinancialPerformance` in `dashboard-greeting.tsx`.

---

## H. Security and Performance Findings

### Security Findings (Verified in Code)
1. **Critical — Self-Privilege Escalation in RLS (`20261118000001_foundation.sql`):** `wm_update_self` lets any workspace member update their own `workspace_members_thunder` row, including `role = 'owner'`.
2. **High — OTP Brute Force on Reset Endpoint (`src/app/api/auth/forgot-password/reset/route.ts`):** Accepts `{ email, otp, newPassword }` directly without incrementing `attempts` on failed OTP checks (bypassing `OTP_MAX_ATTEMPTS = 5` enforced in `verify-otp/route.ts`).
3. **High — Unauthenticated / Uncapped `send-otp` (`src/app/api/auth/forgot-password/send-otp/route.ts`):** Enforces per-email 60s cooldown, but no per-IP rate limiting.
4. **Medium — Hardcoded Dev Fallback Secret (`src/lib/auth/password-reset.ts`):** Reuses `SUPABASE_SERVICE_ROLE_KEY` if `PASSWORD_RESET_SECRET` is unset, or falls back to a hardcoded string if both are missing.
5. **Medium — Missing `role` Enforcement in App & RLS:** Viewers can invoke campaign/influencer/brand/settings mutations and export deal financials (`/campaigns/[id]/deals/export`).
6. **Low — Per-Instance Rate Limiting & Tab-Switch Race:** `checkMobileBotRateLimit` (`src/lib/mobile/bot/rate-limit.ts`) is in-memory only; `POST /api/mobile/bot` trusts cookie `thunder_ws` without checking a body `workspaceId`.
7. **Low — Missing `Content-Security-Policy`:** `next.config.ts` sets `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`, but no CSP.

### Performance Findings (Verified in Code)
1. **Settings Eager Over-Fetching & O(N×M) Activity Filter:** `SettingsPrimary` (`src/app/(app)/settings/page.tsx`) loads all 6 tabs' data upfront and statically bundles all 6 tab components; `teamHistory` (`src/lib/services/team.ts`) fetches up to 2,000 `activity_log_thunder` rows and filters in JS.
2. **Synchronous IG Calls in Bot Turn (`POST /api/mobile/bot`):** Calls `lookupProfile` / `refreshSelectedReelsFromInstagram` inline without a server-side timeout wrapper.
3. **Missing Client Timeouts:** `ThunderBotShell.handleSelectWorkspace` and `ReelsSyncSection.runAction` lack `AbortController` timeouts.
4. **Dropdown / Vocab Caps:** `workspaceVocab` scans up to 5,000 rows; `/quick-add` caps influencers at 100; Thunder Bot Reel assignment caps at 60.

*(Unverified / Runtime-Dependent: Actual Supabase query execution plans, live Vercel cold-start/TTFB timings, and live Meta Graph API quota utilization cannot be measured without live runtime access.)*

---

## I. Missing Features (Prioritized Recommendations)

1. **Enforced Role-Based Access Control (RBAC) Matrix**
   - **Target module:** Workspace / Settings / RLS / All App Modules
   - **Current problem:** `role` (`owner | admin | member | viewer`) exists in DB but is ignored in RLS and most Server Actions/pages, allowing viewers to escalate roles or mutate data.
   - **Proposed solution:** Lock `wm_update_self` against `role` changes, enforce `thunder_private.has_role(...)` in RLS, and add `requireRole()` guards in `src/lib/auth.ts` + Team role-management UI.
   - **Real-world agency use case:** Granting brand clients or junior interns `viewer` access without risking accidental edits, deletions, or cost exposure.
   - **Business value:** Eliminates critical security/data-loss risk and enables safe multi-role agency collaboration.
   - **Implementation complexity:** Medium
   - **Required database changes:** New migration tightening `wm_update_self`, `wm_delete`, `workspaces_thunder`, and write policies using `workspace_members_thunder.role`.
   - **Existing code to reuse:** `getMemberRole` (`imports.ts`), `team.ts`, `src/lib/auth.ts`.
   - **External API requirements:** None.
   - **Priority level:** **P0 (Critical)**

2. **Public / Tokenized Shareable Client Report Links**
   - **Target module:** Client Reports (`/reports`, `/campaigns/[id]/report`, `/brands/[id]/report`)
   - **Current problem:** Clients cannot view interactive reports without an agency login; teams must export static PDFs via `/print/reports/[reportId]`.
   - **Proposed solution:** Add a `share_token` (32-hex, optional expiry/passcode) on `reports_thunder` and a read-only public route `/share/report/[token]` reusing `loadReportData` (which already excludes `payout`/`margin`).
   - **Real-world agency use case:** Account managers send a live link to brand stakeholders showing campaign ROI, top Reels, and deliverables.
   - **Business value:** Elevates client experience and eliminates repetitive PDF re-exports when Reel metrics update daily.
   - **Implementation complexity:** Medium
   - **Required database changes:** Add `share_token`, `share_expires_at` to `reports_thunder` + SECURITY DEFINER RPC or token-scoped read.
   - **Existing code to reuse:** `reports.ts` (`loadReportData`), `print/reports/[reportId]`, `invite-link.ts` token pattern.
   - **External API requirements:** None.
   - **Priority level:** **P1 (High)**

3. **Creator Self-Service Invoice & Deliverable Submission Portal**
   - **Target module:** Campaigns / Deals (`/campaigns/[id]/deals/[dealId]`)
   - **Current problem:** Agency ops must manually collect creator invoices, GST/TDS details, and Reel links via WhatsApp/email and upload them one by one.
   - **Proposed solution:** Generate a per-deal tokenized link `/creator-portal/[token]` (modeled on `/connect/instagram/[token]`) allowing creators to submit their Reel URL and upload their invoice PDF directly to `thunder-files`.
   - **Real-world agency use case:** Creators submit their Reel link and GST invoice after posting; Thunder auto-attaches the Reel, queues metric sync, and marks the deal ready for finance review.
   - **Business value:** Cuts manual ops back-and-forth per campaign by 50%+.
   - **Implementation complexity:** Medium–High
   - **Required database changes:** Add `portal_token_hash`, `portal_expires_at` on `deals_thunder`.
   - **Existing code to reuse:** `connect/instagram/[token]`, `deals.ts`, `storage.ts`, `posts.ts`.
   - **External API requirements:** None (reuses existing Meta sync on submitted Reel URLs).
   - **Priority level:** **P1 (High)**

4. **Workspace-Wide Finance & Payout Ledger (with CSV/GST/TDS Export)**
   - **Target module:** Campaigns / Reports / New `/finance` view
   - **Current problem:** Payment tracking (`pending`, `partly_paid`, `paid`, `tds_amount`, `gst_amount`, `invoice_amount`) is siloed inside individual campaigns; finance teams cannot view or export all pending creator payouts across campaigns.
   - **Proposed solution:** Aggregate `deals_thunder` across active/completed campaigns into a workspace Finance & Payouts view with status filters, overdue alerts, bulk "Mark Paid", and GST/TDS CSV export.
   - **Real-world agency use case:** Monthly finance reconciliation across 10+ concurrent brand campaigns.
   - **Business value:** Prevents missed creator payments and streamlines accounting.
   - **Implementation complexity:** Medium
   - **Required database changes:** None (all columns already exist on `deals_thunder`).
   - **Existing code to reuse:** `deals.ts`, `dashboard.ts` overdue payment logic, `deals/export/route.ts`.
   - **External API requirements:** None.
   - **Priority level:** **P1 (High)**

5. **Search, Filter & Pagination on Brands & Reports Directories**
   - **Target module:** Brands (`/brands`) and Reports (`/reports`)
   - **Current problem:** `/brands` and `/reports` render flat lists with no search, category/status filters, or pagination.
   - **Proposed solution:** Add client/URL-synced search & filter bars (brand category, report campaign/status) matching `/campaigns` and `/reels`.
   - **Real-world agency use case:** Finding a specific brand or historical campaign report in a workspace with 50+ brands.
   - **Business value:** Faster navigation as agency data scales.
   - **Implementation complexity:** Low
   - **Required database changes:** None.
   - **Existing code to reuse:** `ReelsClient` URL-filter pattern, `brands.ts`, `reports.ts`.
   - **External API requirements:** None.
   - **Priority level:** **P2 (Medium)**

---

## J. Quick Wins (High Impact, Low Effort)

1. **Fix Global Brand Search (`src/app/api/dashboard/search/route.ts`):** Change `industry` → `category` on `brands_thunder` and add `.is("deleted_at", null)` on `campaign_reports_thunder` and `calendar_items_thunder`.
2. **Patch OTP Brute-Force on Reset (`src/app/api/auth/forgot-password/reset/route.ts`):** Require `reset_session_token` only (or increment `attempts` + enforce `OTP_MAX_ATTEMPTS` on fallback) and add per-IP throttling on `send-otp`.
3. **Fix `setCampaignStatus` Closure Sync (`src/lib/services/campaigns.ts`):** Trigger `handleCampaignClosureSync` / `handleCampaignReopenSync` when status changes inline, matching `updateCampaign`.
4. **Fix `wm_update_self` RLS Escalation:** Restrict `wm_update_self` with a trigger/policy so users cannot alter their own `role`.
5. **Fix Post-Move Migration Targets (`0025`, `0026`, `0036`):** Align schema qualification to `thunder.*` (and verify live DB columns first).
6. **Preserve Shared URL on Bot Interrupt (`src/lib/mobile/bot/share.ts`):** Store the pending shared URL in `pendingData` during `confirm_interrupt` so switching workflows continues seamlessly.
7. **Lazy-Load Settings Tabs & Optimize `teamHistory`:** Load inactive Settings tabs on demand and filter `activity_log_thunder` in SQL instead of fetching 2,000 rows in JS.

---

## K. Innovative Feature Opportunities (Free / Existing Integrations)

1. **Automated Campaign Wrap-Up Digest & Auto-Report:** When a campaign's `end_date` passes, auto-run `handleCampaignClosureSync`, generate a snapshot-locked `reports_thunder` + shareable link, and create a Calendar review reminder for the campaign POC. *(Reuses `reels-sync.ts`, `client-report.ts`, `reminders.ts`.)*
2. **Creator Rate Benchmarking & Negotiation Assistant:** Surface each creator's historical `rate_history_thunder` + `rate_stats` alongside their average CPV/CPE across past workspace campaigns inside the Deal detail & Quick Add views—zero external APIs needed. *(Reuses `rate_history_thunder`, `metrics.ts`.)*
3. **Searchable Influencer Picker & Campaign Summary in Thunder Bot:** Replace the 60-creator cap in `promptSelectInfluencerForReel` with server-backed search (reusing `searchInfluencers`) and add a lightweight `/status` or campaign progress check without reintroducing full campaign creation. *(Reuses `influencers.ts`, `campaigns.ts`.)*

---

## L. Prioritized Development Roadmap

| Phase | Focus | Key Deliverables |
|---|---|---|
| **Phase 1 — Security, Data Integrity & Bug Fixes (Immediate)** | Close critical security/DB/search bugs | Fix `wm_update_self` RLS escalation; enforce `role` in RLS & Server Actions; fix `forgot-password/reset` OTP attempt tracking + `send-otp` IP rate limit; fix `dashboard/search` `category` bug; audit/repair `0025`/`0026`/`0036` schema targets; trigger closure sync in `setCampaignStatus`. |
| **Phase 2 — Consolidation & Performance** | Remove duplication & speed up hot paths | Unify the 3 report pipelines into 1 configurable engine; remove legacy `smart-finder.ts` / `engine.ts` dead code & `dashboard-financial-overview.tsx`; lazy-load Settings tabs & optimize `teamHistory`; validate `workspaceId` in `POST /api/mobile/bot` & preserve shared URL on interrupt; remove 100/60 influencer dropdown caps. |
| **Phase 3 — High-Value Agency Workflows** | Client experience & finance automation | Tokenized shareable Client Report links (`/share/report/[token]`); Creator Self-Service Invoice & Reel Portal (`/creator-portal/[token]`); Workspace-Wide Finance & Payout Ledger with GST/TDS CSV export; search/filters on `/brands` & `/reports`. |
| **Phase 4 — Intelligence & Polish** | Scale & automation | Creator rate benchmarking & CPV/CPE history in Deal creation; automated campaign wrap-up digest; distributed rate limiting / sync locks (if scaling beyond single-region serverless). |
