-- =====================================================================
-- Wavelength · Reporte de bugs (buzón privado para el creador)
-- Ejecutar en Supabase → SQL Editor.
-- =====================================================================

create table if not exists public.bug_reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles(id) on delete set null,
  username    text not null default 'anónimo',
  user_email  text default '',
  category    text not null default 'otro',
  title       text not null,
  description text not null,
  page_url    text default '',
  device_info text default '',
  status      text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at  timestamptz not null default now()
);

create index if not exists bug_reports_created_idx
  on public.bug_reports (created_at desc);

create index if not exists bug_reports_status_idx
  on public.bug_reports (status, created_at desc);

alter table public.bug_reports enable row level security;

-- Cualquier usuario (logueado o anónimo en pantalla de login) puede enviar un reporte
drop policy if exists "bug_reports_insert_any" on public.bug_reports;
create policy "bug_reports_insert_any" on public.bug_reports for insert
  with check (user_id is null or auth.uid() = user_id);

-- Solo el creador puede ver todos los reportes (y cada usuario puede ver los suyos propios)
drop policy if exists "bug_reports_read_creator_or_own" on public.bug_reports;
create policy "bug_reports_read_creator_or_own" on public.bug_reports for select
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'ruizllamasluis@gmail.com'
    or auth.uid() = user_id
  );

-- Solo el creador puede cambiar el estado o eliminar reportes
drop policy if exists "bug_reports_update_creator" on public.bug_reports;
create policy "bug_reports_update_creator" on public.bug_reports for update
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'ruizllamasluis@gmail.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'ruizllamasluis@gmail.com');

drop policy if exists "bug_reports_delete_creator" on public.bug_reports;
create policy "bug_reports_delete_creator" on public.bug_reports for delete
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'ruizllamasluis@gmail.com');
