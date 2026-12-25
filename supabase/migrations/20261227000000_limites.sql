-- Beamly: limites contra abuso. Corre depois da área de cliente.
-- Registos de instalações: no máximo 5 por hora de cada endereço (o total de 30 por hora mantém-se),
-- para que um só endereço não impeça as igrejas de se registarem. Downloads: 20 por hora por conta.

create table private.registration_sources (
  source bytea not null,
  at timestamptz not null default now()
);
create index registration_sources_idx on private.registration_sources (source, at);
-- o endereço nunca é guardado: só um resumo com uma chave que fica na base, e durante uma hora
create table private.source_salt (salt uuid not null default gen_random_uuid());
insert into private.source_salt default values;

create function private.limit_registrations() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  v_ip text := coalesce(v_headers ->> 'cf-connecting-ip', trim(regexp_replace(v_headers ->> 'x-forwarded-for', '^.*,', '')));
  v_source bytea;
begin
  if (select count(*) from public.installations) >= 5000 then
    raise exception 'try_later' using errcode = '53400';
  end if;
  if v_ip is null or v_ip = '' then return new; end if; -- sem pedido HTTP (SQL Editor)
  select sha256(convert_to(s.salt::text || v_ip, 'UTF8')) into v_source from private.source_salt s limit 1;
  delete from private.registration_sources where at < now() - interval '1 hour';
  if (select count(*) from private.registration_sources where source = v_source) >= 5 then
    raise exception 'try_later' using errcode = '53400';
  end if;
  insert into private.registration_sources (source) values (v_source);
  return new;
end $$;
create trigger limit_registrations before insert on public.installations
  for each row execute function private.limit_registrations();

create function private.limit_downloads() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('beamly_download'), hashtext(new.user_id::text));
  if (select count(*) from public.downloads where user_id = new.user_id and at > now() - interval '1 hour') >= 20 then
    raise exception 'too_many_downloads' using errcode = '53400';
  end if;
  return new;
end $$;
create trigger limit_downloads before insert on public.downloads
  for each row execute function private.limit_downloads();

revoke all on private.registration_sources, private.source_salt from public, anon, authenticated;
revoke all on function private.limit_registrations(), private.limit_downloads() from public, anon, authenticated;
