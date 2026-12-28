-- Instagram Audience Insights connection & cached demographics per workspace influencer.
-- Stores encrypted OAuth tokens server-side and latest aggregated insights JSONB (no daily snapshots).

create table if not exists thunder.influencer_instagram_insights_thunder (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  influencer_id uuid not null,
  ig_account_id text,
  ig_username text,
  connection_status text not null default 'not_connected'
    check (connection_status in (
      'not_connected',
      'awaiting_authorization',
      'connected',
      'syncing',
      'insights_unavailable',
      'rate_limited',
      'authorization_expired',
      'disconnected'
    )),
  sync_status text not null default 'scheduled'
    check (sync_status in (
      'scheduled',
      'syncing',
      'up_to_date',
      'rate_limited',
      'retry_pending',
      'failed'
    )),
  encrypted_access_token text,
  token_expires_at timestamptz,
  connect_token_hash text,
  connect_expires_at timestamptz,
  insights jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  next_sync_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, influencer_id),
  constraint influencer_ig_insights_influencer_fk
    foreign key (workspace_id, influencer_id)
    references thunder.influencers_thunder (workspace_id, id)
    on delete cascade
);

create index if not exists influencer_ig_insights_next_sync_idx
  on thunder.influencer_instagram_insights_thunder (next_sync_at)
  where connection_status in ('connected', 'insights_unavailable', 'rate_limited');

create index if not exists influencer_ig_insights_connect_token_idx
  on thunder.influencer_instagram_insights_thunder (connect_token_hash)
  where connect_token_hash is not null;

alter table thunder.influencer_instagram_insights_thunder enable row level security;

do $$ begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'thunder'
      and tablename = 'influencer_instagram_insights_thunder'
      and policyname = 'Workspace members manage audience insights'
  ) then
    create policy "Workspace members manage audience insights"
      on thunder.influencer_instagram_insights_thunder
      for all
      to authenticated
      using (
        workspace_id in (
          select workspace_id
          from thunder.workspace_members_thunder
          where user_id = auth.uid()
        )
      )
      with check (
        workspace_id in (
          select workspace_id
          from thunder.workspace_members_thunder
          where user_id = auth.uid()
        )
      );
  end if;
end $$;
