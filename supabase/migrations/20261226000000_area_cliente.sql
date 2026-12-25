-- Beamly: área de cliente. Corre depois da migração do painel.
-- As contas são criadas por convite (função client-access); os registos públicos ficam fechados.

create table public.clients (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  church_name text not null default '' check (char_length(church_name) <= 120),
  contact_name text not null default '' check (char_length(contact_name) <= 80),
  plan text not null default 'teste' check (plan in ('teste')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.downloads (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  file text not null check (file ~ '^Beamly-[0-9]+\.[0-9]+\.[0-9]+-(x64\.exe|arm64\.dmg)$'),
  at timestamptz not null default now()
);
create index downloads_user_at_idx on public.downloads (user_id, at desc);

alter table public.clients enable row level security;
alter table public.downloads enable row level security;
revoke all on public.clients, public.downloads from anon, authenticated;
grant select on public.clients, public.downloads to authenticated;
grant update (church_name, contact_name, plan, active) on public.clients to authenticated;
grant insert (file) on public.downloads to authenticated;

create policy clients_read on public.clients for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy clients_update on public.clients for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy downloads_read on public.downloads for select to authenticated
  using ((select private.is_admin()));
-- É esta regra que autoriza um download: o servidor só entrega o ficheiro se conseguir registá-lo.
create policy downloads_insert on public.downloads for insert to authenticated
  with check (user_id = (select auth.uid()) and (
    (select private.is_admin())
    or exists (select 1 from public.clients c where c.user_id = (select auth.uid()) and c.active)));
