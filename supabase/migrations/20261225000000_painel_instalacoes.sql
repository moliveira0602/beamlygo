-- Beamly: painel de instalações.
-- As apps (sem conta) só conseguem chamar report_status() e forget_installation().
-- Só utilizadores registados em public.admins leem os dados.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.installations (
  id uuid primary key,
  church_name text,
  city text,
  contact_name text,
  contact_email text,
  app_version text not null default '',
  platform text not null default '',
  os_release text not null default '',
  arch text not null default '',
  locale text not null default '',
  usage_mode text not null default '',
  health text not null default 'ok' check (health in ('ok', 'attention', 'critical')),
  issues jsonb not null default '[]',
  metrics jsonb not null default '{}',
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  -- campos só do administrador
  admin_label text check (char_length(admin_label) <= 120),
  admin_notes text check (char_length(admin_notes) <= 4000),
  archived boolean not null default false
);
create index installations_last_seen_idx on public.installations (last_seen desc);
create index installations_first_seen_idx on public.installations (first_seen);

-- O segredo de cada instalação (só o hash) fica fora do esquema exposto.
create table private.installation_secrets (
  installation_id uuid primary key references public.installations (id) on delete cascade,
  secret_hash bytea not null
);

create table public.reports (
  id bigint generated always as identity primary key,
  installation_id uuid not null references public.installations (id) on delete cascade,
  at timestamptz not null default now(),
  app_version text not null,
  health text not null,
  issues jsonb not null,
  metrics jsonb not null
);
create index reports_installation_at_idx on public.reports (installation_id, at desc);
create index reports_at_idx on public.reports (at);

create table public.events (
  id bigint generated always as identity primary key,
  installation_id uuid not null references public.installations (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('registered', 'version', 'health')),
  detail jsonb not null default '{}'
);
create index events_installation_at_idx on public.events (installation_id, at desc);
create index events_at_idx on public.events (at desc);

-- ───────── Quem é administrador ─────────
create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.admins a where a.user_id = (select auth.uid())) $$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

-- ───────── Permissões e RLS ─────────
alter table public.admins enable row level security;
alter table public.installations enable row level security;
alter table public.reports enable row level security;
alter table public.events enable row level security;
alter table private.installation_secrets enable row level security;

revoke all on public.admins, public.installations, public.reports, public.events from anon, authenticated;
grant select on public.admins, public.installations, public.reports, public.events to authenticated;
grant update (admin_label, admin_notes, archived) on public.installations to authenticated;
grant delete on public.installations to authenticated;

create policy admins_self on public.admins for select to authenticated using (user_id = (select auth.uid()));
create policy installations_read on public.installations for select to authenticated using ((select private.is_admin()));
create policy installations_update on public.installations for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy installations_delete on public.installations for delete to authenticated using ((select private.is_admin()));
create policy reports_read on public.reports for select to authenticated using ((select private.is_admin()));
create policy events_read on public.events for select to authenticated using ((select private.is_admin()));

-- ───────── Entrada de dados das apps ─────────
-- SECURITY DEFINER de propósito: é a única porta de escrita, para quem não tem conta.
-- Valida tudo, limita o tamanho e a frequência, e exige o segredo da própria instalação.
create function public.report_status(p_id uuid, p_secret text, p_report jsonb) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_hash bytea;
  v_known bytea;
  v_old public.installations%rowtype;
  v_health text := coalesce(p_report ->> 'health', 'ok');
  v_version text := left(coalesce(p_report ->> 'appVersion', ''), 20);
  v_issues jsonb;
  v_metrics jsonb;
begin
  if p_id is null or coalesce(char_length(p_secret), 0) not between 32 and 128
     or p_report is null or jsonb_typeof(p_report) <> 'object' or octet_length(p_report::text) > 8000
     or v_health not in ('ok', 'attention', 'critical') then
    raise exception 'invalid_report' using errcode = '22023';
  end if;
  v_hash := sha256(convert_to(p_secret, 'UTF8'));

  -- só códigos curtos e números: nunca texto livre nestes campos
  select coalesce(jsonb_agg(x.v), '[]') into v_issues from (
    select v from jsonb_array_elements_text(
      case when jsonb_typeof(p_report -> 'issues') = 'array' then p_report -> 'issues' else '[]'::jsonb end) as t(v)
    where v ~ '^[a-z_]{1,40}$' limit 20) x;
  select coalesce(jsonb_object_agg(m.key, m.value), '{}') into v_metrics
  from jsonb_each(case when jsonb_typeof(p_report -> 'metrics') = 'object' then p_report -> 'metrics' else '{}'::jsonb end) m
  where m.key in ('services', 'songs', 'media', 'mediaMissing', 'diskFreeGb', 'displays', 'remoteClients', 'uptimeMinutes')
    and jsonb_typeof(m.value) = 'number';

  select secret_hash into v_known from private.installation_secrets where installation_id = p_id;

  if v_known is null then
    -- trava registos em massa (a chave publicável é pública)
    perform pg_advisory_xact_lock(hashtext('beamly_register'));
    if (select count(*) from public.installations where first_seen > now() - interval '1 hour') >= 30 then
      raise exception 'try_later' using errcode = '53400';
    end if;
    insert into public.installations (id) values (p_id);
    insert into private.installation_secrets values (p_id, v_hash);
    insert into public.events (installation_id, kind, detail) values (p_id, 'registered', jsonb_build_object('version', v_version));
  else
    if v_known <> v_hash then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select * into v_old from public.installations where id = p_id for update;
    if v_old.last_seen > now() - interval '60 seconds' then
      return 'throttled';
    end if;
    if v_old.app_version <> v_version then
      insert into public.events (installation_id, kind, detail) values (p_id, 'version', jsonb_build_object('from', v_old.app_version, 'to', v_version));
    end if;
    if v_old.health <> v_health then
      insert into public.events (installation_id, kind, detail) values (p_id, 'health', jsonb_build_object('from', v_old.health, 'to', v_health, 'issues', v_issues));
    end if;
  end if;

  update public.installations set
    church_name = nullif(left(p_report ->> 'churchName', 120), ''),
    city = nullif(left(p_report ->> 'city', 80), ''),
    contact_name = nullif(left(p_report ->> 'contactName', 80), ''),
    contact_email = nullif(left(p_report ->> 'contactEmail', 120), ''),
    app_version = v_version,
    platform = left(coalesce(p_report ->> 'platform', ''), 20),
    os_release = left(coalesce(p_report ->> 'osRelease', ''), 40),
    arch = left(coalesce(p_report ->> 'arch', ''), 12),
    locale = left(coalesce(p_report ->> 'locale', ''), 10),
    usage_mode = left(coalesce(p_report ->> 'usageMode', ''), 20),
    health = v_health, issues = v_issues, metrics = v_metrics, last_seen = now()
  where id = p_id;

  insert into public.reports (installation_id, app_version, health, issues, metrics)
  values (p_id, v_version, v_health, v_issues, v_metrics);
  delete from public.reports where installation_id = p_id and at < now() - interval '90 days';
  return 'ok';
end $$;

-- A igreja pode apagar tudo o que enviou.
create function public.forget_installation(p_id uuid, p_secret text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.installations i using private.installation_secrets s
  where i.id = p_id and s.installation_id = i.id and s.secret_hash = sha256(convert_to(p_secret, 'UTF8'));
end $$;

revoke all on function public.report_status(uuid, text, jsonb), public.forget_installation(uuid, text) from public, authenticated;
grant execute on function public.report_status(uuid, text, jsonb), public.forget_installation(uuid, text) to anon;

-- ───────── Gráfico de atividade (respeita a RLS de quem chama) ─────────
create function public.daily_activity(p_days int default 30) returns table (day date, active bigint, with_problems bigint)
language sql stable security invoker set search_path = ''
as $$
  select d::date,
         count(distinct r.installation_id),
         count(distinct r.installation_id) filter (where r.health <> 'ok')
  from generate_series(current_date - (least(greatest(p_days, 1), 90) - 1), current_date, interval '1 day') d
  left join public.reports r on r.at >= d and r.at < d + interval '1 day'
  group by d order by d
$$;
revoke all on function public.daily_activity(int) from public, anon;
grant execute on function public.daily_activity(int) to authenticated;
