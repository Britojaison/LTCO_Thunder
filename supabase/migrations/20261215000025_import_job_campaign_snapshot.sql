alter table public.import_jobs_thunder
  add column if not exists campaign_id uuid references public.campaigns_thunder(id) on delete set null;

alter table public.import_jobs_thunder
  add column if not exists campaign_name text;

notify pgrst, 'reload schema';
