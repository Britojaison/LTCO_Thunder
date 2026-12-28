-- Thunder Notes & Reminders: extend thunder.calendar_items_thunder without duplicating task tables.

alter table thunder.calendar_items_thunder
  alter column due_date drop not null;

alter table thunder.calendar_items_thunder
  drop constraint if exists calendar_items_thunder_item_type_check;

alter table thunder.calendar_items_thunder
  add constraint calendar_items_thunder_item_type_check
  check (item_type in ('todo', 'planning', 'content_deadline', 'campaign_event', 'note', 'reminder'));

alter table thunder.calendar_items_thunder
  add column if not exists influencer_id uuid,
  add column if not exists scheduled_at timestamptz,
  add column if not exists completed_at timestamptz;

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'calendar_items_thunder_influencer_fk'
  ) then
    alter table thunder.calendar_items_thunder
      add constraint calendar_items_thunder_influencer_fk
      foreign key (workspace_id, influencer_id)
      references thunder.influencers_thunder (workspace_id, id)
      on delete set null (influencer_id);
  end if;
end $$;

create index if not exists calendar_items_ws_scheduled_idx
  on thunder.calendar_items_thunder (workspace_id, scheduled_at)
  where deleted_at is null;

notify pgrst, 'reload schema';
