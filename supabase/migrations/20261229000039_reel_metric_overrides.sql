-- Per-metric manual overrides for Reel/post performance metrics.
-- Preserves original Instagram API snapshot values separately in metric_snapshots_thunder
-- and tracks original_api_value, manual_override, updated_by, and updated_at per metric.
create table if not exists thunder.post_metric_overrides_thunder (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  post_id            uuid not null references thunder.posts_thunder(id) on delete cascade,
  metric_name        text not null check (
    metric_name in ('views', 'likes', 'comments', 'shares', 'saves', 'reposts', 'reach', 'engagement_rate')
  ),
  original_api_value numeric(14, 4),
  manual_override    numeric(14, 4),
  updated_by         uuid references auth.users(id),
  updated_at         timestamptz not null default now(),
  unique (workspace_id, post_id, metric_name)
);

create index if not exists post_metric_overrides_ws_post_idx
  on thunder.post_metric_overrides_thunder (workspace_id, post_id);

alter table thunder.post_metric_overrides_thunder enable row level security;

drop policy if exists post_metric_overrides_select on thunder.post_metric_overrides_thunder;
create policy post_metric_overrides_select
  on thunder.post_metric_overrides_thunder
  for select to authenticated
  using ((select thunder_private.is_member(workspace_id)));

drop policy if exists post_metric_overrides_insert on thunder.post_metric_overrides_thunder;
create policy post_metric_overrides_insert
  on thunder.post_metric_overrides_thunder
  for insert to authenticated
  with check ((select thunder_private.is_member(workspace_id)));

drop policy if exists post_metric_overrides_update on thunder.post_metric_overrides_thunder;
create policy post_metric_overrides_update
  on thunder.post_metric_overrides_thunder
  for update to authenticated
  using ((select thunder_private.is_member(workspace_id)))
  with check ((select thunder_private.is_member(workspace_id)));

drop policy if exists post_metric_overrides_delete on thunder.post_metric_overrides_thunder;
create policy post_metric_overrides_delete
  on thunder.post_metric_overrides_thunder
  for delete to authenticated
  using ((select thunder_private.is_member(workspace_id)));

grant select, insert, update, delete on thunder.post_metric_overrides_thunder to authenticated;
grant all on thunder.post_metric_overrides_thunder to service_role;

notify pgrst, 'reload schema';
