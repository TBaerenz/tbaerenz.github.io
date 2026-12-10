-- =============================================================================
-- KalenderToDo — Komplettes Supabase Datenbank- & Storage-Schema
-- Ausführen im Supabase SQL-Editor (Dashboard -> SQL Editor -> New Query)
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Privater Zugriffsschutz (Whitelist für Testphase)
-- -----------------------------------------------------------------------------
create table if not exists public.allowed_users (
  email text primary key,
  created_at timestamptz not null default now()
);

-- Trage hier deine Google-Login E-Mail-Adresse ein (Kleinschreibung):
insert into public.allowed_users (email)
values ('torgeerik@gmail.com'), ('torgeerik@googlemail.com')
on conflict (email) do nothing;

alter table public.allowed_users enable row level security;

create policy "Authenticated users can check their own email allowlist"
  on public.allowed_users for select
  to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

create or replace function public.is_allowed_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.allowed_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Kategorien
-- -----------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null check (char_length(trim(name)) > 0),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_categories_user on public.categories(user_id, sort_order);

alter table public.categories enable row level security;

create policy "Users manage own categories"
  on public.categories for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 3. Termine (Events)
-- -----------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  category_id uuid references public.categories(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0),
  custom_color text check (custom_color is null or custom_color ~ '^#[0-9A-Fa-f]{6}$'),
  start_at timestamptz not null,
  end_at timestamptz not null,
  recurrence_rule jsonb,
  is_cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  constraint events_end_after_start check (end_at > start_at)
);

alter table public.events add column if not exists is_cancelled boolean not null default false;

create index if not exists idx_events_user_start on public.events(user_id, start_at);

alter table public.events enable row level security;

create policy "Users manage own events"
  on public.events for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 4. Termin-Ausnahmen (Einzeltermine einer Serie verschieben/löschen)
-- -----------------------------------------------------------------------------
create table if not exists public.event_exceptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  event_id uuid not null references public.events(id) on delete cascade,
  occurrence_date date not null,
  is_deleted boolean not null default false,
  is_cancelled boolean,
  override_title text,
  override_start_at timestamptz,
  override_end_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, occurrence_date)
);

alter table public.event_exceptions add column if not exists is_cancelled boolean;

create index if not exists idx_event_exceptions_event on public.event_exceptions(event_id, occurrence_date);

alter table public.event_exceptions enable row level security;

create policy "Users manage own event_exceptions"
  on public.event_exceptions for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 5. Unterbereiche / Untertermine
-- -----------------------------------------------------------------------------
create table if not exists public.sub_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  event_id uuid not null references public.events(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  start_time text check (start_time is null or start_time ~ '^\d{2}:\d{2}$'),
  end_time text check (end_time is null or end_time ~ '^\d{2}:\d{2}$'),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_sub_events_event on public.sub_events(event_id, sort_order);

alter table public.sub_events enable row level security;

create policy "Users manage own sub_events"
  on public.sub_events for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 6. To-Dos (termin-/untertermingebunden oder lose Tages-To-Dos)
-- -----------------------------------------------------------------------------
create table if not exists public.todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  event_id uuid references public.events(id) on delete cascade,
  sub_event_id uuid references public.sub_events(id) on delete cascade,
  due_date date,
  title text not null check (char_length(trim(title)) > 0),
  sort_order int not null default 0,
  priority int not null default 1,
  is_starred boolean not null default false,
  is_birthday boolean not null default false,
  subtasks jsonb not null default '[]'::jsonb,
  recurrence_rule jsonb,
  created_at timestamptz not null default now(),
  constraint todos_target_check check (
    (event_id is not null) or (due_date is not null)
  ),
  constraint todos_sub_requires_event check (
    (sub_event_id is null) or (event_id is not null)
  )
);

alter table public.todos add column if not exists priority int not null default 1;
alter table public.todos alter column priority set default 1;
alter table public.todos add column if not exists is_starred boolean not null default false;
alter table public.todos add column if not exists is_birthday boolean not null default false;
alter table public.todos add column if not exists subtasks jsonb not null default '[]'::jsonb;

create index if not exists idx_todos_user_event on public.todos(user_id, event_id, sort_order);
create index if not exists idx_todos_user_due on public.todos(user_id, due_date);

alter table public.todos enable row level security;

create policy "Users manage own todos"
  on public.todos for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 7. Erledigungs-Verlauf (datumsgenaues Abhaken für Wiederholungen)
-- -----------------------------------------------------------------------------
create table if not exists public.todo_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  todo_id uuid not null references public.todos(id) on delete cascade,
  completed_date date not null,
  completed_at timestamptz not null default now(),
  unique (todo_id, completed_date)
);

create index if not exists idx_todo_completions_user_date on public.todo_completions(user_id, completed_date);

alter table public.todo_completions enable row level security;

create policy "Users manage own todo_completions"
  on public.todo_completions for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 8. Anhänge (Web-Links & private Dokumente)
-- -----------------------------------------------------------------------------
create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  event_id uuid not null references public.events(id) on delete cascade,
  sub_event_id uuid references public.sub_events(id) on delete cascade,
  type text not null check (type in ('link', 'file')),
  title text not null check (char_length(trim(title)) > 0),
  url text,
  storage_path text,
  mime_type text,
  file_size bigint,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_attachments_event on public.attachments(event_id, sort_order);

alter table public.attachments enable row level security;

create policy "Users manage own attachments"
  on public.attachments for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 9. Privater Supabase Storage Bucket ("attachments")
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('attachments', 'attachments', false)
on conflict (id) do nothing;

create policy "Allowed user can upload own attachments"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'attachments'
    and public.is_allowed_user()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Allowed user can read own attachments"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'attachments'
    and public.is_allowed_user()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Allowed user can delete own attachments"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'attachments'
    and public.is_allowed_user()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- -----------------------------------------------------------------------------
-- 10. Eigene unabhängige Listen (ohne Kalender-/Termin-Verknüpfung)
-- -----------------------------------------------------------------------------
create table if not exists public.custom_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title text not null check (char_length(trim(title)) > 0),
  color text not null default '#2563EB' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_custom_lists_user on public.custom_lists(user_id, sort_order);

alter table public.custom_lists enable row level security;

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

alter table public.custom_list_items alter column priority set default 1;

create index if not exists idx_custom_list_items_list on public.custom_list_items(list_id, sort_order);

alter table public.custom_list_items enable row level security;

create policy "Users manage own custom_list_items"
  on public.custom_list_items for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

-- -----------------------------------------------------------------------------
-- 11. Tabellen-Berechtigungen für Rolle "authenticated" (RLS schützt jede Zeile)
-- -----------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select on public.allowed_users to authenticated;
grant select, insert, update, delete on
  public.categories,
  public.events,
  public.event_exceptions,
  public.sub_events,
  public.todos,
  public.todo_completions,
  public.attachments,
  public.custom_lists,
  public.custom_list_items
to authenticated;
grant execute on function public.is_allowed_user() to authenticated;

-- -----------------------------------------------------------------------------
-- 12. Keepalive-Dummy-Tabelle (verhindert 7-Tage-Inaktivitätspause bei Supabase Free)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 13. Benutzer-Einstellungen (Dark Mode usw.)
-- -----------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  dark_mode boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;

create policy "Users manage own user_settings"
  on public.user_settings for all
  to authenticated
  using (auth.uid() = user_id and public.is_allowed_user())
  with check (auth.uid() = user_id and public.is_allowed_user());

grant select, insert, update, delete on public.user_settings to authenticated;
