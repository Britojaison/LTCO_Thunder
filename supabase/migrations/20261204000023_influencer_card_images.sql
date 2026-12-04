alter table public.influencers_thunder
  add column if not exists portrait_path text,
  add column if not exists instagram_cover_url text;

-- A cover fetched for the previous Instagram handle must not follow a rename.
create or replace function thunder_private.clear_influencer_instagram_cover()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.handle is distinct from old.handle then
    new.instagram_cover_url := null;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_influencer_instagram_cover on public.influencers_thunder;
create trigger clear_influencer_instagram_cover
  before update of handle on public.influencers_thunder
  for each row execute function thunder_private.clear_influencer_instagram_cover();
