create schema if not exists thunder;

create table if not exists thunder.password_reset_otps (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  otp_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  used boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists password_reset_otps_email_idx
  on thunder.password_reset_otps (email, created_at desc);

alter table thunder.password_reset_otps enable row level security;

grant all on thunder.password_reset_otps to service_role;

notify pgrst, 'reload schema';
