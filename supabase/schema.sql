-- PLYN VM Hub schema. Paste into Supabase → SQL Editor → Run (once).
-- Safe to re-run: drops nothing, uses IF NOT EXISTS where possible.

-- ── Allowlist & roles ─────────────────────────────────────────────
create table if not exists app_user (
  email text primary key check (email = lower(email)),
  name  text not null,
  role  text not null check (role in ('admin','vm','viewer'))
);

create or replace function app_role() returns text
language sql stable security definer set search_path = public as $$
  select role from app_user where email = lower(auth.jwt() ->> 'email')
$$;

create or replace function is_vm() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() in ('admin','vm'), false)
$$;

-- ── Core tables ───────────────────────────────────────────────────
create table if not exists person (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  preferred_name text,
  aliases text[] not null default '{}',
  phone text, email text, telegram_handle text,
  age int, gender text, occupation text, languages text, interests text,
  motivation text, experience text, heard_from text,
  commitment_pref text not null default 'unsure',
  signed_up_on date,
  pdpa_consent boolean,
  role_title text,                 -- as written in minutes: Member, Auditor, Observer, Grassroots Member...
  roster_joined_on date,           -- expected at meetings from this date
  roster_left_on date,
  left_reason text,
  stage text,                      -- null = no intake pipeline (e.g. long-standing GRL)
  off_ramp text,
  briefing_attended_on date,
  pa_submitted_on date,
  pa_approved_on date,             -- starts the 6-month Observer window
  observer_window_ends date,       -- admin override; null = pa_approved_on + 6 months
  observer_window_note text,
  observers_brief_on date,
  coffee_chat_on date,
  buddy_email text,
  claimed_by text, claimed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists form_response (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references person(id) on delete cascade,
  submitted_at timestamptz,
  raw jsonb not null,
  unique (person_id, submitted_at)
);

create table if not exists import_batch (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  created_by text,
  created_at timestamptz not null default now(),
  summary jsonb,
  undone_at timestamptz
);

create table if not exists meeting (
  id uuid primary key default gen_random_uuid(),
  date date not null unique,       -- the date is the key; ordinals in minutes are unreliable
  ordinal int,
  source_file text,
  batch_id uuid references import_batch(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists attendance (
  meeting_id uuid not null references meeting(id) on delete cascade,
  person_id uuid not null references person(id) on delete cascade,
  status text not null check (status in ('present','absent_apologies','absent','not_expected')),
  role_title text,
  raw_line text,
  primary key (meeting_id, person_id)
);

create table if not exists contact_log (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references person(id) on delete cascade,
  user_email text,
  sender_name text,
  at timestamptz not null default now(),
  channel text,
  template_key text,
  outcome text not null default 'sent',
  next_follow_up_on date,
  note text
);

create table if not exists flag_state (
  person_id uuid not null references person(id) on delete cascade,
  code text not null,
  snoozed_until date,
  resolved_on date,
  resolved_by text,
  note text,
  primary key (person_id, code)
);

create table if not exists settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'
);
insert into settings (id, data) values (1, '{}') on conflict do nothing;

create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_email text default lower(auth.jwt() ->> 'email'),
  action text not null,
  detail jsonb
);

-- ── Viewer-safe views (no contact or form fields, ever) ───────────
create or replace view person_viewer with (security_invoker = false) as
  select id, full_name, role_title, roster_joined_on, roster_left_on
  from person where app_role() is not null;

create or replace view pipeline_counts with (security_invoker = false) as
  select stage, off_ramp, count(*)::int as n
  from person where app_role() is not null and stage is not null
  group by stage, off_ramp;

revoke all on person_viewer, pipeline_counts from anon;
grant select on person_viewer, pipeline_counts to authenticated;

-- ── Row-Level Security ────────────────────────────────────────────
alter table app_user      enable row level security;
alter table person        enable row level security;
alter table form_response enable row level security;
alter table import_batch  enable row level security;
alter table meeting       enable row level security;
alter table attendance    enable row level security;
alter table contact_log   enable row level security;
alter table flag_state    enable row level security;
alter table settings      enable row level security;
alter table audit_log     enable row level security;

-- Everyone on the allowlist can see who else is (needed for buddy assignment).
drop policy if exists own_or_admin on app_user;
drop policy if exists allowlisted_read on app_user;
create policy allowlisted_read on app_user for select
  using (email = lower(auth.jwt() ->> 'email') or app_role() is not null);
drop policy if exists admin_write on app_user;
create policy admin_write on app_user for all
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- person: VM + admin only. Viewers use person_viewer.
drop policy if exists vm_read on person;
create policy vm_read on person for select using (is_vm());
drop policy if exists vm_insert on person;
create policy vm_insert on person for insert with check (is_vm());
drop policy if exists vm_update on person;
create policy vm_update on person for update using (is_vm()) with check (is_vm());
drop policy if exists admin_delete on person;
create policy admin_delete on person for delete using (app_role() = 'admin');

drop policy if exists vm_all on form_response;
create policy vm_all on form_response for all using (is_vm()) with check (is_vm());
drop policy if exists vm_all on import_batch;
create policy vm_all on import_batch for all using (is_vm()) with check (is_vm());
drop policy if exists vm_all on contact_log;
create policy vm_all on contact_log for all using (is_vm()) with check (is_vm());
drop policy if exists vm_all on flag_state;
create policy vm_all on flag_state for all using (is_vm()) with check (is_vm());

-- meetings & attendance: everyone on the allowlist reads, VM writes
drop policy if exists all_read on meeting;
create policy all_read on meeting for select using (app_role() is not null);
drop policy if exists vm_write on meeting;
create policy vm_write on meeting for all using (is_vm()) with check (is_vm());
drop policy if exists all_read on attendance;
create policy all_read on attendance for select using (app_role() is not null);
drop policy if exists vm_write on attendance;
create policy vm_write on attendance for all using (is_vm()) with check (is_vm());

-- settings: everyone reads; VM writes (schedule lives here). Users table is admin-only.
drop policy if exists all_read on settings;
create policy all_read on settings for select using (app_role() is not null);
drop policy if exists vm_write on settings;
create policy vm_write on settings for update using (is_vm()) with check (is_vm());

drop policy if exists any_insert on audit_log;
create policy any_insert on audit_log for insert with check (app_role() is not null);
drop policy if exists admin_read on audit_log;
create policy admin_read on audit_log for select using (app_role() = 'admin');
