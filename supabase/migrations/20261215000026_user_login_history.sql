alter table thunder.workspace_members_thunder
  add column if not exists previous_login_at timestamptz;

alter table thunder.workspace_members_thunder
  add column if not exists last_login_at timestamptz;

alter table thunder.workspace_members_thunder
  add column if not exists login_count integer not null default 0;

notify pgrst, 'reload schema';
