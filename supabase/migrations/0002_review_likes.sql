-- =====================================================================
-- Wavelength · Likes / votos útiles en reseñas
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

create table if not exists public.review_likes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  entry_id uuid not null references public.log_entries (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, entry_id)
);

create index if not exists review_likes_entry_idx on public.review_likes (entry_id);

alter table public.review_likes enable row level security;

drop policy if exists "review_likes_read" on public.review_likes;
create policy "review_likes_read" on public.review_likes for select using (true);

drop policy if exists "review_likes_insert_own" on public.review_likes;
create policy "review_likes_insert_own" on public.review_likes for insert with check (auth.uid() = user_id);

drop policy if exists "review_likes_delete_own" on public.review_likes;
create policy "review_likes_delete_own" on public.review_likes for delete using (auth.uid() = user_id);
