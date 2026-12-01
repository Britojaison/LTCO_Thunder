alter table public.brands_thunder add column if not exists report_template jsonb;
alter table public.posts_thunder add column if not exists thumbnail_url text;

-- One row per reportable reel, or one per reportable deal without reels.
-- Keep client pricing and stage eligibility aligned with existing client reports.
create or replace view public.brand_report_content_thunder
with (security_invoker = true) as
select d.workspace_id, c.brand_id, d.campaign_id, d.deal_id, d.influencer_id,
  d.influencer_name, d.influencer_handle, d.client_price,
  p.id as post_id, p.url, p.posted_at, p.thumbnail_path, p.thumbnail_url,
  m.views, m.likes, m.comments, m.shares, m.saves, m.reposts, m.reach
from public.report_deals_thunder d
join public.campaigns_thunder c on c.workspace_id = d.workspace_id
  and c.id = d.campaign_id and c.deleted_at is null
left join public.posts_thunder p on p.workspace_id = d.workspace_id
  and p.deal_id = d.deal_id and p.deleted_at is null
  and (p.format = 'reel' or p.url ~* '^https?://(www\.|m\.)?instagram\.com/([^/]+/)?reels?/')
left join public.post_latest_metrics_thunder m on m.workspace_id = p.workspace_id and m.post_id = p.id;

revoke all on public.brand_report_content_thunder from anon;
grant select on public.brand_report_content_thunder to authenticated;
notify pgrst, 'reload schema';
