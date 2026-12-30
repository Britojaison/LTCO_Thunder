# Thunder SaaS — Phase 2 Productivity Feature Audit

**Audit Date:** 2026-12-30  
**Scope:** Read-only inspection of 37 productivity features across **Campaigns**, **Influencers**, **Reels**, **General Productivity**, and **Finance** (`src/`, `supabase/migrations/`).  
**Classification Legend:**
- **A:** Fully implemented — no action required.
- **B:** Partially implemented — improve existing feature.
- **C:** Backend available — frontend implementation needed.
- **D:** Not implemented — new feature required.
- **E:** Duplicate functionality — avoid implementation.

---

## Executive Summary

Out of the 37 inspected productivity features:
- **11 features are Class A (Fully implemented)** — including Campaign archiving, Campaign activity history, Quick status updates, Collaboration history, Price history, Global search (Dashboard), Personalized notifications (`RemindersBell` + `NavbarWarnings`), Payment reminders, Partial payments, Outstanding payment tracking, and Invoice tracking.
- **11 features are Class B / C (Partially implemented or Backend available)** — notably **Historical metric snapshots** (unmounted `SnapshotForm` in `snapshot-form.tsx`), **Influencer payment history** (`deals_thunder` already stores all payment columns, omitted in `influencerHistory()`), **Broken Reel link detection**, **Internal notes**, **Internal rating**, **Custom tags**, **Collaboration warnings**, **Duplicate profile detection**, **Saved filters**, **Undo deletion**, and **Bulk actions**.
- **15 features are Class D (Not implemented)** — including Pin/Duplicate campaigns, Campaign checklist, Favourite influencers, Recently worked with influencers, Reel growth tracking, Metric history charts, Performance milestones, Reel comparison, Trending Reels, Recently viewed records, Quick copy usernames/links, Keyboard shortcuts, and Campaign budget alerts.

---

## 1. Campaigns (8 Features)

| Feature | Exists | FE | BE | DB | Functional | Class | Evidence & Missing Functionality | Complexity / Value |
|---|---|---|---|---|---|---|---|---|
| **Pin campaigns** | No | No | No | No | No | **D** | Checked `campaigns_thunder`, `campaigns.ts`, `campaigns-browser.tsx`. Needs `is_pinned`/`pinned_at` (or per-user pin table), toggle action, and pin UI. | Low / Medium |
| **Duplicate campaigns** | No | No | No | N/A | No | **D** | `addFromPreviousAction` only copies deals into an existing campaign. Needs `duplicateCampaign` service/action + "Duplicate" UI button. | Low–Med / High |
| **Campaign archiving** | Yes | Yes | Yes | Yes | Yes | **A** | `campaigns_thunder.status` includes `'archived'`; `listCampaigns` excludes archived by default; `AutoSubmitSelect` & `TABS` filter support it. | — / High |
| **Campaign activity history** | Yes | Yes | Yes | Yes | Yes | **A** | `activity_log_thunder`, `campaignActivity()` (`campaigns.ts`), and `CampaignActivityCard` (`campaigns/[id]/campaign-activity-card.tsx`). | — / High |
| **Campaign checklist** | No | No | No | No | No | **D** | Generic `calendar_items_thunder` todos can link `campaign_id`, but no campaign checklist schema or UI exists on `/campaigns/[id]`. | Low–Med / Med–High |
| **Internal notes** | Partial | Partial | Partial | Partial | No | **B** | `calendar_items_thunder` (`item_type='note'`, `campaign_id`) + `ReminderDialog` exist, but `listMyReminders` (`reminders.ts`) scopes privately to `userId`. Missing shared campaign notes view on `/campaigns/[id]`. | Low / High |
| **Quick status updates** | Yes | Yes | Yes | Yes | Yes | **A** | `AutoSubmitSelect` on `/campaigns/[id]/page.tsx` -> `setStatusAction` -> `setCampaignStatus` (`campaigns.ts`) with lifecycle sync. | — / High |
| **Bulk actions** | No | No | No | N/A | No | **D** | No multi-select checkboxes or bulk archive/status/delete on `/campaigns`, `/campaigns/[id]`, or `/campaigns/[id]/deals`. | Medium / Medium |

---

## 2. Influencers (8 Features)

| Feature | Exists | FE | BE | DB | Functional | Class | Evidence & Missing Functionality | Complexity / Value |
|---|---|---|---|---|---|---|---|---|
| **Internal rating (1–5 stars)** | Partial | Partial | Yes | Yes | Partial | **B** | `influencers_thunder.{rating_reliability, rating_quality, rating_ease}` + `compute_fit_base()` trigger + `<select>` inputs in `influencer-form.tsx` + `X / 5` on `[id]/page.tsx`. Missing interactive star UI, directory badge, and rating filter/sort. | Low / Medium |
| **Custom tags** | Partial | Partial | Partial | Yes | Partial | **B** | `niche_tags[]` works end-to-end. `custom_fields` jsonb & `custom_field_defs_thunder` exist in DB/import (`pipeline.ts`) only, with no influencer profile/filter UI. | Medium / Med–High |
| **Favourite influencers** | No | No | No | No | No | **D** | No favourites column/table, toggle action, or filter in `influencers.ts` or `supabase/migrations/`. | Low / High |
| **Collaboration history** | Yes | Yes | Yes | Yes | Yes | **A** | `deals_thunder`, `influencerHistory()` (`influencers.ts`), "Campaign history" table on `[id]/page.tsx`, `Worked with us` badge & `worked_before` filter. | — / High |
| **Price history** | Yes | Yes | Yes | Yes | Yes | **A** | `rate_history_thunder` (auto-populated by `deal_rate_history()` trigger) + `rate_stats` rendered on `[id]/page.tsx` ("Rate history" & "Rates (latest paid)"). | — / High |
| **Collaboration warnings** | Partial | Partial | Yes | Yes | Partial | **B** | Blacklist banner/badge/blocking & 90-day `influencer_competitor_promotions_thunder` filter work. `quality_flags[]` is unused; no in-context competitor warning banner when adding to a campaign. | Low–Med / High |
| **Duplicate profile detection** | Partial | Partial | Partial | Yes | Partial | **B** | Exact handle dedupe (`influencers_handle_uq`, `findByHandle()`) + import `potential_duplicate` work. Trigram indexes (`influencers_name_trgm`) exist in DB, but no fuzzy duplicate finder/merge UI in `/influencers`. | Med–High / Medium |
| **Recently worked with influencers** | No | No | No | Partial | No | **D** | `p_sort = 'recent'` sorts by `created_at desc` ("Recently added"), not last deal date. Needs `last_worked_at` sort/filter in `search_influencers_thunder` & `FilterPanel`. | Low / High |

---

## 3. Reels (7 Features)

| Feature | Exists | FE | BE | DB | Functional | Class | Evidence & Missing Functionality | Complexity / Value |
|---|---|---|---|---|---|---|---|---|
| **Historical metric snapshots** | Partial | Partial | Yes | Yes | No | **B / C** | `metric_snapshots_thunder` (`24h`, `7d`, `30d`, `adhoc`) + `posts.ts` (`saveSnapshot`, `deleteSnapshot`) + `SnapshotForm` (`snapshot-form.tsx`) exist, **but `SnapshotForm` is NOT imported/rendered in `posts-section.tsx`**, and `/reels` only reads `post_latest_metrics_thunder`. | Low / High |
| **Reel growth tracking** | No | No | No | Partial | No | **D** | Timestamped `metric_snapshots_thunder` rows exist, but no delta/growth query or UI badge computes 24h/7d gains. | Medium / High |
| **Metric history charts** | No | No | No | Partial | No | **D** | `QuadrantScatterMatrix` (`reels-client.tsx`) is a static Views-vs-Likes scatter plot, not a time-series chart. Needs snapshot time-series loader + chart. | Medium / Med–High |
| **Performance milestones** | No | No | No | No | No | **D** | No milestone thresholds (10k/100k/1M views), sync detection, or badges exist. | Low–Med / Medium |
| **Reel comparison** | No | No | No | N/A | No | **D** | No side-by-side Reel comparison drawer/modal in `reels-client.tsx` or `performance-workspace.tsx`. | Medium / Medium |
| **Trending Reels** | No | Indirect | No | Partial | No | **D** | `reels-ranking.ts` classifies static `viral_winners` percentiles, not time-windowed growth velocity. | Medium / Med–High |
| **Broken Reel link detection** | Partial | Minimal | Partial | Yes | No | **B** | `posts_thunder.{sync_status, sync_retry_count, sync_last_error}` (`20261224000034`) tracks sync errors in `reels-sync.ts`, but no URL reachability/404 check or per-reel broken-link badge/fix UI exists in `/reels`. | Low–Med / Med–High |

---

## 4. General Productivity (8 Features)

| Feature | Exists | FE | BE | DB | Functional | Class | Evidence & Missing Functionality | Complexity / Value |
|---|---|---|---|---|---|---|---|---|
| **Global search** | Yes | Yes | Yes | Yes | Yes | **A** | `GET /api/dashboard/search` + `dashboard-greeting.tsx` (200ms debounce, grouped results). *(Optional enhancement: lift to `app-header.tsx` with `Cmd+K`.)* | — / High |
| **Recently viewed records** | No | No | No | No | No | **D** | No recent-views history in `localStorage` or DB. | Low / Medium |
| **Saved filters** | Partial | Partial | Yes | Yes | Partial | **B** | Fully implemented for Influencers (`saved_searches_thunder`, `saved-searches.ts`, `save-search-form.tsx`). Missing on Reels, Campaigns, Deals. | Low–Med / Medium |
| **Quick copy usernames and links** | No | No | N/A | N/A | No | **D** | Clipboard API only used for brand report text, audience connect URL, and team invite link; absent on `@handle` and Reel URLs. | Low / Med–High |
| **Keyboard shortcuts** | No | No | N/A | N/A | No | **D** | Only local `Escape`/`Enter` modal/input handlers exist; no `Cmd+K`, navigation chords, or shortcut help. | Low / Medium |
| **Undo deletion** | Partial | Partial | Partial | Yes | Partial | **B** | `deleted_at` exists on 7 core tables, but only `restoreInfluencerAction` + `/influencers/[id]` Restore button exist. No toast Undo or restore for Campaigns, Deals, Brands, Posts. | Low–Med / High |
| **Personalized notifications** | Yes | Yes | Yes | Yes | Yes | **A** | `RemindersBell` (`reminders-bell.tsx`, `reminders.ts`) + `NavbarWarnings` (`navbar-warnings.tsx`, `warnings.ts`) in `app-header.tsx`. | — / High |
| **Bulk actions** | Partial | Partial | Partial | Yes | Partial | **B** | Implemented on `/influencers` (`bulk-instagram-refresh.tsx`) & `/influencers/finder`. Missing on Reels, Campaigns, Deals. | Medium / High |

---

## 5. Finance (6 Features)

| Feature | Exists | FE | BE | DB | Functional | Class | Evidence & Missing Functionality | Complexity / Value |
|---|---|---|---|---|---|---|---|---|
| **Payment reminders** | Yes | Yes | Yes | Yes | Yes | **A** | Surfaced in `NavbarWarnings`, `DashboardPage`, `Calendar` (`pay-expected-*`), and `RemindersBell`. | — / High |
| **Partial payments** | Yes | Yes | Yes | Yes | Yes | **A** | `deals_thunder.{amount_paid, payment_status}`, `PaymentForm` (`payment-form.tsx`), `derivePaymentStatus` (`deals.ts`), and `partly_paid` filters/badges. | — / High |
| **Outstanding payment tracking** | Yes | Yes | Yes | Yes | Yes | **A** | `Balance due` in `PaymentForm`, pending/overdue totals on Dashboard & `NavbarWarnings`, `Calendar` unpaid events, and `listDeals` filters. | — / High |
| **Invoice tracking** | Yes | Yes | Yes | Yes | Yes | **A** | `deals_thunder.{invoice_amount, gst_amount, tds_amount, invoice_path}`, `FileField` storage upload, `InvoiceLinkControl` (`invoice-link-control.tsx`). | — / High |
| **Campaign budget alerts** | No | No | No | No | No | **D** | `campaigns_thunder.budget` was intentionally dropped in `20261119000006_campaign_financials.sql`. | Low–Med / Medium |
| **Influencer payment history** | Partial | Partial | Partial | Yes | No | **B** | `deals_thunder` already stores `payment_status`, `amount_paid`, `paid_on`, `payment_due_date`, `invoice_path`, but `influencerHistory()` (`influencers.ts`) only selects `payout` and `[id]/page.tsx` omits payment status/paid/invoice columns. | Low / High |

---

## Prioritized Phase 2 Productivity Recommendations (Missing & Incomplete Only)

All recommendations below **reuse existing tables and services** with zero paid APIs and zero duplication of Class **A** features:

### Priority 1 — Quick Wins (High Value, Low Complexity, Existing DB/Backend)
1. **Surface Influencer Payment History on `/influencers/[id]` (`B`):** Extend `influencerHistory()` in `src/lib/services/influencers.ts` to select `payment_status, amount_paid, paid_on, payment_due_date, invoice_path` from `deals_thunder` and render payment status, paid/pending totals, and invoice links in `[id]/page.tsx`.
2. **Mount Historical Metric Snapshots UI (`B/C`):** Wire the existing `SnapshotForm` and `DeleteSnapshotButton` (`snapshot-form.tsx`) + a per-post snapshot timeline into `posts-section.tsx` and `/reels` detail view, reusing `metric_snapshots_thunder` and `posts.ts`.
3. **Quick Copy Usernames & Reel Links (`D`):** Add a reusable copy-to-clipboard button component for `@handle` and Reel/profile URLs across `/influencers`, `/reels`, and `/campaigns/[id]/deals`.
4. **Shared Campaign Internal Notes (`B`):** Add an `internal_notes` column (or workspace-visible `scope` on `calendar_items_thunder` notes) and a compact Internal Notes card on `/campaigns/[id]/page.tsx`, reusing `campaigns.ts` / `reminders.ts`.
5. **Recently Worked With & Favourite Influencers (`D`):** Add a "Recently worked with" sort/filter using `MAX(deals_thunder.created_at)` in `search_influencers_thunder` + a lightweight `influencer_favourites` toggle/filter.

### Priority 2 — Core Workflow Productivity (High Value, Low–Medium Complexity)
6. **Duplicate Campaigns (`D`):** Add `duplicateCampaign()` in `src/lib/services/campaigns.ts` (cloning campaign metadata, deliverables, and optionally deal roster without payments/posts) + "Duplicate" button on `/campaigns/[id]`.
7. **Toast Undo & Multi-Entity Soft-Delete Restore (`B`):** Add `restoreCampaign`, `restoreDeal`, `restoreBrand`, `restorePost` using existing `deleted_at` columns and surface an "Undo" toast after delete/bulk-delete actions.
8. **Broken Reel Link Detection & Status UI (`B`):** Surface `posts_thunder.sync_last_error` / `sync_status` per Reel in `reels-client.tsx` with a "Broken / Needs attention" filter and inline "Edit URL" fix action.
9. **Lift Global Search to Header + `Cmd+K` & Recently Viewed (`A`→`B` / `D`):** Move the existing `/api/dashboard/search` trigger into `app-header.tsx` with `Cmd+K`/`Ctrl+K` and a client-side `localStorage` "Recently viewed" section.
10. **Bulk Actions for Reels, Campaigns & Deals (`B`):** Extend the `InfluencersDirectoryProvider` multi-select pattern to `/reels` (bulk refresh, delete, export), `/campaigns` (bulk archive/status), and `/campaigns/[id]/deals` (bulk stage/payment status).

### Priority 3 — Analytics & Polish (Medium Complexity)
11. **Reel Growth Tracking, Metric History Charts & Trending Reels (`D`):** Compute 24h/7d metric deltas from `metric_snapshots_thunder` to power growth badges, per-reel time-series charts, and velocity-based Trending Reels.
12. **Extend Saved Filters to Reels & Campaigns (`B`):** Add a `scope` column to `saved_searches_thunder` and reuse `saved-searches.ts` on `/reels` and `/campaigns`.
13. **Upgrade Internal Ratings to Interactive Stars + Rating Filter & Wire `custom_fields` (`B`):** Replace `<select>` ratings with 1–5 star widgets, add rating filter/sort, and expose `custom_field_defs_thunder` / `custom_fields` on influencer profiles.
14. **Campaign Checklist, Pin Campaigns, Reel Comparison, Performance Milestones & Fuzzy Duplicate Merge (`D` / `B`):** Implement as modular Phase 2 enhancements once Priorities 1–2 are complete.
