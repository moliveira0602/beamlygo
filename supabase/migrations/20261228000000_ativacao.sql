-- Beamly: pedidos de ativação. Corre depois dos limites (20261227000000_limites.sql).
-- A app (sem conta) pede a ativação e pergunta pela resposta; só um administrador aceita ou nega.

create table public.activation_requests (
  id uuid primary key, -- o mesmo identificador da instalação
  church_name text not null check (char_length(church_name) between 1 and 120),
  city text not null check (char_length(city) between 1 and 80),
  contact_name text not null check (char_length(contact_name) between 1 and 80),
  contact_email text not null check (char_length(contact_email) between 3 and 120),
  contact_phone text not null default '' check (char_length(contact_phone) <= 40),
  app_version text not null default '',
  platform text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  notified_at timestamptz
);
create index activation_requests_at_idx on public.activation_requests (requested_at desc);

create table private.activation_secrets (
  request_id uuid primary key references public.activation_requests (id) on delete cascade,
  secret_hash bytea not null
);

alter table public.activation_requests enable row level security;
alter table private.activation_secrets enable row level security;
revoke all on public.activation_requests from anon, authenticated;
revoke all on private.activation_secrets from public, anon, authenticated;
grant select, delete on public.activation_requests to authenticated;
grant update (status) on public.activation_requests to authenticated;
create policy activation_read on public.activation_requests for select to authenticated using ((select private.is_admin()));
create policy activation_update on public.activation_requests for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy activation_delete on public.activation_requests for delete to authenticated using ((select private.is_admin()));

create function private.stamp_decision() returns trigger
language plpgsql set search_path = ''
as $$ begin new.decided_at := case when new.status = 'pending' then null else now() end; return new; end $$;
create trigger stamp_decision before update of status on public.activation_requests
  for each row execute function private.stamp_decision();
-- o mesmo limite por endereço dos registos de instalações (5 por hora)
create trigger limit_activation_requests before insert on public.activation_requests
  for each row execute function private.limit_registrations();

create function private.owns_request(p_id uuid, p_secret text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.activation_secrets s
  where s.request_id = p_id and s.secret_hash = sha256(convert_to(p_secret, 'UTF8'))) $$;

-- As funções seguintes são SECURITY DEFINER de propósito: são a única porta para quem não tem conta,
-- e cada uma exige o segredo da própria instalação.
create function public.request_activation(p_id uuid, p_secret text, p_request jsonb) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  -- uma linha de texto, sem caracteres de controlo
  v_church text := left(trim(regexp_replace(coalesce(p_request ->> 'churchName', ''), '[[:cntrl:]]+', ' ', 'g')), 120);
  v_city text := left(trim(regexp_replace(coalesce(p_request ->> 'city', ''), '[[:cntrl:]]+', ' ', 'g')), 80);
  v_name text := left(trim(regexp_replace(coalesce(p_request ->> 'contactName', ''), '[[:cntrl:]]+', ' ', 'g')), 80);
  v_email text := left(trim(coalesce(p_request ->> 'email', '')), 120);
  v_phone text := left(trim(regexp_replace(coalesce(p_request ->> 'phone', ''), '[[:cntrl:]]+', ' ', 'g')), 40);
begin
  if p_id is null or coalesce(char_length(p_secret), 0) not between 32 and 128
     or p_request is null or jsonb_typeof(p_request) <> 'object' or octet_length(p_request::text) > 4000
     or v_church = '' or v_city = '' or v_name = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select status into v_status from public.activation_requests where id = p_id;
  if found then
    if not private.owns_request(p_id, p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
    -- corrigir os dados enquanto espera; uma decisão tomada não muda por aqui
    if v_status = 'pending' then
      update public.activation_requests set church_name = v_church, city = v_city, contact_name = v_name, contact_email = v_email, contact_phone = v_phone
      where id = p_id;
    end if;
    return v_status;
  end if;
  perform pg_advisory_xact_lock(hashtext('beamly_activation'));
  if (select count(*) from public.activation_requests where requested_at > now() - interval '1 hour') >= 30
     or (select count(*) from public.activation_requests where status = 'pending') >= 300 then
    raise exception 'try_later' using errcode = '53400';
  end if;
  -- prazo da política de privacidade: pedidos negados ou sem resposta saem ao fim de 12 meses
  delete from public.activation_requests where status <> 'approved' and requested_at < now() - interval '12 months';
  insert into public.activation_requests (id, church_name, city, contact_name, contact_email, contact_phone, app_version, platform)
  values (p_id, v_church, v_city, v_name, v_email, v_phone,
    left(regexp_replace(coalesce(p_request ->> 'appVersion', ''), '[^0-9A-Za-z.-]', '', 'g'), 20), left(regexp_replace(coalesce(p_request ->> 'platform', ''), '[^0-9a-z]', '', 'g'), 20));
  insert into private.activation_secrets values (p_id, sha256(convert_to(p_secret, 'UTF8')));
  return 'pending';
end $$;

create function public.activation_status(p_id uuid, p_secret text) returns text
language sql stable security definer set search_path = ''
as $$ select coalesce((select r.status from public.activation_requests r where r.id = p_id and private.owns_request(p_id, p_secret)), 'unknown') $$;

-- O site usa-a para enviar um só email por pedido: lê os dados e, depois de enviar, marca como avisado.
create function public.activation_notice(p_id uuid, p_secret text, p_sent boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.owns_request(p_id, p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_sent then
    update public.activation_requests set notified_at = now() where id = p_id and notified_at is null;
    return null;
  end if;
  return (select jsonb_build_object('church', church_name, 'city', city, 'contact', contact_name, 'platform', platform)
    from public.activation_requests where id = p_id and status = 'pending' and notified_at is null);
end $$;

-- "Apagar o que foi enviado" passa a apagar também o pedido de ativação.
create or replace function public.forget_installation(p_id uuid, p_secret text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.installations i using private.installation_secrets s
  where i.id = p_id and s.installation_id = i.id and s.secret_hash = sha256(convert_to(p_secret, 'UTF8'));
  delete from public.activation_requests r where r.id = p_id and private.owns_request(p_id, p_secret);
end $$;

revoke all on function private.stamp_decision(), private.owns_request(uuid, text) from public, anon, authenticated;
revoke all on function public.request_activation(uuid, text, jsonb), public.activation_status(uuid, text), public.activation_notice(uuid, text, boolean) from public, authenticated;
grant execute on function public.request_activation(uuid, text, jsonb), public.activation_status(uuid, text), public.activation_notice(uuid, text, boolean) to anon;
