alter table thunder.campaigns_thunder
  add column if not exists card_color text;

notify pgrst, 'reload schema';
