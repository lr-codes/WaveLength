-- =====================================================================
-- Wavelength · Prioridad en la lista «Por escuchar» (watchlist)
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

alter table public.watchlist
  add column if not exists priority smallint not null default 2 check (priority between 1 and 4);

create index if not exists watchlist_user_priority_idx
  on public.watchlist (user_id, priority desc, created_at desc);

drop policy if exists "watch_update_own" on public.watchlist;
create policy "watch_update_own" on public.watchlist for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
