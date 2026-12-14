-- Thunder · Remove Negotiating from the default 9-stage pipeline so workspaces use 8 boards max.

-- 1. Move any active deals in Negotiating to Contacted (or the earliest remaining stage) and soft-delete Negotiating
--    in workspaces that currently have more than 8 active stages.
do $$
declare
  ws_id uuid;
  neg_id uuid;
  fallback_id uuid;
  cnt int;
begin
  for ws_id in select id from public.workspaces_thunder loop
    select count(*) into cnt
    from public.pipeline_stages_thunder
    where workspace_id = ws_id and deleted_at is null;

    if cnt > 8 then
      select id into neg_id
      from public.pipeline_stages_thunder
      where workspace_id = ws_id and deleted_at is null and name = 'Negotiating'
      limit 1;

      if neg_id is not null then
        select id into fallback_id
        from public.pipeline_stages_thunder
        where workspace_id = ws_id and deleted_at is null and id <> neg_id
        order by case when name = 'Contacted' then 0 else 1 end, position
        limit 1;

        if fallback_id is not null then
          update public.deals_thunder
          set stage_id = fallback_id
          where workspace_id = ws_id and stage_id = neg_id and deleted_at is null;

          update public.pipeline_stages_thunder
          set deleted_at = now()
          where workspace_id = ws_id and id = neg_id and deleted_at is null;
        end if;
      end if;
    end if;
  end loop;
end;
$$;

-- 2. Seed 8 pipeline stages (without Negotiating) for new workspaces.
create or replace function public.create_workspace_thunder(p_name text, p_full_name text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  uid   uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  ws    uuid;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.access_allowlist_thunder a where a.email = v_email) then
    raise exception 'This email is not approved to create a Thunder workspace. Ask an existing member for an invite.'
      using errcode = '42501';
  end if;

  insert into public.workspaces_thunder (name) values (trim(p_name)) returning id into ws;

  insert into public.workspace_members_thunder (workspace_id, user_id, full_name, email)
  values (ws, uid, nullif(trim(p_full_name), ''), v_email);

  insert into public.pipeline_stages_thunder (workspace_id, name, position, kind)
  select ws, s.name, s.pos, s.kind
  from (values
    ('Shortlisted', 1, 'open'), ('Contacted', 2, 'open'),
    ('Confirmed', 3, 'open'), ('Content review', 4, 'open'), ('Posted', 5, 'open'),
    ('Data collected', 6, 'open'), ('Paid', 7, 'done'), ('Dropped', 8, 'dropped')
  ) as s(name, pos, kind);

  insert into public.workspace_lists_thunder (workspace_id, list_type, value, position)
  select ws, l.t, l.v, l.p
  from (values
    ('content_style','Comedy',1), ('content_style','Review',2), ('content_style','Vlog',3), ('content_style','Aesthetic',4),
    ('format','Reel',1), ('format','Story',2), ('format','Carousel',3), ('format','Collab post',4),
    ('language','Tamil',1), ('language','Telugu',2), ('language','Kannada',3), ('language','Malayalam',4),
    ('language','Hindi',5), ('language','English',6)
  ) as l(t, v, p);

  return ws;
end;
$$;
