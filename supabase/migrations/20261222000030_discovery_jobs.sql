-- Automatic Influencer Discovery background jobs and discovered profiles in `thunder` schema.

create table if not exists thunder.discovery_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  created_by uuid not null,
  niche text[] not null default '{}',
  location text,
  keywords text,
  min_followers bigint,
  max_followers bigint,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'failed')),
  total_candidates integer not null default 0,
  processed_candidates integer not null default 0,
  eligible_count integer not null default 0,
  error_message text,
  diagnostics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists discovery_jobs_workspace_created_idx
  on thunder.discovery_jobs (workspace_id, created_at desc);

create table if not exists thunder.discovered_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  instagram_account_id text,
  instagram_username text not null,
  profile_url text not null,
  profile_image_url text,
  full_name text,
  bio text,
  followers_count bigint,
  engagement_rate numeric(6,2),
  avg_reel_views bigint,
  niche_tags text[] not null default '{}',
  city text,
  state text,
  discovery_source text not null,
  verification_status text not null default 'unverified'
    check (verification_status in ('verified', 'unverified', 'rejected', 'ineligible')),
  relevance_score integer not null default 0,
  match_reasons text[] not null default '{}',
  missing_fields text[] not null default '{}',
  saved_influencer_id uuid references thunder.influencers_thunder(id) on delete set null,
  last_fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists discovered_profiles_workspace_username_idx
  on thunder.discovered_profiles (workspace_id, lower(instagram_username));

create index if not exists discovered_profiles_workspace_score_idx
  on thunder.discovered_profiles (workspace_id, relevance_score desc, last_fetched_at desc);

create table if not exists thunder.discovery_job_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  job_id uuid not null references thunder.discovery_jobs(id) on delete cascade,
  profile_id uuid not null references thunder.discovered_profiles(id) on delete cascade,
  eligibility_status text not null default 'unverified'
    check (eligibility_status in ('eligible', 'unverified', 'rejected')),
  rejection_reason text,
  relevance_score integer not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists discovery_job_profiles_job_profile_idx
  on thunder.discovery_job_profiles (job_id, profile_id);

alter table thunder.discovery_jobs enable row level security;
alter table thunder.discovered_profiles enable row level security;
alter table thunder.discovery_job_profiles enable row level security;

create policy discovery_jobs_select on thunder.discovery_jobs
  for select to authenticated using ((select thunder_private.is_member(workspace_id)));
create policy discovery_jobs_insert on thunder.discovery_jobs
  for insert to authenticated with check ((select thunder_private.is_member(workspace_id)));
create policy discovery_jobs_update on thunder.discovery_jobs
  for update to authenticated
  using ((select thunder_private.is_member(workspace_id)))
  with check ((select thunder_private.is_member(workspace_id)));
create policy discovery_jobs_delete on thunder.discovery_jobs
  for delete to authenticated using ((select thunder_private.is_member(workspace_id)));

create policy discovered_profiles_select on thunder.discovered_profiles
  for select to authenticated using ((select thunder_private.is_member(workspace_id)));
create policy discovered_profiles_insert on thunder.discovered_profiles
  for insert to authenticated with check ((select thunder_private.is_member(workspace_id)));
create policy discovered_profiles_update on thunder.discovered_profiles
  for update to authenticated
  using ((select thunder_private.is_member(workspace_id)))
  with check ((select thunder_private.is_member(workspace_id)));
create policy discovered_profiles_delete on thunder.discovered_profiles
  for delete to authenticated using ((select thunder_private.is_member(workspace_id)));

create policy discovery_job_profiles_select on thunder.discovery_job_profiles
  for select to authenticated using ((select thunder_private.is_member(workspace_id)));
create policy discovery_job_profiles_insert on thunder.discovery_job_profiles
  for insert to authenticated with check ((select thunder_private.is_member(workspace_id)));
create policy discovery_job_profiles_update on thunder.discovery_job_profiles
  for update to authenticated
  using ((select thunder_private.is_member(workspace_id)))
  with check ((select thunder_private.is_member(workspace_id)));
create policy discovery_job_profiles_delete on thunder.discovery_job_profiles
  for delete to authenticated using ((select thunder_private.is_member(workspace_id)));

notify pgrst, 'reload schema';
