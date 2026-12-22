-- Smart Influencer Finder staging table in `thunder` schema.

create table if not exists thunder.influencer_discovery_thunder (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  instagram_username text not null,
  instagram_user_id text,
  full_name text,
  biography text,
  followers_count bigint,
  following_count bigint,
  media_count integer,
  engagement_rate numeric(6,2),
  avg_reel_views bigint,
  profile_picture_url text,
  niche_tags text[] not null default '{}',
  city text,
  state text,
  discovery_source text not null default 'instagram_hashtag',
  matched_hashtags text[] not null default '{}',
  match_score integer not null default 0,
  match_reasons text[] not null default '{}',
  missing_fields text[] not null default '{}',
  location_verification_status text not null default 'unknown'
    check (location_verification_status in ('verified', 'needs_verification', 'unknown')),
  discovery_status text not null default 'discovered'
    check (discovery_status in ('discovered', 'saved', 'dismissed')),
  saved_influencer_id uuid references thunder.influencers_thunder(id) on delete set null,
  last_fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists influencer_discovery_workspace_username_idx
  on thunder.influencer_discovery_thunder (workspace_id, lower(instagram_username));

create index if not exists influencer_discovery_workspace_score_idx
  on thunder.influencer_discovery_thunder (workspace_id, match_score desc, last_fetched_at desc);

alter table thunder.influencer_discovery_thunder enable row level security;

create policy influencer_discovery_select on thunder.influencer_discovery_thunder
  for select to authenticated
  using ((select thunder_private.is_member(workspace_id)));

create policy influencer_discovery_insert on thunder.influencer_discovery_thunder
  for insert to authenticated
  with check ((select thunder_private.is_member(workspace_id)));

create policy influencer_discovery_update on thunder.influencer_discovery_thunder
  for update to authenticated
  using ((select thunder_private.is_member(workspace_id)))
  with check ((select thunder_private.is_member(workspace_id)));

create policy influencer_discovery_delete on thunder.influencer_discovery_thunder
  for delete to authenticated
  using ((select thunder_private.is_member(workspace_id)));

notify pgrst, 'reload schema';
