-- =====================================================================
-- Wavelength · Valoración externa de referencia (MusicBrainz) en álbumes
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

alter table public.albums
  add column if not exists external_rating numeric(3,2),
  add column if not exists external_rating_count integer not null default 0,
  add column if not exists external_rating_source text;
