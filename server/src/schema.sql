-- EVA persistent schema. Idempotent: safe to run on every boot.
create table if not exists users (
  id text primary key,
  email text unique not null,
  password_hash text not null,
  display_name text not null default 'Friend',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists sessions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  token_hash text unique not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists user_preferences (
  user_id text primary key references users(id) on delete cascade,
  eva_name text not null default 'EVA',
  personality_mode text not null default 'companion',
  language text not null default 'en',
  theme text not null default 'midnight',
  proactive integer not null default 0,
  memory_enabled integer not null default 1,
  memory_paused integer not null default 0,
  adult_enabled integer not null default 0,
  adult_pin_hash text,
  voice jsonb not null default '{}'::jsonb,
  avatar jsonb not null default '{}'::jsonb,
  device jsonb not null default '{}'::jsonb,
  privacy jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists providers (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null,
  label text not null,
  base_url text not null,
  api_key_enc text,
  models jsonb not null default '[]'::jsonb,
  default_model text,
  last_status jsonb,
  created_at timestamptz not null default now()
);
create index if not exists providers_user_idx on providers(user_id);

create table if not exists model_routes (
  user_id text not null references users(id) on delete cascade,
  task text not null,
  provider_id text references providers(id) on delete set null,
  model text,
  primary key (user_id, task)
);

create table if not exists conversations (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  title text not null default 'New conversation',
  mode text not null default 'companion',
  pinned boolean not null default false,
  archived boolean not null default false,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists conversations_user_idx on conversations(user_id, updated_at desc);

create table if not exists messages (
  id text primary key,
  conversation_id text not null references conversations(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  role text not null,
  content text not null default '',
  provider_id text,
  model text,
  attachments jsonb not null default '[]'::jsonb,
  tool_trace jsonb not null default '[]'::jsonb,
  tokens jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation_idx on messages(conversation_id, created_at);

create table if not exists memories (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null default 'fact',
  title text not null,
  content text not null,
  importance integer not null default 2,
  pinned boolean not null default false,
  source_conversation_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists memories_user_idx on memories(user_id, updated_at desc);

create table if not exists files (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  name text not null,
  mime text not null default 'application/octet-stream',
  size bigint not null default 0,
  storage_path text not null,
  kind text not null default 'document',
  extracted_text text,
  analysis jsonb,
  created_at timestamptz not null default now()
);
create index if not exists files_user_idx on files(user_id, created_at desc);

create table if not exists plugins (
  user_id text not null references users(id) on delete cascade,
  plugin_key text not null,
  enabled boolean not null default true,
  config_enc text,
  permissions jsonb not null default '[]'::jsonb,
  status text not null default 'connected',
  last_error text,
  installed_at timestamptz not null default now(),
  primary key (user_id, plugin_key)
);

create table if not exists mcp_servers (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  name text not null,
  url text not null,
  headers_enc text,
  enabled boolean not null default true,
  last_status jsonb,
  created_at timestamptz not null default now()
);

create table if not exists actions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null,
  title text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  decision_note text,
  result jsonb,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists actions_user_idx on actions(user_id, created_at desc);

create table if not exists integrations (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null,
  label text,
  config_enc text,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, kind)
);

create table if not exists audit_log (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_user_idx on audit_log(user_id, created_at desc);
