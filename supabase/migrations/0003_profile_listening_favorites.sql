-- =====================================================================
-- Wavelength · Estado «Escuchando ahora», privacidad Spotify en directo y Top 5 favoritos
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

-- 1. Columnas nuevas en profiles
alter table public.profiles
  add column if not exists currently_listening_album_id uuid references public.albums (id) on delete set null,
  add column if not exists currently_listening_updated_at timestamptz,
  add column if not exists show_live_spotify boolean not null default true;

-- Permitir al usuario autenticado actualizar estos campos en su propio perfil
revoke update on public.profiles from anon, authenticated;
grant update (
  username,
  bio,
  profile_picture,
  currently_listening_album_id,
  currently_listening_updated_at,
  show_live_spotify
) on public.profiles to authenticated;

-- 2. Tabla de Top 5 álbumes favoritos por usuario
create table if not exists public.user_favorites (
  user_id uuid not null references public.profiles (id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  album_id uuid not null references public.albums (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, position),
  unique (user_id, album_id)
);

create index if not exists user_favorites_user_idx on public.user_favorites (user_id, position);

alter table public.user_favorites enable row level security;

drop policy if exists "favorites_read" on public.user_favorites;
create policy "favorites_read" on public.user_favorites for select using (true);

drop policy if exists "favorites_insert_own" on public.user_favorites;
create policy "favorites_insert_own" on public.user_favorites for insert with check (auth.uid() = user_id);

drop policy if exists "favorites_update_own" on public.user_favorites;
create policy "favorites_update_own" on public.user_favorites for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "favorites_delete_own" on public.user_favorites;
create policy "favorites_delete_own" on public.user_favorites for delete using (auth.uid() = user_id);
