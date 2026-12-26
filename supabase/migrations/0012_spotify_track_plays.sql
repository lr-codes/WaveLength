-- =====================================================================
-- Wavelength · 0012_spotify_track_plays.sql
-- Tabla ligera de escuchas individuales de Spotify (> 50 canciones)
--   1) Permite detectar el 65% de un álbum repartido en varios días
--      o con más de 50 canciones reproducidas entre medias.
--   2) Alimenta el Top Global por Artista en /leaderboard.
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

create table if not exists public.spotify_track_plays (
  user_id uuid not null references public.profiles (id) on delete cascade,
  track_id text not null,
  album_id text not null,
  album_title text not null,
  album_total_tracks smallint,
  album_cover text,
  artist_name text not null,
  artist_key text not null,
  artist_spotify_id text,
  played_at timestamptz not null,
  duration_ms integer,
  primary key (user_id, track_id, played_at)
);

-- Índices para detección multi-día por usuario y ranking global por artista
create index if not exists spotify_track_plays_user_played_idx
  on public.spotify_track_plays (user_id, played_at desc);

create index if not exists spotify_track_plays_artist_played_idx
  on public.spotify_track_plays (artist_key, played_at desc);

create index if not exists spotify_track_plays_played_idx
  on public.spotify_track_plays (played_at desc);

alter table public.spotify_track_plays enable row level security;

-- Lectura pública (para el Top Global por Artista); escritura vía service_role
drop policy if exists "spotify_track_plays_read" on public.spotify_track_plays;
create policy "spotify_track_plays_read"
  on public.spotify_track_plays for select
  using (true);

drop policy if exists "spotify_track_plays_delete_own" on public.spotify_track_plays;
create policy "spotify_track_plays_delete_own"
  on public.spotify_track_plays for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- RPC: Top Global por Artista (agregado en PostgreSQL para máxima rapidez)
-- ---------------------------------------------------------------------
create or replace function public.get_artist_leaderboard(p_since timestamptz default null)
returns table (
  artist_key text,
  artist_name text,
  user_id uuid,
  plays_count bigint,
  unique_tracks bigint,
  unique_albums bigint,
  total_ms bigint
)
language sql stable security definer set search_path = public as $$
  with filtered as (
    select
      artist_key,
      artist_name,
      user_id,
      track_id,
      album_id,
      coalesce(duration_ms, 0) as duration_ms
    from public.spotify_track_plays
    where p_since is null or played_at >= p_since
  ),
  canonical_names as (
    select distinct on (artist_key)
      artist_key,
      artist_name
    from filtered
    group by artist_key, artist_name
    order by artist_key, count(*) desc, artist_name asc
  ),
  agg as (
    select
      f.artist_key,
      f.user_id,
      count(*)::bigint as plays_count,
      count(distinct f.track_id)::bigint as unique_tracks,
      count(distinct f.album_id)::bigint as unique_albums,
      sum(f.duration_ms)::bigint as total_ms
    from filtered f
    group by f.artist_key, f.user_id
  )
  select
    a.artist_key,
    c.artist_name,
    a.user_id,
    a.plays_count,
    a.unique_tracks,
    a.unique_albums,
    a.total_ms
  from agg a
  join canonical_names c on c.artist_key = a.artist_key
  order by a.plays_count desc, a.unique_tracks desc;
$$;

grant execute on function public.get_artist_leaderboard(timestamptz) to anon, authenticated;
