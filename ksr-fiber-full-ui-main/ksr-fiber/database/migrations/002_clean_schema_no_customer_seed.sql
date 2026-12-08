-- KSR FIBER clean schema-only Supabase/PostgreSQL migration (NO CUSTOMER SEED DATA)
-- PREPARED FOR MANUAL REVIEW/EXECUTION ONLY. DO NOT EXECUTE AUTOMATICALLY.
--
-- Source basis: database/schema.sql + actual app code audit (Phase 3 final compatibility audit).
-- The 30 Palla Street customer INSERT rows are intentionally REMOVED (postponed).
--
-- SAFETY:
-- - No INSERTs of real/demo customer records.
-- - No destructive table removal commands and no row-removal commands.
-- - Uses CREATE TABLE/INDEX/EXTENSION/FUNCTION IF NOT EXISTS (and DROP TRIGGER IF EXISTS for idempotent trigger refresh only).
-- - Adds only singleton config rows (reminder_settings/payment_qr/app_auth_meta) with ON CONFLICT DO NOTHING.
-- - Does NOT import JSON data and does NOT touch existing JSON backups.
-- - Keep KSR_DATA_BACKEND=json until setup + verification are complete.
--
-- IMPORTANT:
-- - Run only on the intended/confirmed Supabase project after approval.
-- - Review before execution. If any existing real data is found, STOP and confirm.
-- - This file does NOT create/seed the postponed 30 Palla Street client records.

begin;

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Login accounts. Passwords are stored as hashes only; no plaintext passwords.
-- App stores role 'owner' for Admin UI account (accountType 'admin' in API); keep both accepted defensively.
create table if not exists public.app_users (
  id text primary key,
  username text not null unique,
  display_name text not null,
  role text not null check (role in ('owner', 'admin', 'employee', 'client')),
  status text not null default 'Active' check (status in ('Active', 'Inactive', 'Suspended', 'Blocked')),
  password_hash text,
  credentials_version integer not null default 0,
  login_blocked_until timestamptz,
  blocked_reason text not null default '',
  password_updated_at timestamptz,
  password_setup_token_hash text,
  password_setup_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists app_users_updated_at on public.app_users;
create trigger app_users_updated_at before update on public.app_users
for each row execute function public.set_updated_at();

create table if not exists public.employees (
  id text primary key,
  user_id text unique references public.app_users(id) on delete set null,
  name text not null,
  zone text not null default '',
  mobile text not null default '',
  collection_total numeric(12,2) not null default 0 check (collection_total >= 0),
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  last_logout_at timestamptz,
  last_seen_at timestamptz,
  last_activity_at timestamptz,
  last_activity_label text,
  total_login_sessions integer not null default 0,
  last_device text,
  last_browser text
);

create table if not exists public.clients (
  crf text primary key,
  user_id text unique references public.app_users(id) on delete set null,
  name text not null,
  mobile text not null default '',
  email text not null default '',
  address text not null default '',
  area text not null default '',
  box_number text,
  plan_name text not null default '',
  monthly_amount numeric(12,2) not null default 0 check (monthly_amount >= 0),
  due_amount numeric(12,2) not null default 0 check (due_amount >= 0),
  due_date date,
  status text not null default 'Active' check (status in ('Active', 'Inactive', 'Suspended')),
  connection_date date,
  admin_description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists clients_area_idx on public.clients(area);
create index if not exists clients_due_date_idx on public.clients(due_date);
create index if not exists clients_name_idx on public.clients using gin (to_tsvector('simple', name));
drop trigger if exists clients_updated_at on public.clients;
create trigger clients_updated_at before update on public.clients
for each row execute function public.set_updated_at();

create table if not exists public.plans (
  id bigint generated always as identity primary key,
  name text not null unique,
  price numeric(12,2) not null check (price >= 0),
  validity text not null default '30 Days',
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists plans_updated_at on public.plans;
create trigger plans_updated_at before update on public.plans
for each row execute function public.set_updated_at();

create table if not exists public.payments (
  inv text primary key,
  receipt_number text unique,
  client_crf text not null references public.clients(crf) on update cascade on delete restrict,
  payment_date date not null default current_date,
  billing_month text not null default '',
  method text not null default '',
  transaction_id text not null default '',
  billed_amount numeric(12,2) not null default 0 check (billed_amount >= 0),
  paid_amount numeric(12,2) not null default 0 check (paid_amount >= 0),
  balance_amount numeric(12,2) not null default 0 check (balance_amount >= 0),
  status text not null default 'Pending' check (status in ('Pending','Paid','Partial','Rejected')),
  verification_status text not null default 'Pending' check (verification_status in ('Pending','Verified','Rejected')),
  collected_by_employee_id text references public.employees(id) on delete set null,
  verified_by text,
  verified_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists payments_client_date_idx on public.payments(client_crf, payment_date desc);
create index if not exists payments_status_idx on public.payments(status, verification_status);
create index if not exists payments_collected_by_idx on public.payments(collected_by_employee_id);

create table if not exists public.employee_client_assignments (
  assignment_id text primary key,
  employee_id text not null references public.employees(id) on delete cascade,
  client_crf text not null references public.clients(crf) on update cascade on delete cascade,
  assigned_by_admin_id text references public.app_users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'Active' check (status in ('Active','Revoked')),
  unique(employee_id, client_crf)
);
create index if not exists employee_client_assignments_employee_idx on public.employee_client_assignments(employee_id, status);
create index if not exists employee_client_assignments_client_idx on public.employee_client_assignments(client_crf, status);

create table if not exists public.expenses (
  id text primary key,
  category text not null,
  description text not null default '',
  amount numeric(12,2) not null check (amount >= 0),
  expense_date date not null default current_date,
  created_by text, -- stores actor id/name from app; no FK to avoid mismatch with current JSON behavior
  created_at timestamptz not null default now()
);

create table if not exists public.complaints (
  id text primary key,
  client_crf text references public.clients(crf) on update cascade on delete set null,
  complaint_type text not null default '',
  description text not null default '',
  assigned_to_employee_id text references public.employees(id) on delete set null,
  status text not null default 'Open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists complaints_client_idx on public.complaints(client_crf);
create index if not exists complaints_assigned_idx on public.complaints(assigned_to_employee_id);

create table if not exists public.due_adjustments (
  id text primary key,
  client_crf text not null references public.clients(crf) on update cascade on delete cascade,
  previous_due numeric(12,2) not null,
  adjusted_amount numeric(12,2) not null,
  new_due numeric(12,2) not null,
  reason text not null default '',
  adjusted_by text references public.app_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists due_adjustments_client_idx on public.due_adjustments(client_crf, created_at desc);

create table if not exists public.client_notes (
  id text primary key,
  client_crf text not null references public.clients(crf) on update cascade on delete cascade,
  note text not null,
  created_by text references public.app_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists client_notes_client_idx on public.client_notes(client_crf);

create table if not exists public.employee_sessions (
  session_id text primary key,
  employee_id text not null references public.employees(id) on delete cascade,
  login_at timestamptz not null,
  last_activity_at timestamptz,
  last_heartbeat_at timestamptz,
  logout_at timestamptz,
  expires_at timestamptz,
  status text not null default 'Active' check (status in ('Active','Expired','LoggedOut','Revoked')),
  revoked_by text,
  revoked_reason text,
  device text,
  browser text,
  os text,
  user_agent text,
  ip_address inet
);
create index if not exists employee_sessions_employee_idx on public.employee_sessions(employee_id, status, last_heartbeat_at desc);

create table if not exists public.employee_notifications (
  notification_id text primary key,
  type text not null,
  severity text not null default 'info',
  employee_id text references public.employees(id) on delete cascade,
  title text not null,
  message text not null,
  dedupe_key text unique,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists employee_notifications_employee_idx on public.employee_notifications(employee_id, is_read, created_at desc);

create table if not exists public.audit_logs (
  log_id text primary key,
  action text not null,
  actor_id text,
  actor_role text,
  actor_name text,
  employee_id text references public.employees(id) on delete set null,
  client_crfs text[] not null default '{}',
  details text not null default '',
  status text not null default 'Allowed',
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);

create table if not exists public.reminder_settings (
  id smallint primary key default 1 check (id = 1),
  settings jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.reminder_logs (
  id text primary key,
  client_crf text references public.clients(crf) on update cascade on delete set null,
  reminder_type text not null default '',
  channel text not null default '',
  message text not null default '',
  status text not null default '',
  sent_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists reminder_logs_client_idx on public.reminder_logs(client_crf, sent_at desc);

create table if not exists public.payment_qr (
  id smallint primary key default 1 check (id = 1),
  image_data text,
  account_label text,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- Additive compatibility columns for existing JSON-era app fields (safe no-op if already present).
alter table if exists public.expenses add column if not exists title text not null default '';
alter table if exists public.expenses add column if not exists payment_method text not null default '';
alter table if exists public.expenses add column if not exists notes text not null default '';
alter table if exists public.expenses add column if not exists updated_at timestamptz;
alter table if exists public.expenses add column if not exists updated_by text;

alter table if exists public.due_adjustments add column if not exists note text not null default '';
alter table if exists public.due_adjustments add column if not exists adjusted_by_name text;
alter table if exists public.due_adjustments add column if not exists event_at timestamptz;

alter table if exists public.client_notes add column if not exists updated_at timestamptz;
alter table if exists public.client_notes add column if not exists updated_by_name text;

alter table if exists public.employee_sessions add column if not exists employee_name text;
alter table if exists public.employee_sessions add column if not exists username text;
alter table if exists public.employee_sessions add column if not exists last_activity_label text;

alter table if exists public.employee_notifications add column if not exists employee_name text;

alter table if exists public.reminder_logs add column if not exists dedupe_key text;
alter table if exists public.reminder_logs add column if not exists scheduled_for date;
alter table if exists public.reminder_logs add column if not exists client_name text;
alter table if exists public.reminder_logs add column if not exists reason text not null default '';
alter table if exists public.reminder_logs add column if not exists label text not null default '';
alter table if exists public.reminder_logs add column if not exists stage text not null default '';
create unique index if not exists reminder_logs_dedupe_key_uidx on public.reminder_logs(dedupe_key) where dedupe_key is not null;

alter table if exists public.payment_qr add column if not exists image_url text;
alter table if exists public.payment_qr add column if not exists download_filename text;
alter table if exists public.payment_qr add column if not exists mime_type text;
alter table if exists public.payment_qr add column if not exists ext text;
alter table if exists public.payment_qr add column if not exists size_bytes integer not null default 0;
alter table if exists public.payment_qr add column if not exists original_filename text;
alter table if exists public.payment_qr add column if not exists instructions text not null default '';
alter table if exists public.payment_qr add column if not exists upi_id text;
alter table if exists public.payment_qr add column if not exists merchant_mobile text;
alter table if exists public.payment_qr add column if not exists stored_filename text;
alter table if exists public.payment_qr add column if not exists uploaded_at timestamptz;
-- Private Supabase Storage compatibility (additive; use instead of public/local file paths when wired)
alter table if exists public.payment_qr add column if not exists storage_bucket text;
alter table if exists public.payment_qr add column if not exists storage_path text;

alter table if exists public.app_users add column if not exists password_setup_token_hash text;
alter table if exists public.app_users add column if not exists password_setup_expires_at timestamptz;

-- Optional auth/rate-limit metadata tables (additive; JSON remains source of truth for now).
create table if not exists public.security_audit_events (
  id bigserial primary key,
  action text not null,
  actor_id text,
  actor_role text,
  actor_name text,
  employee_id text,
  client_crfs text[] not null default '{}',
  details text not null default '',
  status text not null default 'Allowed',
  created_at timestamptz not null default now()
);

create table if not exists public.app_auth_meta (
  id smallint primary key default 1 check (id = 1),
  password_migration_version integer not null default 1,
  password_migration_at timestamptz,
  bootstrap_completed_at timestamptz,
  backup_path text,
  updated_at timestamptz not null default now()
);

create table if not exists public.login_rate_limits (
  bucket text not null,
  key text not null,
  fail_count integer not null default 0,
  last_failed_at timestamptz,
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (bucket, key)
);

-- Singleton config rows only (NOT customer records). Safe no-op on rerun.
insert into public.reminder_settings (id, settings)
values (1, '{}'::jsonb)
on conflict (id) do nothing;

insert into public.payment_qr (id)
values (1)
on conflict (id) do nothing;

insert into public.app_auth_meta (id, password_migration_version)
values (1, 1)
on conflict (id) do nothing;

-- RLS enabled (no permissive anon/auth policies created here).
-- Backend should use server-only service role and enforce app RBAC/assignment rules.
do $$
declare t text;
begin
  foreach t in array array[
    'app_users','employees','clients','plans','payments','employee_client_assignments',
    'expenses','complaints','due_adjustments','client_notes','employee_sessions',
    'employee_notifications','audit_logs','reminder_settings','reminder_logs','payment_qr',
    'security_audit_events','app_auth_meta','login_rate_limits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

commit;

-- REQUIRED FOLLOW-UP (separate SQL migration, manual approval required): atomic RPC functions
-- for payment creation/verification, due adjustment, and any multi-table balance mutation.
-- Do NOT implement by ad-hoc client-side multi-step writes.

-- MANUAL VERIFICATION (run separately after approval):
-- 1) Confirm table count/list in public schema.
-- 2) Confirm public.clients has 0 rows.
-- 3) Confirm CRF-2026-0001..CRF-2026-0030 are NOT present.
-- 4) Reload PostgREST schema cache in Supabase Dashboard (API settings) if PGRST205 persists.


