-- Enforce non-deleted canonical Reel/post uniqueness per deal at the database level
-- while allowing N unique Reels per influencer deal in a campaign.
create unique index if not exists posts_thunder_ws_deal_url_uniq
  on thunder.posts_thunder (workspace_id, deal_id, url)
  where deleted_at is null;
