-- =====================================================================
-- Wavelength · esquema inicial para Supabase (Postgres)
-- Ejecutar en Supabase → SQL Editor (o `supabase db push`).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- PERFILES (1:1 con auth.users)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[A-Za-z0-9_.-]{3,30}$'),
  bio text check (char_length(bio) <= 500),
  profile_picture text,
  spotify_connected boolean not null default false,
  spotify_display_name text,
  created_at timestamptz not null default now()
);

-- Crea el perfil automáticamente al registrarse (username viene en raw_user_meta_data)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', 'user_' || substr(new.id::text, 1, 8))
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Comprobar disponibilidad de username antes de registrarse
create or replace function public.username_available(p_username text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(p_username));
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- ÁLBUMES (caché de MusicBrainz / iTunes). Solo el servidor escribe.
-- ---------------------------------------------------------------------
create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  mbid text not null unique,              -- MBID de MusicBrainz o "itunes-<id>"
  title text not null,
  artist text not null,
  artist_mbid text,
  release_date text,
  primary_type text,
  secondary_types text[] not null default '{}',
  cover_image text,
  genres text[] not null default '{}',
  tracks jsonb not null default '[]',
  spotify_id text,
  average_rating numeric(3, 2) not null default 0,
  rating_count integer not null default 0,
  details_fetched_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists albums_spotify_idx on public.albums (spotify_id);

-- ---------------------------------------------------------------------
-- DIARIO
-- ---------------------------------------------------------------------
create table if not exists public.log_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id) on delete cascade,
  rating numeric(2, 1) check (rating is null or (rating between 0.5 and 5 and rating * 2 = floor(rating * 2))),
  review text check (char_length(review) <= 10000),
  listened_at timestamptz not null default now(),
  relisten boolean not null default false,
  liked boolean not null default false,
  tags text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists log_entries_user_idx on public.log_entries (user_id, listened_at desc);
create index if not exists log_entries_album_idx on public.log_entries (album_id);
create index if not exists log_entries_created_idx on public.log_entries (created_at desc);

-- ---------------------------------------------------------------------
-- WATCHLIST ("Quiero escucharlo")
-- ---------------------------------------------------------------------
create table if not exists public.watchlist (
  user_id uuid not null references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, album_id)
);

-- ---------------------------------------------------------------------
-- LISTAS PERSONALIZADAS
-- ---------------------------------------------------------------------
create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  description text check (char_length(description) <= 1000),
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lists_user_idx on public.lists (user_id, updated_at desc);

create table if not exists public.list_items (
  list_id uuid not null references public.lists (id) on delete cascade,
  album_id uuid not null references public.albums (id) on delete cascade,
  notes text check (char_length(notes) <= 300),
  added_at timestamptz not null default now(),
  primary key (list_id, album_id)
);

-- ---------------------------------------------------------------------
-- SPOTIFY (solo accesible desde el servidor con service_role)
-- ---------------------------------------------------------------------
create table if not exists public.spotify_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  access_token text not null,   -- cifrado AES-256-GCM
  refresh_token text not null,  -- cifrado AES-256-GCM
  expires_at timestamptz not null,
  spotify_user_id text,
  display_name text,
  connected_at timestamptz not null default now()
);

create table if not exists public.spotify_oauth_states (
  state text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  verifier text not null,
  expires_at timestamptz not null
);

create table if not exists public.spotify_album_map (
  spotify_id text primary key,
  mbid text,
  total_tracks integer
);

create table if not exists public.listen_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  spotify_id text not null,
  album jsonb not null,
  percent_listened integer not null,
  detected_at timestamptz not null,
  day_key text not null,
  status text not null default 'pending' check (status in ('pending', 'dismissed', 'accepted')),
  created_at timestamptz not null default now(),
  unique (user_id, spotify_id, day_key)
);

-- ---------------------------------------------------------------------
-- TRIGGERS: nota media del álbum + quitar de watchlist al registrar
-- ---------------------------------------------------------------------
create or replace function public.recalc_album_rating(p_album uuid)
returns void language sql security definer set search_path = public as $$
  with latest as (
    select distinct on (user_id) rating
    from public.log_entries
    where album_id = p_album and rating is not null
    order by user_id, listened_at desc, created_at desc
  )
  update public.albums
     set average_rating = coalesce((select round(avg(rating)::numeric, 2) from latest), 0),
         rating_count   = (select count(*) from latest)
   where id = p_album;
$$;

create or replace function public.log_entries_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    delete from public.watchlist where user_id = new.user_id and album_id = new.album_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.recalc_album_rating(new.album_id);
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.recalc_album_rating(old.album_id);
  end if;
  return null;
end $$;

drop trigger if exists log_entries_after_change on public.log_entries;
create trigger log_entries_after_change
  after insert or update or delete on public.log_entries
  for each row execute function public.log_entries_after_change();

create or replace function public.touch_list()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.lists set updated_at = now() where id = coalesce(new.list_id, old.list_id);
  return null;
end $$;

drop trigger if exists list_items_touch on public.list_items;
create trigger list_items_touch
  after insert or update or delete on public.list_items
  for each row execute function public.touch_list();

-- ---------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- ---------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.albums               enable row level security;
alter table public.log_entries          enable row level security;
alter table public.watchlist            enable row level security;
alter table public.lists                enable row level security;
alter table public.list_items           enable row level security;
alter table public.spotify_accounts     enable row level security;
alter table public.spotify_oauth_states enable row level security;
alter table public.spotify_album_map    enable row level security;
alter table public.listen_suggestions   enable row level security;

-- profiles: lectura pública, creación y edición propia (sin tocar campos de Spotify)
drop policy if exists "profiles_read" on public.profiles;
create policy "profiles_read" on public.profiles for select using (true);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert
  with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);
revoke update on public.profiles from anon, authenticated;
grant update (username, bio, profile_picture) on public.profiles to authenticated;

-- albums: lectura pública; creación permitida para cachear álbumes descubiertos
drop policy if exists "albums_read" on public.albums;
create policy "albums_read" on public.albums for select using (true);
drop policy if exists "albums_insert_all" on public.albums;
create policy "albums_insert_all" on public.albums for insert with check (true);
drop policy if exists "albums_update_all" on public.albums;
create policy "albums_update_all" on public.albums for update using (true);

-- log_entries: lectura pública, CRUD propio
drop policy if exists "log_read" on public.log_entries;
create policy "log_read" on public.log_entries for select using (true);
drop policy if exists "log_insert_own" on public.log_entries;
create policy "log_insert_own" on public.log_entries for insert with check (auth.uid() = user_id);
drop policy if exists "log_update_own" on public.log_entries;
create policy "log_update_own" on public.log_entries for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "log_delete_own" on public.log_entries;
create policy "log_delete_own" on public.log_entries for delete using (auth.uid() = user_id);

-- watchlist: lectura pública, gestión propia
drop policy if exists "watch_read" on public.watchlist;
create policy "watch_read" on public.watchlist for select using (true);
drop policy if exists "watch_insert_own" on public.watchlist;
create policy "watch_insert_own" on public.watchlist for insert with check (auth.uid() = user_id);
drop policy if exists "watch_delete_own" on public.watchlist;
create policy "watch_delete_own" on public.watchlist for delete using (auth.uid() = user_id);

-- lists: públicas o propias
drop policy if exists "lists_read" on public.lists;
create policy "lists_read" on public.lists for select using (is_public or auth.uid() = user_id);
drop policy if exists "lists_insert_own" on public.lists;
create policy "lists_insert_own" on public.lists for insert with check (auth.uid() = user_id);
drop policy if exists "lists_update_own" on public.lists;
create policy "lists_update_own" on public.lists for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "lists_delete_own" on public.lists;
create policy "lists_delete_own" on public.lists for delete using (auth.uid() = user_id);

-- list_items: visibles si la lista lo es; editables por el dueño de la lista
drop policy if exists "items_read" on public.list_items;
create policy "items_read" on public.list_items for select using (
  exists (select 1 from public.lists l where l.id = list_id and (l.is_public or l.user_id = auth.uid()))
);
drop policy if exists "items_insert_own" on public.list_items;
create policy "items_insert_own" on public.list_items for insert with check (
  exists (select 1 from public.lists l where l.id = list_id and l.user_id = auth.uid())
);
drop policy if exists "items_delete_own" on public.list_items;
create policy "items_delete_own" on public.list_items for delete using (
  exists (select 1 from public.lists l where l.id = list_id and l.user_id = auth.uid())
);

-- sugerencias: el usuario solo ve las suyas (escritura vía servidor)
drop policy if exists "suggestions_read_own" on public.listen_suggestions;
create policy "suggestions_read_own" on public.listen_suggestions for select using (auth.uid() = user_id);

-- spotify_accounts / spotify_oauth_states / spotify_album_map: sin políticas → solo service_role.
