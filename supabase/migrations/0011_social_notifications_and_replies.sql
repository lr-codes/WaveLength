-- =====================================================================
-- Wavelength · Respuestas a reseñas y Notificaciones sociales
-- (respuesta a review, like a review, nuevo seguidor y dejar de seguir)
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

create table if not exists public.review_replies (
  id         uuid primary key default gen_random_uuid(),
  entry_id   uuid not null references public.log_entries(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists review_replies_entry_idx
  on public.review_replies (entry_id, created_at asc);

alter table public.review_replies enable row level security;

drop policy if exists "review_replies_read" on public.review_replies;
create policy "review_replies_read" on public.review_replies for select
  using (true);

drop policy if exists "review_replies_insert_own" on public.review_replies;
create policy "review_replies_insert_own" on public.review_replies for insert
  with check (auth.uid() = user_id);

drop policy if exists "review_replies_delete_own" on public.review_replies;
create policy "review_replies_delete_own" on public.review_replies for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- NOTIFICACIONES SOCIALES (in-app + respaldo de Web Push)
-- ---------------------------------------------------------------------
create table if not exists public.user_notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id     uuid not null references public.profiles(id) on delete cascade,
  type         text not null check (type in ('review_reply', 'review_like', 'follow', 'unfollow')),
  entry_id     uuid references public.log_entries(id) on delete cascade,
  album_mbid   text,
  album_title  text,
  album_cover  text,
  excerpt      text check (excerpt is null or char_length(excerpt) <= 200),
  read         boolean not null default false,
  created_at   timestamptz not null default now(),
  constraint user_notifications_no_self check (recipient_id <> actor_id)
);

create index if not exists user_notifications_recipient_idx
  on public.user_notifications (recipient_id, read, created_at desc);

alter table public.user_notifications enable row level security;

drop policy if exists "user_notifs_read_own" on public.user_notifications;
create policy "user_notifs_read_own" on public.user_notifications for select
  using (auth.uid() = recipient_id);

drop policy if exists "user_notifs_insert_actor" on public.user_notifications;
create policy "user_notifs_insert_actor" on public.user_notifications for insert
  with check (auth.uid() = actor_id);

drop policy if exists "user_notifs_update_own" on public.user_notifications;
create policy "user_notifs_update_own" on public.user_notifications for update
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

drop policy if exists "user_notifs_delete_own" on public.user_notifications;
create policy "user_notifs_delete_own" on public.user_notifications for delete
  using (auth.uid() = recipient_id);
