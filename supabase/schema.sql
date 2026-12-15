-- Ninety7 Connect — Production Supabase Schema (Idempotent / Safe to Re-run)
-- Run this in your Supabase SQL Editor.

create table if not exists workspaces (
  id text primary key,
  school_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists custom_roles (
  id text primary key,
  name text not null unique,
  description text not null default '',
  base_role text not null default 'staff' check (base_role in ('admin', 'staff')),
  permissions jsonb not null default '[]'::jsonb,
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists users (
  id text primary key,
  name text not null,
  role text not null check (role in ('admin', 'staff')),
  custom_role_id text references custom_roles(id) on delete set null,
  pin_hash text,
  title text not null default 'Office Staff',
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table users add column if not exists custom_role_id text references custom_roles(id) on delete set null;
alter table users add column if not exists pin_hash text;

create table if not exists devices (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  label text not null,
  platform text not null default 'Web',
  token_hash text not null unique,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists idx_devices_user_id on devices(user_id);
create index if not exists idx_devices_token_hash on devices(token_hash);

create table if not exists rooms (
  id text primary key,
  name text not null,
  slug text not null unique,
  description text not null default '',
  is_default boolean not null default false,
  auto_expire_days integer,
  announcement_only boolean not null default false,
  encrypted boolean not null default false,
  created_by text not null references users(id),
  created_at timestamptz not null default now()
);

alter table rooms add column if not exists auto_expire_days integer;
alter table rooms add column if not exists announcement_only boolean not null default false;
alter table rooms add column if not exists encrypted boolean not null default false;

create table if not exists room_members (
  room_id text not null references rooms(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists invites (
  id text primary key,
  code text not null unique,
  kind text not null check (kind in ('join_user', 'link_device')),
  label text not null,
  role text not null default 'staff' check (role in ('admin', 'staff')),
  custom_role_id text references custom_roles(id) on delete set null,
  target_user_id text references users(id) on delete cascade,
  room_ids jsonb not null default '[]'::jsonb,
  max_uses integer,
  use_count integer not null default 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by text not null references users(id),
  created_at timestamptz not null default now()
);

alter table invites add column if not exists custom_role_id text references custom_roles(id) on delete set null;

create index if not exists idx_invites_code on invites(code);

create table if not exists items (
  id text primary key,
  scope_type text not null check (scope_type in ('personal', 'room', 'dm')),
  scope_id text not null,
  sender_user_id text not null references users(id) on delete cascade,
  sender_device_id text references devices(id) on delete set null,
  item_type text not null,
  text_content text,
  file_name text,
  file_size bigint,
  mime_type text,
  storage_key text,
  pinned_at timestamptz,
  pinned_by text,
  reply_to_item_id text,
  forwarded_from_name text,
  allow_ack boolean not null default false,
  poll_data jsonb,
  file_hash text,
  edited_at timestamptz,
  scheduled_for timestamptz,
  task_assignee_id text,
  task_status text,
  task_due_at timestamptz,
  approved_by text,
  approved_at timestamptz,
  extracted_text text,
  view_once boolean not null default false,
  view_once_opened_by jsonb not null default '[]'::jsonb,
  form_type text,
  form_status text,
  form_data jsonb,
  form_decided_by text,
  is_encrypted boolean not null default false,
  created_at timestamptz not null default now()
);

alter table items drop constraint if exists items_item_type_check;
alter table items add column if not exists pinned_at timestamptz;
alter table items add column if not exists pinned_by text;
alter table items add column if not exists reply_to_item_id text;
alter table items add column if not exists forwarded_from_name text;
alter table items add column if not exists allow_ack boolean not null default false;
alter table items add column if not exists poll_data jsonb;
alter table items add column if not exists file_hash text;
alter table items add column if not exists edited_at timestamptz;
alter table items add column if not exists scheduled_for timestamptz;
alter table items add column if not exists task_assignee_id text;
alter table items add column if not exists task_status text;
alter table items add column if not exists task_due_at timestamptz;
alter table items add column if not exists approved_by text;
alter table items add column if not exists approved_at timestamptz;
alter table items add column if not exists extracted_text text;
alter table items add column if not exists view_once boolean not null default false;
alter table items add column if not exists view_once_opened_by jsonb not null default '[]'::jsonb;
alter table items add column if not exists form_type text;
alter table items add column if not exists form_status text;
alter table items add column if not exists form_data jsonb;
alter table items add column if not exists form_decided_by text;
alter table items add column if not exists is_encrypted boolean not null default false;

create index if not exists idx_items_file_hash on items(file_hash);

create index if not exists idx_items_scope_created on items(scope_type, scope_id, created_at desc);

create table if not exists item_reactions (
  item_id text not null references items(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  reaction text not null,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id, reaction)
);

create index if not exists idx_item_reactions_item_id on item_reactions(item_id);

create table if not exists item_receipts (
  item_id text not null references items(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  downloaded_at timestamptz,
  primary key (item_id, user_id)
);

create index if not exists idx_item_receipts_item_id on item_receipts(item_id);

create table if not exists channel_reads (
  user_id text not null references users(id) on delete cascade,
  scope_type text not null,
  scope_id text not null,
  last_read_at timestamptz not null default now(),
  primary key (user_id, scope_type, scope_id)
);

create table if not exists push_subscriptions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  device_id text not null references devices(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id text primary key,
  actor_user_id text,
  actor_name text not null,
  action text not null,
  target_label text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on audit_logs(created_at desc);

create table if not exists item_acks (
  item_id text not null references items(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  acked_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

create index if not exists idx_item_acks_item_id on item_acks(item_id);

create table if not exists poll_votes (
  item_id text not null references items(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  option_id text not null,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

create index if not exists idx_poll_votes_item_id on poll_votes(item_id);

create table if not exists item_stars (
  item_id text not null references items(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

create index if not exists idx_item_stars_user_id on item_stars(user_id);

create table if not exists share_links (
  id text primary key,
  token text not null unique,
  item_id text not null references items(id) on delete cascade,
  created_by text not null references users(id) on delete cascade,
  passcode_hash text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table share_links add column if not exists passcode_hash text;

create index if not exists idx_share_links_token on share_links(token);

create table if not exists item_hides (
  item_id text not null references items(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

-- Ensure service_role has full access and keep tables private from public anon access
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;

-- Create private storage bucket for shared files (videos, photos, PDFs, docs, voice)
insert into storage.buckets (id, name, public)
values ('ninety7-files', 'ninety7-files', false)
on conflict (id) do nothing;
