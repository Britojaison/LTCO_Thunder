-- Thunder Calendar: lightweight to-dos, planning blocks, and campaign events in `thunder` schema.

create table if not exists thunder.calendar_items_thunder (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  campaign_id uuid,
  deal_id uuid,
  assigned_to uuid,
  item_type text not null default 'todo'
    check (item_type in ('todo', 'planning', 'content_deadline', 'campaign_event')),
  title text not null,
  due_date date not null,
  end_date date,
  due_time text,
  priority text not null default 'medium'
    check (priority in ('low', 'medium', 'high')),
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'completed')),
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_date is null or end_date >= due_date),
  foreign key (workspace_id, campaign_id)
    references thunder.campaigns_thunder (workspace_id, id) on delete set null (campaign_id),
  foreign key (workspace_id, deal_id)
    references thunder.deals_thunder (workspace_id, id) on delete set null (deal_id),
  foreign key (workspace_id, assigned_to)
    references thunder.workspace_members_thunder (workspace_id, user_id) on delete set null (assigned_to)
);

create index if not exists calendar_items_ws_date_idx
  on thunder.calendar_items_thunder (workspace_id, due_date)
  where deleted_at is null;

create index if not exists calendar_items_ws_campaign_idx
  on thunder.calendar_items_thunder (workspace_id, campaign_id)
  where deleted_at is null;

alter table thunder.calendar_items_thunder enable row level security;

create policy calendar_items_select on thunder.calendar_items_thunder
  for select to authenticated using ((select thunder_private.is_member(workspace_id)));
create policy calendar_items_insert on thunder.calendar_items_thunder
  for insert to authenticated with check ((select thunder_private.is_member(workspace_id)));
create policy calendar_items_update on thunder.calendar_items_thunder
  for update to authenticated
  using ((select thunder_private.is_member(workspace_id)))
  with check ((select thunder_private.is_member(workspace_id)));
create policy calendar_items_delete on thunder.calendar_items_thunder
  for delete to authenticated using ((select thunder_private.is_member(workspace_id)));

notify pgrst, 'reload schema';
