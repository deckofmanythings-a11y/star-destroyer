-- Star Destroyer online saves. Lives in the shared raided-hex project, sd_ prefix.
-- RLS on with NO policies: clients never touch these tables directly. Every read and write goes
-- through the fleet-api Edge Function (service role), which runs the game rules and the
-- deterministic battle engine itself.

create table if not exists sd_players (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  captain_name  text not null check (char_length(captain_name) between 2 and 20),
  save          jsonb not null,
  version       int  not null default 0,          -- optimistic lock: every write bumps it
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists sd_players_name_uq on sd_players (lower(captain_name));

-- One row per mission. Enough to re-simulate it exactly (input + engine_version) and check the
-- result (hash).
create table if not exists sd_missions (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references sd_players(user_id) on delete cascade,
  at             timestamptz not null default now(),
  name           text not null,
  tpl            text not null,
  faction        text not null,
  diff           int  not null,
  result         text not null,
  credits        int  not null default 0,
  lost           int  not null default 0,
  seed           bigint not null,
  engine_version int  not null,
  hash           text not null,
  input          jsonb not null
);
create index if not exists sd_missions_user_at on sd_missions (user_id, at desc);

alter table sd_players  enable row level security;
alter table sd_missions enable row level security;
