  -- Thunder Mobile Bot Phase 2: Per-user, per-workspace persistent conversation state (thunder schema)
create table if not exists thunder.mobile_bot_conversations_thunder (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  active_workflow  text,
  current_state    text not null default 'idle',
  pending_data     jsonb not null default '{}'::jsonb,
  history          jsonb not null default '[]'::jsonb,
  messages         jsonb not null default '[]'::jsonb,
  last_activity_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index if not exists mobile_bot_conv_ws_user_idx
  on thunder.mobile_bot_conversations_thunder (workspace_id, user_id);

alter table thunder.mobile_bot_conversations_thunder enable row level security;

drop policy if exists mobile_bot_conv_select on thunder.mobile_bot_conversations_thunder;
create policy mobile_bot_conv_select
  on thunder.mobile_bot_conversations_thunder
  for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from thunder.workspace_members_thunder m
      where m.workspace_id = mobile_bot_conversations_thunder.workspace_id
        and m.user_id = auth.uid()
    )
  );

drop policy if exists mobile_bot_conv_insert on thunder.mobile_bot_conversations_thunder;
create policy mobile_bot_conv_insert
  on thunder.mobile_bot_conversations_thunder
  for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from thunder.workspace_members_thunder m
      where m.workspace_id = mobile_bot_conversations_thunder.workspace_id
        and m.user_id = auth.uid()
    )
  );

drop policy if exists mobile_bot_conv_update on thunder.mobile_bot_conversations_thunder;
create policy mobile_bot_conv_update
  on thunder.mobile_bot_conversations_thunder
  for update
  using (
    auth.uid() = user_id
    and exists (
      select 1 from thunder.workspace_members_thunder m
      where m.workspace_id = mobile_bot_conversations_thunder.workspace_id
        and m.user_id = auth.uid()
    )
  );

grant select, insert, update on thunder.mobile_bot_conversations_thunder to authenticated;
grant all on thunder.mobile_bot_conversations_thunder to service_role;

notify pgrst, 'reload schema';
