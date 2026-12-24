-- Adaptive Smart Sync tracking columns on thunder.posts_thunder.
-- Job-level scheduler state lives in thunder.workspaces_thunder.settings->'reel_sync'.

alter table thunder.posts_thunder
  add column if not exists published_at timestamptz,
  add column if not exists last_synced_at timestamptz,
  add column if not exists last_sync_attempt_at timestamptz,
  add column if not exists next_sync_at timestamptz,
  add column if not exists sync_status text not null default 'scheduled',
  add column if not exists sync_retry_count integer not null default 0,
  add column if not exists sync_last_error text;

alter table thunder.posts_thunder
  drop constraint if exists posts_thunder_sync_status_check;

alter table thunder.posts_thunder
  add constraint posts_thunder_sync_status_check
  check (sync_status in ('scheduled', 'syncing', 'up_to_date', 'rate_limited', 'retry_pending', 'failed'));

create index if not exists posts_thunder_ws_next_sync_idx
  on thunder.posts_thunder (workspace_id, next_sync_at)
  where deleted_at is null;
