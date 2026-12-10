-- =============================================================================
-- KalenderToDo — Idempotentes Migrations-Script für bestehende Supabase-Projekte
-- Kann direkt im Supabase SQL-Editor (Dashboard -> SQL Editor -> New Query)
-- ausgeführt oder als Datei hochgeladen werden. Bestehende Daten bleiben erhalten.
-- =============================================================================

-- 1. Events & Event-Ausnahmen (Ausgefallen-Status)
alter table public.events
  add column if not exists is_cancelled boolean not null default false;

alter table public.event_exceptions
  add column if not exists is_cancelled boolean;

-- 2. To-Dos (Priorität, Stern, Geburtstag, Unteraufgaben)
alter table public.todos
  add column if not exists priority int not null default 1;

alter table public.todos
  alter column priority set default 1;

alter table public.todos
  add column if not exists is_starred boolean not null default false;

alter table public.todos
  add column if not exists is_birthday boolean not null default false;

alter table public.todos
  add column if not exists subtasks jsonb not null default '[]'::jsonb;

-- 3. Eigene unabhängige Listen
create table if not exists public.custom_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title text not null check (char_length(trim(title)) > 0),
  color text not null default '#2563EB' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_custom_lists_user
  on public.custom_lists(user_id, sort_order);

alter table public.custom_lists enable row level security;

drop policy if exists "Users manage own custom_lists" on public.custom_lists;
create policy "Users manage own custom_lists"
  on public.custom_lists for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

create table if not exists public.custom_list_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  list_id uuid not null references public.custom_lists(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  is_done boolean not null default false,
  priority int not null default 1,
  subtasks jsonb not null default '[]'::jsonb,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.custom_list_items
  alter column priority set default 1;

create index if not exists idx_custom_list_items_list
  on public.custom_list_items(list_id, sort_order);

alter table public.custom_list_items enable row level security;

drop policy if exists "Users manage own custom_list_items" on public.custom_list_items;
create policy "Users manage own custom_list_items"
  on public.custom_list_items for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

grant select, insert, update, delete on
  public.custom_lists,
  public.custom_list_items
to authenticated;

-- 4. Keepalive-Dummy-Tabelle (gegen 7-Tage-Inaktivitätspause bei Supabase Free)
create table if not exists public.keepalive_pings (
  id int primary key default 1 check (id = 1),
  pinged_at timestamptz not null default now(),
  note text not null default 'initial'
);

insert into public.keepalive_pings (id, pinged_at, note)
values (1, now(), 'initial')
on conflict (id) do nothing;

alter table public.keepalive_pings enable row level security;

create or replace function public.touch_keepalive_ping(ping_note text default 'keepalive')
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz := now();
begin
  insert into public.keepalive_pings (id, pinged_at, note)
  values (1, ts, coalesce(nullif(trim(ping_note), ''), 'keepalive'))
  on conflict (id) do update
    set pinged_at = excluded.pinged_at,
        note = excluded.note;
  return ts;
end;
$$;

grant execute on function public.touch_keepalive_ping(text) to anon, authenticated;

-- 5. Benutzer-Einstellungen (Dark Mode)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  dark_mode boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists "Users manage own user_settings" on public.user_settings;
create policy "Users manage own user_settings"
  on public.user_settings for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

grant select, insert, update, delete on public.user_settings to authenticated;

-- 6. Supabase Schema-Cache aktualisieren
notify pgrst, 'reload schema';
