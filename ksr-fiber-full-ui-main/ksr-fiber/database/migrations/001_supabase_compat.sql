-- KSR FIBER Supabase additive compatibility migration (PHASE 2A)
-- SAFE / ADDITIVE ONLY. DO NOT EXECUTE AUTOMATICALLY.
-- DO NOT run this on production without reviewed backup and explicit approval.
--
-- Purpose:
-- - Add compatibility columns/indexes needed to map existing JSON-era app fields
--   to Supabase tables without deleting or overwriting existing real customer data.
-- - No DROP TABLE, no TRUNCATE, no DELETE, no UPDATE of existing rows,
--   no column drops/renames, no seed inserts.
--
-- Review before execution. Execute manually only after approval.

begin;

-- Expenses: preserve app fields not present in base schema.
alter table if exists public.expenses add column if not exists title text not null default '';
alter table if exists public.expenses add column if not exists payment_method text not null default '';
alter table if exists public.expenses add column if not exists notes text not null default '';
alter table if exists public.expenses add column if not exists updated_at timestamptz;
alter table if exists public.expenses add column if not exists updated_by text;

-- Due adjustments: preserve audit/display fields.
alter table if exists public.due_adjustments add column if not exists note text not null default '';
alter table if exists public.due_adjustments add column if not exists adjusted_by_name text;
alter table if exists public.due_adjustments add column if not exists event_at timestamptz;

-- Client notes: app currently stores one admin note per client with update metadata.
alter table if exists public.client_notes add column if not exists updated_at timestamptz;
alter table if exists public.client_notes add column if not exists updated_by_name text;

-- Employee sessions/notifications: preserve display/audit fields used by monitoring.
alter table if exists public.employee_sessions add column if not exists employee_name text;
alter table if exists public.employee_sessions add column if not exists username text;
alter table if exists public.employee_sessions add column if not exists last_activity_label text;

alter table if exists public.employee_notifications add column if not exists employee_name text;

-- Reminder logs: preserve idempotency and display fields.
alter table if exists public.reminder_logs add column if not exists dedupe_key text;
alter table if exists public.reminder_logs add column if not exists scheduled_for date;
alter table if exists public.reminder_logs add column if not exists client_name text;
alter table if exists public.reminder_logs add column if not exists reason text not null default '';
alter table if exists public.reminder_logs add column if not exists label text not null default '';
alter table if exists public.reminder_logs add column if not exists stage text not null default '';
create unique index if not exists reminder_logs_dedupe_key_uidx on public.reminder_logs(dedupe_key) where dedupe_key is not null;

-- Payment QR: metadata needed by existing backend/API (image binary remains local/storage-managed).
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

-- Optional auth/rate-limit metadata tables (additive; not used by JSON mode).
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

commit;
