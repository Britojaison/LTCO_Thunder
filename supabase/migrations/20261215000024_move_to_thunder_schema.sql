-- Move all Thunder tables, views, and RPC functions from `public` into a dedicated `thunder` schema.
-- `thunder_private` remains unexposed for internal triggers, RLS helpers, and cron jobs.

begin;

create schema if not exists thunder;

-- 1. Move all *_thunder base tables from public -> thunder
do $$
declare
  r record;
begin
  for r in
    select table_name
    from information_schema.tables
    where table_schema = 'public'
      and table_type = 'BASE TABLE'
      and table_name like '%\_thunder' escape '\'
    order by table_name
  loop
    execute format('alter table public.%I set schema thunder', r.table_name);
  end loop;
end $$;

-- 2. Move all *_thunder views from public -> thunder
do $$
declare
  r record;
begin
  for r in
    select table_name
    from information_schema.views
    where table_schema = 'public'
      and table_name like '%\_thunder' escape '\'
    order by table_name
  loop
    execute format('alter view public.%I set schema thunder', r.table_name);
  end loop;
end $$;

-- 3. Move all *_thunder functions from public -> thunder
do $$
declare
  r record;
begin
  for r in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.proname like '%\_thunder%' escape '\'
    order by p.proname
  loop
    execute format('alter function public.%I(%s) set schema thunder', r.proname, r.args);
  end loop;
end $$;

-- 4. Update function bodies that previously qualified `public.*_thunder` to use `thunder.*_thunder`

create or replace function thunder.accept_invite_thunder(p_token text, p_full_name text default null::text)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  uid   uuid := (select auth.uid());
  email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  inv   thunder.workspace_invites_thunder;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into inv from thunder.workspace_invites_thunder
  where token = p_token and accepted_at is null and expires_at > now()
  for update;

  if inv.id is null then
    raise exception 'invite not found or expired' using errcode = 'P0002';
  end if;
  if lower(inv.email) <> email then
    raise exception 'invite was sent to a different email' using errcode = '42501';
  end if;

  insert into thunder.workspace_members_thunder (workspace_id, user_id, full_name, email)
  values (inv.workspace_id, uid, nullif(trim(p_full_name), ''), email)
  on conflict (workspace_id, user_id) do nothing;

  update thunder.workspace_invites_thunder set accepted_at = now() where id = inv.id;
  return inv.workspace_id;
end;
$function$;

create or replace function thunder.approve_registration_thunder(p_pending_id uuid)
 returns uuid
 language plpgsql
 set search_path to ''
as $function$
declare
  p thunder.pending_influencers_thunder;
  v_handle text;
  v_id uuid;
begin
  select * into p from thunder.pending_influencers_thunder where id = p_pending_id and status = 'pending' for update;
  if p.id is null then
    raise exception 'registration not found or already reviewed' using errcode = 'P0002';
  end if;

  v_handle := lower(regexp_replace(coalesce(p.payload->>'handle', ''), '^@|\s', '', 'g'));
  select i.id into v_id from thunder.influencers_thunder i
  where i.workspace_id = p.workspace_id and i.handle = v_handle and i.deleted_at is null;

  if v_id is null then
    insert into thunder.influencers_thunder (
      workspace_id, name, handle, city, state, languages, gender, phone, email, whatsapp,
      followers, avg_reel_views, niche_tags, formats, rate_reel, rate_story, open_to_barter, source, created_by)
    values (
      p.workspace_id,
      coalesce(nullif(trim(p.payload->>'name'), ''), v_handle),
      v_handle,
      nullif(trim(p.payload->>'city'), ''),
      nullif(trim(p.payload->>'state'), ''),
      coalesce(array(select jsonb_array_elements_text(p.payload->'languages')), '{}'),
      nullif(p.payload->>'gender', ''),
      nullif(trim(p.payload->>'phone'), ''),
      nullif(trim(p.payload->>'email'), ''),
      nullif(trim(p.payload->>'whatsapp'), ''),
      nullif(p.payload->>'followers', '')::int,
      nullif(p.payload->>'avg_reel_views', '')::int,
      coalesce(array(select lower(jsonb_array_elements_text(p.payload->'niche_tags'))), '{}'),
      coalesce(array(select lower(jsonb_array_elements_text(p.payload->'formats'))), '{}'),
      nullif(p.payload->>'rate_reel', '')::numeric,
      nullif(p.payload->>'rate_story', '')::numeric,
      coalesce((p.payload->>'open_to_barter')::boolean, false),
      'self_registration',
      (select auth.uid()))
    returning id into v_id;
  end if;

  update thunder.pending_influencers_thunder
  set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now(), influencer_id = v_id
  where id = p.id;
  return v_id;
end;
$function$;

create or replace function thunder.create_workspace_thunder(p_name text, p_full_name text default null::text)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  uid   uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  ws    uuid;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from thunder.access_allowlist_thunder a where a.email = v_email) then
    raise exception 'This email is not approved to create a Thunder workspace. Ask an existing member for an invite.'
      using errcode = '42501';
  end if;

  insert into thunder.workspaces_thunder (name) values (trim(p_name)) returning id into ws;

  insert into thunder.workspace_members_thunder (workspace_id, user_id, full_name, email)
  values (ws, uid, nullif(trim(p_full_name), ''), v_email);

  insert into thunder.pipeline_stages_thunder (workspace_id, name, position, kind)
  select ws, s.name, s.pos, s.kind
  from (values
    ('Shortlisted', 1, 'open'), ('Contacted', 2, 'open'), ('Negotiating', 3, 'open'),
    ('Confirmed', 4, 'open'), ('Content review', 5, 'open'), ('Posted', 6, 'open'),
    ('Data collected', 7, 'open'), ('Paid', 8, 'done'), ('Dropped', 9, 'dropped')
  ) as s(name, pos, kind);

  insert into thunder.workspace_lists_thunder (workspace_id, list_type, value, position)
  select ws, l.t, l.v, l.p
  from (values
    ('content_style','Comedy',1), ('content_style','Review',2), ('content_style','Vlog',3), ('content_style','Aesthetic',4),
    ('format','Reel',1), ('format','Story',2), ('format','Carousel',3), ('format','Collab post',4),
    ('language','Tamil',1), ('language','Telugu',2), ('language','Kannada',3), ('language','Malayalam',4),
    ('language','Hindi',5), ('language','English',6)
  ) as l(t, v, p);

  return ws;
end;
$function$;

create or replace function thunder.invite_info_thunder(p_token text)
 returns table(workspace_name text, email text, status text)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select w.name, i.email,
    case when i.accepted_at is not null then 'accepted'
         when i.expires_at <= now() then 'expired'
         else 'open' end
  from thunder.workspace_invites_thunder i
  join thunder.workspaces_thunder w on w.id = i.workspace_id and w.deleted_at is null
  where i.token = p_token;
$function$;

create or replace function thunder.my_pending_invites_thunder()
 returns table(token text, workspace_name text, invited_at timestamp with time zone)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select i.token, w.name, i.created_at
  from thunder.workspace_invites_thunder i
  join thunder.workspaces_thunder w on w.id = i.workspace_id and w.deleted_at is null
  where lower(i.email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
    and i.accepted_at is null
    and i.expires_at > now()
    and not exists (
      select 1 from thunder.workspace_members_thunder m
      where m.workspace_id = i.workspace_id and m.user_id = (select auth.uid()))
  order by i.created_at desc;
$function$;

create or replace function thunder.recompute_fit_scores_thunder(p_workspace_id uuid)
 returns void
 language sql
 set search_path to ''
as $function$
  update thunder.influencers_thunder set updated_at = updated_at where workspace_id = p_workspace_id;
$function$;

create or replace function thunder.registration_form_info_thunder(p_form_token text)
 returns text
 language sql
 stable security definer
 set search_path to ''
as $function$
  select w.name from thunder.workspaces_thunder w where w.form_token = p_form_token and w.deleted_at is null;
$function$;

create or replace function thunder.search_influencers_thunder(p_workspace_id uuid, p_filters jsonb default '{}'::jsonb, p_sort text default 'fit'::text, p_limit integer default 50, p_offset integer default 0)
 returns table(id uuid, name text, handle text, city text, state text, languages text[], niche_tags text[], formats text[], gender text, followers integer, avg_reel_views integer, engagement_rate numeric, rate_reel numeric, rate_story numeric, rate_carousel numeric, rate_collab numeric, is_blacklisted boolean, worked_before boolean, fit_score numeric, total_count bigint)
 language plpgsql
 stable
 set search_path to ''
as $function$
#variable_conflict use_column
declare
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_q text := nullif(trim(f->>'q'), '');
  v_niches text[] := case when jsonb_typeof(f->'niches') = 'array' and jsonb_array_length(f->'niches') > 0
                          then array(select lower(x) from jsonb_array_elements_text(f->'niches') x) end;
  v_cities text[] := case when jsonb_typeof(f->'cities') = 'array' and jsonb_array_length(f->'cities') > 0
                          then array(select lower(x) from jsonb_array_elements_text(f->'cities') x) end;
  v_states text[] := case when jsonb_typeof(f->'states') = 'array' and jsonb_array_length(f->'states') > 0
                          then array(select lower(x) from jsonb_array_elements_text(f->'states') x) end;
  v_langs text[] := case when jsonb_typeof(f->'languages') = 'array' and jsonb_array_length(f->'languages') > 0
                         then array(select lower(x) from jsonb_array_elements_text(f->'languages') x) end;
  v_formats text[] := case when jsonb_typeof(f->'formats') = 'array' and jsonb_array_length(f->'formats') > 0
                           then array(select lower(x) from jsonb_array_elements_text(f->'formats') x) end;
  v_gender text := nullif(f->>'gender', '');
  v_fmin int := (f->>'followers_min')::int;
  v_fmax int := (f->>'followers_max')::int;
  v_ermin numeric := (f->>'er_min')::numeric;
  v_ermax numeric := (f->>'er_max')::numeric;
  v_rfmt text := coalesce(nullif(f->>'rate_format', ''), 'reel');
  v_rmin numeric := (f->>'rate_min')::numeric;
  v_rmax numeric := (f->>'rate_max')::numeric;
  v_worked boolean := (f->>'worked_before')::boolean;
  v_incl_bl boolean := coalesce((f->>'include_blacklisted')::boolean, false);
  v_comp_brand uuid := nullif(f->>'competitor_brand_id', '')::uuid;
  v_comp_days int := coalesce((f->>'competitor_days')::int, 90);
  v_competitors text[];
  v_wn numeric := (thunder_private.fit_weights(p_workspace_id)->>'niche')::numeric;
begin
  if v_comp_brand is not null then
    select array(select lower(c) from unnest(b.competitor_brands) c) into v_competitors
    from thunder.brands_thunder b where b.workspace_id = p_workspace_id and b.id = v_comp_brand;
  end if;

  return query
  with base as (
    select i.*,
      exists (select 1 from thunder.deals_thunder d
              where d.workspace_id = i.workspace_id and d.influencer_id = i.id and d.deleted_at is null) as worked,
      case v_rfmt when 'story' then i.rate_story when 'carousel' then i.rate_carousel
                  when 'collab' then i.rate_collab else i.rate_reel end as rate_sel,
      case when v_niches is null then null
           else (select count(*) from unnest(v_niches) n where n = any (array(select lower(t) from unnest(i.niche_tags) t)))::numeric
                / cardinality(v_niches) end as niche_match
    from thunder.influencers_thunder i
    where i.workspace_id = p_workspace_id
      and i.deleted_at is null
      and (v_incl_bl or not i.is_blacklisted)
      and (v_q is null or i.name ilike '%' || v_q || '%' or i.handle ilike '%' || ltrim(lower(v_q), '@') || '%')
      and (v_niches is null or array(select lower(t) from unnest(i.niche_tags) t) && v_niches)
      and (v_cities is null or lower(i.city) = any (v_cities))
      and (v_states is null or lower(i.state) = any (v_states))
      and (v_langs is null or array(select lower(t) from unnest(i.languages) t) && v_langs)
      and (v_formats is null or array(select lower(t) from unnest(i.formats) t) && v_formats)
      and (v_gender is null or i.gender = v_gender)
      and (v_fmin is null or i.followers >= v_fmin)
      and (v_fmax is null or i.followers <= v_fmax)
      and (v_ermin is null or i.engagement_rate >= v_ermin)
      and (v_ermax is null or i.engagement_rate <= v_ermax)
      and (v_competitors is null or cardinality(v_competitors) = 0 or not exists (
            select 1 from thunder.influencer_competitor_promotions_thunder p
            where p.workspace_id = i.workspace_id and p.influencer_id = i.id
              and lower(p.brand_name) = any (v_competitors)
              and p.promoted_on >= current_date - v_comp_days))
  ),
  scored as (
    select b.*,
      round(case
        when b.niche_match is null then b.fit_base_score
        else (coalesce(b.fit_base_score * b.fit_base_weight, 0) + 100 * v_wn * b.niche_match)
             / nullif(coalesce(b.fit_base_weight, 0) + v_wn, 0)
      end, 0) as fit
    from base b
    where (v_rmin is null or b.rate_sel >= v_rmin)
      and (v_rmax is null or b.rate_sel <= v_rmax)
      and (v_worked is null or b.worked = v_worked)
  )
  select s.id, s.name, s.handle, s.city, s.state, s.languages, s.niche_tags, s.formats, s.gender,
         s.followers, s.avg_reel_views, s.engagement_rate, s.rate_reel, s.rate_story, s.rate_carousel,
         s.rate_collab, s.is_blacklisted, s.worked, s.fit, count(*) over ()
  from scored s
  order by
    case when p_sort = 'followers' then s.followers end desc nulls last,
    case when p_sort = 'er'        then s.engagement_rate end desc nulls last,
    case when p_sort = 'rate'      then s.rate_sel end asc nulls last,
    case when p_sort = 'recent'    then s.created_at end desc,
    s.fit desc nulls last,
    s.followers desc nulls last,
    s.id
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end;
$function$;

create or replace function thunder.submit_registration_thunder(p_form_token text, p_payload jsonb, p_consent boolean)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  ws uuid;
begin
  if p_consent is not true then
    raise exception 'consent is required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_payload) <> 'object' or length(p_payload::text) > 20000 then
    raise exception 'invalid payload' using errcode = '22023';
  end if;

  select id into ws from thunder.workspaces_thunder
  where form_token = p_form_token and deleted_at is null;
  if ws is null then
    raise exception 'form not found' using errcode = 'P0002';
  end if;

  insert into thunder.pending_influencers_thunder (workspace_id, payload, consent)
  values (ws, p_payload, true);
end;
$function$;

-- 5. Update thunder_private functions to reference `thunder.*_thunder`

create or replace function thunder_private.deal_default_stage()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.stage_id is null then
    select s.id into new.stage_id
    from thunder.pipeline_stages_thunder s
    where s.workspace_id = new.workspace_id and s.deleted_at is null
    order by s.position
    limit 1;
  end if;
  return new;
end;
$function$;

create or replace function thunder_private.deal_rate_history()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  fmt text;
begin
  if tg_op = 'UPDATE' and old.payout is not distinct from new.payout and old.deliverables = new.deliverables then
    return new;
  end if;
  delete from thunder.rate_history_thunder where workspace_id = new.workspace_id and deal_id = new.id;
  if new.payout is null then return new; end if;

  select case when count(distinct d->>'format') = 1 and sum(coalesce((d->>'count')::int, 1)) = 1
              then min(d->>'format') else 'bundle' end
    into fmt
  from jsonb_array_elements(new.deliverables) d;

  insert into thunder.rate_history_thunder (workspace_id, influencer_id, format, amount, campaign_id, deal_id)
  values (new.workspace_id, new.influencer_id, coalesce(fmt, 'bundle'), new.payout, new.campaign_id, new.id);
  return new;
end;
$function$;

create or replace function thunder_private.fit_weights(ws uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object(
    'niche',       coalesce((w.settings->'fit_weights'->>'niche')::numeric, 25),
    'engagement',  coalesce((w.settings->'fit_weights'->>'engagement')::numeric, 25),
    'cost',        coalesce((w.settings->'fit_weights'->>'cost')::numeric, 25),
    'performance', coalesce((w.settings->'fit_weights'->>'performance')::numeric, 25)
  )
  from thunder.workspaces_thunder w where w.id = ws;
$function$;

create or replace function thunder_private.is_member(ws uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (
    select 1 from thunder.workspace_members_thunder m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$function$;

create or replace function thunder_private.log_activity()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  ws uuid;
  act text := lower(tg_op);
begin
  ws := case when tg_table_name = 'workspaces_thunder' then (r->>'id')::uuid
             else (r->>'workspace_id')::uuid end;

  if tg_op = 'UPDATE' then
    if (o->>'deleted_at') is null and (n->>'deleted_at') is not null then act := 'delete';
    elsif (o->>'deleted_at') is not null and (n->>'deleted_at') is null then act := 'restore';
    end if;
  elsif tg_op = 'DELETE' then
    act := 'hard_delete';
  end if;

  insert into thunder.activity_log_thunder (workspace_id, actor_id, action, table_name, record_id, before, after)
  values (ws, (select auth.uid()), act, tg_table_name,
          coalesce(r->>'id', r->>'user_id'), o, n);

  return coalesce(new, old);
end;
$function$;

create or replace function thunder_private.purge_soft_deleted()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  t text;
begin
  -- children first so foreign keys are satisfied
  foreach t in array array[
    'posts_thunder','deals_thunder','report_templates_thunder','campaigns_thunder','brands_thunder','influencers_thunder',
    'saved_searches_thunder','custom_field_defs_thunder','pipeline_stages_thunder'
  ] loop
    begin
      execute format('delete from thunder.%I where deleted_at < now() - interval ''30 days''', t);
    exception when foreign_key_violation then
      raise notice 'purge skipped rows in % still referenced', t;
    end;
  end loop;
end;
$function$;

create or replace function thunder_private.refresh_influencer_rates(p_ws uuid, p_influencer uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  stats jsonb := '{}'::jsonb;
  r record;
  lastrow record;
begin
  for r in
    with eligible as (
      select d.deliverables->0->>'format' as fmt,
             round(d.payout / greatest(coalesce((d.deliverables->0->>'count')::int, 1), 1)) as unit_rate,
             coalesce(d.posting_date, d.created_at::date) as on_date,
             d.created_at
      from thunder.deals_thunder d
      left join thunder.pipeline_stages_thunder s on s.workspace_id = d.workspace_id and s.id = d.stage_id
      where d.workspace_id = p_ws and d.influencer_id = p_influencer
        and d.deleted_at is null and d.payout is not null
        and coalesce(s.kind, 'open') <> 'dropped'
        and jsonb_array_length(d.deliverables) = 1
        and d.deliverables->0->>'format' in ('reel', 'story', 'carousel', 'collab')
    )
    select distinct on (fmt) fmt, unit_rate, on_date,
           count(*) over (partition by fmt) as n
    from eligible
    order by fmt, on_date desc, created_at desc
  loop
    stats := stats || jsonb_build_object(r.fmt, jsonb_build_object('latest', r.unit_rate, 'on', r.on_date, 'deals', r.n));
  end loop;

  select d.payout as latest_payout, coalesce(d.posting_date, d.created_at::date) as on_date,
         count(*) over () as n
    into lastrow
  from thunder.deals_thunder d
  left join thunder.pipeline_stages_thunder s on s.workspace_id = d.workspace_id and s.id = d.stage_id
  where d.workspace_id = p_ws and d.influencer_id = p_influencer
    and d.deleted_at is null and d.payout is not null
    and coalesce(s.kind, 'open') <> 'dropped'
  order by coalesce(d.posting_date, d.created_at::date) desc, d.created_at desc
  limit 1;
  if lastrow.n is not null then
    stats := stats || jsonb_build_object('all', jsonb_build_object('latest_payout', lastrow.latest_payout, 'on', lastrow.on_date, 'deals', lastrow.n));
  end if;

  update thunder.influencers_thunder i set
    rate_stats    = stats,
    rate_reel     = coalesce((stats->'reel'->>'latest')::numeric, i.rate_reel),
    rate_story    = coalesce((stats->'story'->>'latest')::numeric, i.rate_story),
    rate_carousel = coalesce((stats->'carousel'->>'latest')::numeric, i.rate_carousel),
    rate_collab   = coalesce((stats->'collab'->>'latest')::numeric, i.rate_collab)
  where i.workspace_id = p_ws and i.id = p_influencer
    and i.rate_stats is distinct from stats;
end;
$function$;

-- 6. Grants for the new `thunder` schema
grant usage on schema thunder to anon, authenticated, service_role;
grant all on all tables in schema thunder to service_role;
grant select, insert, update, delete on all tables in schema thunder to authenticated;
grant all on all sequences in schema thunder to authenticated, service_role;

revoke all on function thunder.invite_info_thunder(text) from public;
grant execute on function thunder.invite_info_thunder(text) to anon, authenticated;

revoke all on function thunder.registration_form_info_thunder(text) from public;
grant execute on function thunder.registration_form_info_thunder(text) to anon, authenticated;

revoke all on function thunder.submit_registration_thunder(text, jsonb, boolean) from public;
grant execute on function thunder.submit_registration_thunder(text, jsonb, boolean) to anon, authenticated;

grant execute on function thunder.accept_invite_thunder(text, text) to authenticated;
grant execute on function thunder.create_workspace_thunder(text, text) to authenticated;
grant execute on function thunder.my_pending_invites_thunder() to authenticated;
grant execute on function thunder.approve_registration_thunder(uuid) to authenticated;
grant execute on function thunder.recompute_fit_scores_thunder(uuid) to authenticated;
grant execute on function thunder.search_influencers_thunder(uuid, jsonb, text, integer, integer) to authenticated;

alter default privileges in schema thunder grant all on tables to service_role;
alter default privileges in schema thunder grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema thunder grant all on sequences to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
