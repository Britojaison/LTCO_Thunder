-- Self-learning column mapping knowledge in `thunder` schema.

create table if not exists thunder.import_mapping_knowledge_thunder (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references thunder.workspaces_thunder(id) on delete cascade,
  source_column text not null,
  normalized_source_column text not null,
  destination_field text not null,
  import_context text not null default 'general'
    check (import_context in ('general', 'campaign', 'rate_card')),
  data_type text not null default 'text',
  mapping_source text not null default 'manual'
    check (mapping_source in ('manual', 'ai_confirmed', 'template')),
  confirmation_count integer not null default 1,
  last_used_at timestamptz not null default now(),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index if not exists import_mapping_knowledge_unique_idx
  on thunder.import_mapping_knowledge_thunder (workspace_id, normalized_source_column, import_context, destination_field)
  where deleted_at is null;

create index if not exists import_mapping_knowledge_lookup_idx
  on thunder.import_mapping_knowledge_thunder (workspace_id, normalized_source_column, import_context)
  where deleted_at is null;

alter table thunder.import_mapping_knowledge_thunder enable row level security;

create policy import_mapping_knowledge_select on thunder.import_mapping_knowledge_thunder
  for select to authenticated using ((select thunder_private.is_member(workspace_id)));
create policy import_mapping_knowledge_insert on thunder.import_mapping_knowledge_thunder
  for insert to authenticated with check ((select thunder_private.is_member(workspace_id)));
create policy import_mapping_knowledge_update on thunder.import_mapping_knowledge_thunder
  for update to authenticated
  using ((select thunder_private.is_member(workspace_id)))
  with check ((select thunder_private.is_member(workspace_id)));
create policy import_mapping_knowledge_delete on thunder.import_mapping_knowledge_thunder
  for delete to authenticated using ((select thunder_private.is_member(workspace_id)));

notify pgrst, 'reload schema';
