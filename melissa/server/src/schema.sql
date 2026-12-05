-- MELISSA data model. Applied on every boot; every statement is idempotent.

create table if not exists settings (
  id integer primary key default 1,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into settings (id, data)
values (1, '{}'::jsonb)
on conflict (id) do nothing;

create table if not exists conversations (
  id serial primary key,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists messages (
  id serial primary key,
  conversation_id integer not null references conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_idx
  on messages (conversation_id, id);

create table if not exists memories (
  id serial primary key,
  text text not null,
  category text not null default 'fact',
  source text not null default 'manual',
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists tasks (
  id serial primary key,
  title text not null,
  notes text not null default '',
  due_at timestamptz,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists notes (
  id serial primary key,
  title text not null default '',
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists reminders (
  id serial primary key,
  text text not null,
  due_at timestamptz not null,
  done boolean not null default false,
  notified boolean not null default false,
  source text not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists meta (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
