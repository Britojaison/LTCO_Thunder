-- Keep case-sensitive Instagram shortcodes as the identity across /p/, /reel/
-- and older URL variants. Existing duplicate data is left intact.
create or replace function thunder_private.import_instagram_codes(sample_posts text[], other_profiles jsonb)
returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct code order by code) filter (where code is not null), '{}'::text[])
  from (
    select case
      when is_sample and value ~ '^[A-Za-z0-9_-]{5,80}$' then value
      else substring(value from '(?i)^(?:(?:https?://)?(?:(?:www|m)[.])?(?:instagram[.]com|instagr[.]am)/|/?)(?:[a-z0-9._]{1,30}/)?(?:reels?|p|tv)/([a-z0-9_-]{1,80})/*(?:[?#].*)?$')
    end as code
    from (
      select btrim(link) as value, true as is_sample from unnest(sample_posts) as urls(link)
      union all
      select btrim(profile->>'url'), false
      from jsonb_array_elements(
        case when jsonb_typeof(other_profiles) = 'array' then other_profiles else '[]'::jsonb end
      ) as profiles(profile)
    ) links
  ) codes;
$$;

create index if not exists influencers_import_instagram_codes_idx
  on public.influencers_thunder using gin (thunder_private.import_instagram_codes(sample_posts, other_profiles))
  where deleted_at is null;

create or replace function thunder_private.guard_import_instagram_identity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  codes text[] := thunder_private.import_instagram_codes(new.sample_posts, new.other_profiles);
  code text;
begin
  if not thunder_private.is_member(new.workspace_id) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.deleted_at is null then
    codes := array(
      select candidate from unnest(codes) as keys(candidate)
      where not (candidate = any(thunder_private.import_instagram_codes(old.sample_posts, old.other_profiles)))
      order by candidate
    );
  end if;
  -- The lock is only held for the database write. After acquiring it, the
  -- lookup can see the row committed by another import of the same shortcode.
  foreach code in array codes loop
    perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text || ':instagram-import:' || code, 0));
  end loop;

  if cardinality(codes) > 0 and exists (
    select 1 from public.influencers_thunder i
    where i.workspace_id = new.workspace_id and i.id <> new.id and i.deleted_at is null
      and thunder_private.import_instagram_codes(i.sample_posts, i.other_profiles) && codes
  ) then
    raise exception 'Instagram media already belongs to an influencer'
      using errcode = '23505', constraint = 'influencers_import_instagram_identity';
  end if;
  return new;
end;
$$;

revoke all on function thunder_private.guard_import_instagram_identity() from public;
create trigger guard_import_instagram_identity
before insert or update of sample_posts, other_profiles, deleted_at on public.influencers_thunder
for each row when (new.source = 'import' and new.deleted_at is null)
execute function thunder_private.guard_import_instagram_identity();
