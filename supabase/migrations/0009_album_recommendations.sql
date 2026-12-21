-- =====================================================================
-- Wavelength · Recomendaciones de álbumes entre amigos
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

create table if not exists public.album_recommendations (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  album_id     uuid not null references public.albums(id) on delete cascade,
  message      text check (message is null or char_length(message) <= 300),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  created_at   timestamptz not null default now(),
  constraint album_recommendations_no_self check (sender_id <> recipient_id),
  unique (sender_id, recipient_id, album_id)
);

create index if not exists album_recs_recipient_idx
  on public.album_recommendations (recipient_id, status, created_at desc);

create index if not exists album_recs_sender_idx
  on public.album_recommendations (sender_id, created_at desc);

alter table public.album_recommendations enable row level security;

drop policy if exists "album_recs_read_own" on public.album_recommendations;
create policy "album_recs_read_own" on public.album_recommendations for select
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists "album_recs_insert_own" on public.album_recommendations;
create policy "album_recs_insert_own" on public.album_recommendations for insert
  with check (auth.uid() = sender_id);

drop policy if exists "album_recs_update_own" on public.album_recommendations;
create policy "album_recs_update_own" on public.album_recommendations for update
  using (auth.uid() = sender_id or auth.uid() = recipient_id)
  with check (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists "album_recs_delete_own" on public.album_recommendations;
create policy "album_recs_delete_own" on public.album_recommendations for delete
  using (auth.uid() = sender_id or auth.uid() = recipient_id);
