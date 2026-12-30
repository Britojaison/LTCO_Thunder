-- Phase 2.1 Quick Productivity Features:
-- 1. user_pinned_campaigns_thunder (per-user, per-workspace pinned campaigns)
-- 2. user_favourite_influencers_thunder (per-user, per-workspace favourite influencers)
-- 3. user_recent_views_thunder (per-user, per-workspace recently viewed campaigns/influencers/brands)

begin;

create table if not exists thunder.user_pinned_campaigns_thunder (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  campaign_id  uuid not null,
  pinned_at    timestamptz not null default now(),
  unique (workspace_id, user_id, campaign_id),
  foreign key (workspace_id, campaign_id)
    references thunder.campaigns_thunder (workspace_id, id) on delete cascade
);

create index if not exists user_pinned_campaigns_lookup_idx
  on thunder.user_pinned_campaigns_thunder (workspace_id, user_id, pinned_at desc);

alter table thunder.user_pinned_campaigns_thunder enable row level security;

drop policy if exists upc_own on thunder.user_pinned_campaigns_thunder;
create policy upc_own on thunder.user_pinned_campaigns_thunder
  for all to authenticated
  using (auth.uid() = user_id and (select thunder_private.is_member(workspace_id)))
  with check (auth.uid() = user_id and (select thunder_private.is_member(workspace_id)));

create table if not exists thunder.user_favourite_influencers_thunder (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  influencer_id uuid not null,
  created_at    timestamptz not null default now(),
  unique (workspace_id, user_id, influencer_id),
  foreign key (workspace_id, influencer_id)
    references thunder.influencers_thunder (workspace_id, id) on delete cascade
);

create index if not exists user_favourite_influencers_lookup_idx
  on thunder.user_favourite_influencers_thunder (workspace_id, user_id, created_at desc);

alter table thunder.user_favourite_influencers_thunder enable row level security;

drop policy if exists ufi_own on thunder.user_favourite_influencers_thunder;
create policy ufi_own on thunder.user_favourite_influencers_thunder
  for all to authenticated
  using (auth.uid() = user_id and (select thunder_private.is_member(workspace_id)))
  with check (auth.uid() = user_id and (select thunder_private.is_member(workspace_id)));

create table if not exists thunder.user_recent_views_thunder (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  entity_type  text not null check (entity_type in ('campaign', 'influencer', 'brand')),
  entity_id    uuid not null,
  viewed_at    timestamptz not null default now(),
  unique (workspace_id, user_id, entity_type, entity_id)
);

create index if not exists user_recent_views_lookup_idx
  on thunder.user_recent_views_thunder (workspace_id, user_id, viewed_at desc);

alter table thunder.user_recent_views_thunder enable row level security;

drop policy if exists urv_own on thunder.user_recent_views_thunder;
create policy urv_own on thunder.user_recent_views_thunder
  for all to authenticated
  using (auth.uid() = user_id and (select thunder_private.is_member(workspace_id)))
  with check (auth.uid() = user_id and (select thunder_private.is_member(workspace_id)));

notify pgrst, 'reload schema';

commit;
