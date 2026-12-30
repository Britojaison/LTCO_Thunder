alter table thunder.import_jobs_thunder
  add column if not exists campaign_id uuid references thunder.campaigns_thunder(id) on delete set null;

alter table thunder.import_jobs_thunder
  add column if not exists campaign_name text;

-- Backfill existing import_jobs_thunder rows from deals_thunder / campaigns_thunder
do $$
begin
  with matched as (
    select distinct on (j.id)
      j.id as job_id,
      c.id as campaign_id,
      c.name as campaign_name
    from thunder.import_jobs_thunder j
    join thunder.import_row_results_thunder r
      on r.import_job_id = j.id
     and r.influencer_id is not null
    join thunder.deals_thunder d
      on d.workspace_id = j.workspace_id
     and d.influencer_id = r.influencer_id
     and abs(extract(epoch from (d.created_at - j.created_at))) <= 600
    join thunder.campaigns_thunder c
      on c.id = d.campaign_id
    where j.campaign_id is null
      and j.campaign_name is null
    group by j.id, c.id, c.name, j.created_at
    order by j.id, count(*) desc, min(abs(extract(epoch from (d.created_at - j.created_at)))) asc
  )
  update thunder.import_jobs_thunder j
     set campaign_id = m.campaign_id,
         campaign_name = m.campaign_name
    from matched m
   where j.id = m.job_id;
end $$;

notify pgrst, 'reload schema';
