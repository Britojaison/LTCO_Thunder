-- Forward-only corrective migration for Phase 1 Security & Schema Repairs:
-- 1. Idempotently ensure columns from 0025/0026/0036 exist on thunder.*
-- 2. Add role-based helpers (member_role, has_role)
-- 3. Prevent self-role escalation in wm_update_self & protect last workspace owner
-- 4. Enforce fail-closed RBAC in RLS across workspace, team, and business tables

begin;

-- ── 1. Idempotent thunder.* column repairs ─────────────────────────────────
alter table thunder.import_jobs_thunder
  add column if not exists campaign_id uuid references thunder.campaigns_thunder(id) on delete set null;

alter table thunder.import_jobs_thunder
  add column if not exists campaign_name text;

alter table thunder.workspace_members_thunder
  add column if not exists previous_login_at timestamptz;

alter table thunder.workspace_members_thunder
  add column if not exists last_login_at timestamptz;

alter table thunder.workspace_members_thunder
  add column if not exists login_count integer not null default 0;

alter table thunder.deals_thunder
  add column if not exists email_status text not null default 'unknown';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'thunder.deals_thunder'::regclass
      and conname = 'deals_thunder_email_status_check'
  ) then
    alter table thunder.deals_thunder
      add constraint deals_thunder_email_status_check
      check (email_status in ('unknown', 'not_sent', 'sent'));
  end if;
end $$;

-- ── 2. Role-based RLS helpers ──────────────────────────────────────────────
create or replace function thunder_private.member_role(ws uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select m.role
  from thunder.workspace_members_thunder m
  where m.workspace_id = ws
    and m.user_id = (select auth.uid())
  limit 1;
$$;
revoke all on function thunder_private.member_role(uuid) from public;
grant execute on function thunder_private.member_role(uuid) to authenticated;

create or replace function thunder_private.has_role(ws uuid, allowed text[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from thunder.workspace_members_thunder m
    where m.workspace_id = ws
      and m.user_id = (select auth.uid())
      and m.role = any(allowed)
  );
$$;
revoke all on function thunder_private.has_role(uuid, text[]) from public;
grant execute on function thunder_private.has_role(uuid, text[]) to authenticated;

-- ── 3. Triggers preventing self-role escalation, protected field edits, & concurrent last-owner removal ──
create or replace function thunder_private.guard_workspace_member_role()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  acting_role text;
  other_owners integer;
begin
  -- Service role / postgres / migrations bypass auth.uid() checks when auth.uid() is null
  if (select auth.uid()) is null then
    return new;
  end if;

  if new.workspace_id is distinct from old.workspace_id
     or new.user_id is distinct from old.user_id
     or new.email is distinct from old.email
     or new.joined_at is distinct from old.joined_at then
    raise exception 'Protected membership fields (workspace_id, user_id, email, joined_at) cannot be modified.'
      using errcode = '42501';
  end if;

  if new.role is distinct from old.role then
    acting_role := thunder_private.member_role(old.workspace_id);
    if acting_role is distinct from 'owner' then
      raise exception 'Only workspace owners can change member roles.' using errcode = '42501';
    end if;
    if old.role = 'owner' and new.role <> 'owner' then
      -- Serialize concurrent owner demotions/deletions per workspace
      perform 1 from thunder.workspaces_thunder w where w.id = old.workspace_id for update;
      select count(*) into other_owners
      from thunder.workspace_members_thunder m
      where m.workspace_id = old.workspace_id
        and m.role = 'owner'
        and m.user_id <> old.user_id;
      if other_owners = 0 then
        raise exception 'Cannot demote the last workspace owner.' using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_workspace_member_role on thunder.workspace_members_thunder;
create trigger guard_workspace_member_role
  before update on thunder.workspace_members_thunder
  for each row execute function thunder_private.guard_workspace_member_role();

create or replace function thunder_private.mark_workspace_deleting()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform set_config('thunder.deleting_workspace_id', old.id::text, true);
  return old;
end;
$$;

drop trigger if exists mark_workspace_deleting on thunder.workspaces_thunder;
create trigger mark_workspace_deleting
  before delete on thunder.workspaces_thunder
  for each row execute function thunder_private.mark_workspace_deleting();

create or replace function thunder_private.guard_last_workspace_owner()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  other_owners integer;
begin
  if old.role = 'owner' then
    -- Allow cascade delete when the parent workspace is being deleted
    if current_setting('thunder.deleting_workspace_id', true) = old.workspace_id::text then
      return old;
    end if;

    perform 1 from thunder.workspaces_thunder w where w.id = old.workspace_id for update;
    if found then
      select count(*) into other_owners
      from thunder.workspace_members_thunder m
      where m.workspace_id = old.workspace_id
        and m.role = 'owner'
        and m.user_id <> old.user_id;
      if other_owners = 0 then
        raise exception 'Cannot remove the last workspace owner.' using errcode = '42501';
      end if;
    end if;
  end if;
  return old;
end;
$$;

drop trigger if exists guard_last_workspace_owner on thunder.workspace_members_thunder;
create trigger guard_last_workspace_owner
  before delete on thunder.workspace_members_thunder
  for each row execute function thunder_private.guard_last_workspace_owner();

-- ── 4. Tighten RLS policies on workspaces, members, invites ────────────────
drop policy if exists ws_update on thunder.workspaces_thunder;
create policy ws_update on thunder.workspaces_thunder for update to authenticated
  using ((select thunder_private.has_role(id, array['owner', 'admin'])))
  with check ((select thunder_private.has_role(id, array['owner', 'admin'])));

drop policy if exists wm_update_self on thunder.workspace_members_thunder;
create policy wm_update_self on thunder.workspace_members_thunder for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists wm_delete on thunder.workspace_members_thunder;
create policy wm_delete on thunder.workspace_members_thunder for delete to authenticated
  using (
    (select thunder_private.has_role(workspace_id, array['owner', 'admin']))
    and (
      role <> 'owner'
      or (select thunder_private.has_role(workspace_id, array['owner']))
    )
  );

drop policy if exists wi_all on thunder.workspace_invites_thunder;
drop policy if exists wi_select on thunder.workspace_invites_thunder;
drop policy if exists wi_insert on thunder.workspace_invites_thunder;
drop policy if exists wi_update on thunder.workspace_invites_thunder;
drop policy if exists wi_delete on thunder.workspace_invites_thunder;

create policy wi_select on thunder.workspace_invites_thunder for select to authenticated
  using ((select thunder_private.is_member(workspace_id)));
create policy wi_insert on thunder.workspace_invites_thunder for insert to authenticated
  with check ((select thunder_private.has_role(workspace_id, array['owner', 'admin'])));
create policy wi_update on thunder.workspace_invites_thunder for update to authenticated
  using ((select thunder_private.has_role(workspace_id, array['owner', 'admin'])))
  with check ((select thunder_private.has_role(workspace_id, array['owner', 'admin'])));
create policy wi_delete on thunder.workspace_invites_thunder for delete to authenticated
  using ((select thunder_private.has_role(workspace_id, array['owner', 'admin'])));

-- ── 5. Enforce writer roles (owner/admin/member) on core business tables ───
-- Drop any existing permissive INSERT/UPDATE/DELETE/ALL policies on each table
-- (preserving or ensuring SELECT is_member) so no legacy policy weakens RBAC.
do $$
declare
  tbl text;
  pol record;
  core_tables text[] := array[
    'pipeline_stages_thunder',
    'influencers_thunder',
    'brands_thunder',
    'campaigns_thunder',
    'deals_thunder',
    'contact_logs_thunder',
    'rate_history_thunder',
    'posts_thunder',
    'report_templates_thunder',
    'reports_thunder',
    'saved_searches_thunder',
    'import_mapping_templates_thunder',
    'import_jobs_thunder',
    'import_row_results_thunder',
    'import_audit_records_thunder'
  ];
begin
  foreach tbl in array core_tables loop
    if not exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'thunder'
        and c.table_name = tbl
        and c.column_name = 'workspace_id'
    ) then
      raise exception 'Required table thunder.% with column workspace_id is missing.', tbl;
    end if;

    for pol in
      select policyname
      from pg_policies
      where schemaname = 'thunder'
        and tablename = tbl
        and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    loop
      execute format('drop policy if exists %I on thunder.%I', pol.policyname, tbl);
    end loop;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'thunder' and tablename = tbl and cmd = 'SELECT'
    ) then
      execute format('create policy %I_select on thunder.%I for select to authenticated using ((select thunder_private.is_member(workspace_id)))', tbl, tbl);
    end if;

    execute format('create policy %I_insert on thunder.%I for insert to authenticated with check ((select thunder_private.has_role(workspace_id, array[''owner'', ''admin'', ''member''])))', tbl, tbl);
    execute format('create policy %I_update on thunder.%I for update to authenticated using ((select thunder_private.has_role(workspace_id, array[''owner'', ''admin'', ''member'']))) with check ((select thunder_private.has_role(workspace_id, array[''owner'', ''admin'', ''member''])))', tbl, tbl);
  end loop;
end $$;

-- Tables with full CRUD policies (block viewer from insert/update/delete)
do $$
declare
  tbl text;
  pol record;
  crud_tables text[] := array[
    'workspace_lists_thunder',
    'influencer_competitor_promotions_thunder',
    'metric_snapshots_thunder',
    'discovery_jobs',
    'discovered_profiles',
    'discovery_job_profiles',
    'import_mapping_knowledge_thunder',
    'calendar_items_thunder',
    'post_metric_overrides_thunder',
    'influencer_instagram_insights_thunder'
  ];
begin
  foreach tbl in array crud_tables loop
    if not exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'thunder'
        and c.table_name = tbl
        and c.column_name = 'workspace_id'
    ) then
      raise exception 'Required table thunder.% with column workspace_id is missing.', tbl;
    end if;

    for pol in
      select policyname
      from pg_policies
      where schemaname = 'thunder'
        and tablename = tbl
        and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    loop
      execute format('drop policy if exists %I on thunder.%I', pol.policyname, tbl);
    end loop;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'thunder' and tablename = tbl and cmd = 'SELECT'
    ) then
      execute format('create policy %I_select on thunder.%I for select to authenticated using ((select thunder_private.is_member(workspace_id)))', tbl, tbl);
    end if;

    execute format('create policy %I_insert on thunder.%I for insert to authenticated with check ((select thunder_private.has_role(workspace_id, array[''owner'', ''admin'', ''member''])))', tbl, tbl);
    execute format('create policy %I_update on thunder.%I for update to authenticated using ((select thunder_private.has_role(workspace_id, array[''owner'', ''admin'', ''member'']))) with check ((select thunder_private.has_role(workspace_id, array[''owner'', ''admin'', ''member''])))', tbl, tbl);
    execute format('create policy %I_delete on thunder.%I for delete to authenticated using ((select thunder_private.has_role(workspace_id, array[''owner'', ''admin'', ''member''])))', tbl, tbl);
  end loop;
end $$;

-- Restrict mobile bot conversation writes to non-viewers (still scoped to auth.uid() = user_id)
drop policy if exists mobile_bot_conv_insert_own on thunder.mobile_bot_conversations_thunder;
create policy mobile_bot_conv_insert_own on thunder.mobile_bot_conversations_thunder for insert to authenticated
  with check (
    auth.uid() = user_id
    and (select thunder_private.has_role(workspace_id, array['owner', 'admin', 'member']))
  );

drop policy if exists mobile_bot_conv_update_own on thunder.mobile_bot_conversations_thunder;
create policy mobile_bot_conv_update_own on thunder.mobile_bot_conversations_thunder for update to authenticated
  using (
    auth.uid() = user_id
    and (select thunder_private.has_role(workspace_id, array['owner', 'admin', 'member']))
  )
  with check (
    auth.uid() = user_id
    and (select thunder_private.has_role(workspace_id, array['owner', 'admin', 'member']))
  );

notify pgrst, 'reload schema';

commit;
