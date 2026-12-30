-- Dedicated campaign deal-level Email Status field.
-- Tracks whether a campaign outreach email has been sent to the influencer.
alter table thunder.deals_thunder
  add column if not exists email_status text not null default 'unknown'
    check (email_status in ('unknown', 'not_sent', 'sent'));
