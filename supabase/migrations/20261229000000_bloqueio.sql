-- Beamly: bloquear o acesso de uma instalação. Corre depois da ativação (20261228000000_ativacao.sql).
-- Só um administrador bloqueia e desbloqueia. A app pergunta apenas pelo seu próprio identificador.

create table public.blocked_installations (
  id uuid primary key, -- o identificador da instalação; fica mesmo que os dados dela sejam apagados
  blocked_at timestamptz not null default now()
);
alter table public.blocked_installations enable row level security;
revoke all on public.blocked_installations from anon, authenticated;
grant select, insert, delete on public.blocked_installations to authenticated;
create policy blocked_read on public.blocked_installations for select to authenticated using ((select private.is_admin()));
create policy blocked_insert on public.blocked_installations for insert to authenticated with check ((select private.is_admin()));
create policy blocked_delete on public.blocked_installations for delete to authenticated using ((select private.is_admin()));

-- SECURITY DEFINER de propósito: a app não tem conta. O identificador é um UUID aleatório e a resposta é só sim ou não.
create function public.installation_blocked(p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.blocked_installations b where b.id = p_id) $$;
revoke all on function public.installation_blocked(uuid) from public, authenticated;
grant execute on function public.installation_blocked(uuid) to anon;
