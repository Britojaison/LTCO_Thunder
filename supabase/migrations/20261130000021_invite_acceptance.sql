-- Link lookups stay read-only. A returning member can resume after a lost
-- response, but a previously accepted invite cannot restore removed access.
create or replace function public.invite_info_thunder(p_token text)
returns table (workspace_name text, email text, status text)
language sql stable security definer
set search_path = ''
as $$
  select w.name, i.email,
    case
      when i.accepted_at is not null and exists (
        select 1 from public.workspace_members_thunder m
        join auth.users u on u.id = m.user_id
        where m.workspace_id = i.workspace_id
          and m.user_id = (select auth.uid())
          and u.email_confirmed_at is not null
          and lower(btrim(u.email)) = lower(btrim(i.email))
      ) then 'joined'
      when i.accepted_at is not null then 'accepted'
      when i.expires_at <= now() then 'expired'
      else 'open'
    end
  from public.workspace_invites_thunder i
  join public.workspaces_thunder w on w.id = i.workspace_id and w.deleted_at is null
  where i.token = p_token;
$$;

create or replace function public.accept_invite_thunder(p_token text, p_full_name text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  account_email text;
  inv public.workspace_invites_thunder;
begin
  select lower(btrim(u.email)) into account_email
  from auth.users u
  where u.id = uid and u.email_confirmed_at is not null;

  if account_email is null or account_email = '' then
    raise exception 'confirmed account required' using errcode = '28000';
  end if;

  select i.* into inv
  from public.workspace_invites_thunder i
  join public.workspaces_thunder w on w.id = i.workspace_id and w.deleted_at is null
  where i.token = p_token
  for update of i;

  if inv.id is null then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  if lower(btrim(inv.email)) <> account_email then
    raise exception 'invite was sent to a different email' using errcode = '42501';
  end if;
  if inv.accepted_at is not null then
    if exists (select 1 from public.workspace_members_thunder m where m.workspace_id = inv.workspace_id and m.user_id = uid) then
      return inv.workspace_id;
    end if;
    raise exception 'invite already used' using errcode = 'P0002';
  end if;
  if inv.expires_at <= now() then
    raise exception 'invite expired' using errcode = 'P0002';
  end if;

  insert into public.workspace_members_thunder (workspace_id, user_id, full_name, email)
  values (inv.workspace_id, uid, nullif(btrim(p_full_name), ''), account_email)
  on conflict (workspace_id, user_id) do nothing;

  perform 1 from public.workspace_members_thunder m
  where m.workspace_id = inv.workspace_id and m.user_id = uid for key share;
  if not found then
    raise exception 'workspace membership was not created';
  end if;
  update public.workspace_invites_thunder set accepted_at = now() where id = inv.id;
  return inv.workspace_id;
end;
$$;

create or replace function public.my_pending_invites_thunder()
returns table (token text, workspace_name text, invited_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select i.token, w.name, i.created_at
  from public.workspace_invites_thunder i
  join public.workspaces_thunder w on w.id = i.workspace_id and w.deleted_at is null
  join auth.users u on u.id = (select auth.uid()) and u.email_confirmed_at is not null
  where lower(btrim(i.email)) = lower(btrim(u.email))
    and i.accepted_at is null and i.expires_at > now()
    and not exists (
      select 1 from public.workspace_members_thunder m
      where m.workspace_id = i.workspace_id and m.user_id = u.id
    )
  order by i.created_at desc;
$$;

revoke all on function public.invite_info_thunder(text) from public;
grant execute on function public.invite_info_thunder(text) to anon, authenticated;
revoke all on function public.accept_invite_thunder(text, text) from public, anon;
grant execute on function public.accept_invite_thunder(text, text) to authenticated;
revoke all on function public.my_pending_invites_thunder() from public, anon;
grant execute on function public.my_pending_invites_thunder() to authenticated;
