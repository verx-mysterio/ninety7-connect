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
  created_by text not null references users(id),
  created_at timestamptz not null default now()
);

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
  item_type text not null check (item_type in ('text', 'image', 'video', 'pdf', 'file')),
  text_content text,
  file_name text,
  file_size bigint,
  mime_type text,
  storage_key text,
  created_at timestamptz not null default now()
);

create index if not exists idx_items_scope_created on items(scope_type, scope_id, created_at desc);

create table if not exists item_reactions (
  item_id text not null references items(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  reaction text not null,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id, reaction)
);

create index if not exists idx_item_reactions_item_id on item_reactions(item_id);

-- Ensure service_role has full access and keep tables private from public anon access
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;

-- Create private storage bucket for shared files (videos, photos, PDFs, docs)
insert into storage.buckets (id, name, public)
values ('ninety7-files', 'ninety7-files', false)
on conflict (id) do nothing;
