-- =====================================================================
-- Wavelength · Seguir artistas (avisos de nuevos lanzamientos)
-- Independiente de public.follows (usuarios), sin contador público de seguidores.
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

create table if not exists public.artist_follows (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  artist_id    text not null,
  artist_name  text not null,
  artist_image text default '',
  created_at   timestamptz not null default now(),
  primary key (user_id, artist_id)
);

create index if not exists artist_follows_user_idx
  on public.artist_follows (user_id, created_at desc);

alter table public.artist_follows enable row level security;

drop policy if exists "artist_follows_read_own" on public.artist_follows;
create policy "artist_follows_read_own" on public.artist_follows for select
  using (auth.uid() = user_id);

drop policy if exists "artist_follows_insert_own" on public.artist_follows;
create policy "artist_follows_insert_own" on public.artist_follows for insert
  with check (auth.uid() = user_id);

drop policy if exists "artist_follows_delete_own" on public.artist_follows;
create policy "artist_follows_delete_own" on public.artist_follows for delete
  using (auth.uid() = user_id);
