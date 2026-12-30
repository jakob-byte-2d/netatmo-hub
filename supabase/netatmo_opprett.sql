-- Netatmo-huben i «Alt mulig». Alt ligger i skjemaet netatmo og funksjonene public.netatmo_*.
-- Skjemaet er ikke åpent i API-et. Siden har ingen innlogging, så netatmo_naa og netatmo_historikk kan leses av alle.
-- Alt annet er bare for hentefunksjonen (service_role).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create schema netatmo;
revoke all on schema netatmo from public;

create table netatmo.moduler (
  id integer primary key generated always as identity,
  netatmo_id text not null unique,
  type text not null,
  navn text not null,
  batteri integer,
  naabar boolean not null default true,
  trend_temp text,
  trend_trykk text,
  sett_tid timestamptz not null default now()
);
comment on table netatmo.moduler is 'Stasjonen og modulene. netatmo_id er MAC-adressen og skal aldri ut til nettsiden.';

create table netatmo.malinger (
  modul integer not null references netatmo.moduler(id) on delete cascade,
  tid timestamptz not null,
  temp real,
  fukt real,
  co2 real,
  stoy real,
  trykk real,
  regn_1t real,
  regn_dag real,
  vind real,
  vind_retning real,
  kast real,
  kast_retning real,
  primary key (modul, tid)
);
comment on table netatmo.malinger is 'Én rad per modul per måling. Vind og kast i km/t, regn i mm. regn_dag er summen så langt i dag fra Netatmo.';

create table netatmo.tilstand (
  id boolean primary key default true check (id),
  laast_til timestamptz,
  sist_ok timestamptz,
  sist_forsok timestamptz,
  feil text
);
insert into netatmo.tilstand default values;

alter table netatmo.moduler enable row level security;
alter table netatmo.malinger enable row level security;
alter table netatmo.tilstand enable row level security;

-- Nøkkelen cron-jobben bruker mot hentefunksjonen. Den lages her og finnes bare i Vault.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'netatmo_cron', 'Cron-jobben til Netatmo-huben');

-- Starter en henting: sjekker nøkkelen, låser i to minutter og gir tilbake tokenet.
create function public.netatmo_start(p_nokkel text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_token text;
begin
  if not exists (select 1 from vault.decrypted_secrets s where s.name = 'netatmo_cron' and s.decrypted_secret = p_nokkel) then
    return jsonb_build_object('status', 'nekt');
  end if;
  update netatmo.tilstand set laast_til = now() + interval '2 minutes', sist_forsok = now()
    where id and (laast_til is null or laast_til < now());
  if not found then return jsonb_build_object('status', 'opptatt'); end if;
  select s.decrypted_secret into v_token from vault.decrypted_secrets s where s.name = 'netatmo_token';
  return jsonb_build_object('status', 'ok', 'token', v_token::jsonb);
end $$;

-- Netatmo bytter refresh token hver gang, og det gamle slutter å virke. Derfor lagres det nye med en gang.
create function public.netatmo_token_lagre(p_token jsonb) returns void
language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  select s.id into v_id from vault.secrets s where s.name = 'netatmo_token';
  if v_id is null then
    perform vault.create_secret(p_token::text, 'netatmo_token', 'Innloggingen til Netatmo');
  else
    perform vault.update_secret(v_id, p_token::text);
  end if;
end $$;

create function public.netatmo_lagre(p_moduler jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_antall integer;
begin
  insert into netatmo.moduler as m (netatmo_id, type, navn, batteri, naabar, trend_temp, trend_trykk)
    select x.netatmo_id, x.type, x.navn, x.batteri, x.naabar, x.trend_temp, x.trend_trykk
    from jsonb_to_recordset(p_moduler) as x(netatmo_id text, type text, navn text, batteri integer, naabar boolean, trend_temp text, trend_trykk text)
  on conflict (netatmo_id) do update set type = excluded.type, navn = excluded.navn, batteri = excluded.batteri, naabar = excluded.naabar,
    trend_temp = excluded.trend_temp, trend_trykk = excluded.trend_trykk, sett_tid = now();

  insert into netatmo.malinger (modul, tid, temp, fukt, co2, stoy, trykk, regn_1t, regn_dag, vind, vind_retning, kast, kast_retning)
    select m.id, to_timestamp(k.tid), k.temp, k.fukt, k.co2, k.stoy, k.trykk, k.regn_1t, k.regn_dag, k.vind, k.vind_retning, k.kast, k.kast_retning
    from jsonb_array_elements(p_moduler) as e(v)
    join netatmo.moduler m on m.netatmo_id = e.v->>'netatmo_id'
    cross join lateral jsonb_to_record(e.v->'maling') as k(tid bigint, temp real, fukt real, co2 real, stoy real, trykk real,
      regn_1t real, regn_dag real, vind real, vind_retning real, kast real, kast_retning real)
    where jsonb_typeof(e.v->'maling') = 'object' and k.tid is not null
  on conflict (modul, tid) do nothing;
  get diagnostics v_antall = row_count;
  return v_antall;
end $$;

create function public.netatmo_ferdig(p_feil text default null) returns void
language sql security definer set search_path to '' as $$
  update netatmo.tilstand set laast_til = null, feil = p_feil, sist_ok = case when p_feil is null then now() else sist_ok end where id
$$;

-- Siste måling per modul, med høyest og lavest så langt i dag.
create function public.netatmo_naa() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'sist_ok', t.sist_ok,
    'feil', t.feil is not null,
    'moduler', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'type', m.type, 'navn', m.navn, 'batteri', m.batteri, 'naabar', m.naabar,
        'trend_temp', m.trend_temp, 'trend_trykk', m.trend_trykk,
        'siste', to_jsonb(s) - 'modul', 'dag', to_jsonb(d)) order by m.id), '[]')
      from netatmo.moduler m
      left join lateral (select * from netatmo.malinger x where x.modul = m.id order by x.tid desc limit 1) s on true
      left join lateral (
        select min(x.temp) as temp_min, max(x.temp) as temp_maks, max(x.kast) as kast_maks
        from netatmo.malinger x where x.modul = m.id and x.tid >= date_trunc('day', now(), 'Europe/Oslo')) d on true
      where m.sett_tid > now() - interval '30 days'))
  from netatmo.tilstand t
$$;

-- p_periode: dogn, uke, maned eller aar. Faste valg, så ingen kan be om tunge spørringer.
create function public.netatmo_historikk(p_periode text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_fra timestamptz; v_steg interval; v_regn text;
begin
  case p_periode
    when 'dogn' then v_fra := now() - interval '24 hours'; v_steg := '10 minutes'; v_regn := 'hour';
    when 'uke' then v_fra := (date_trunc('day', now() at time zone 'Europe/Oslo') - interval '6 days') at time zone 'Europe/Oslo'; v_steg := '1 hour'; v_regn := 'day';
    when 'maned' then v_fra := (date_trunc('day', now() at time zone 'Europe/Oslo') - interval '29 days') at time zone 'Europe/Oslo'; v_steg := '3 hours'; v_regn := 'day';
    when 'aar' then v_fra := (date_trunc('month', now() at time zone 'Europe/Oslo') - interval '11 months') at time zone 'Europe/Oslo'; v_steg := '1 day'; v_regn := 'month';
    else raise exception 'Ukjent periode' using errcode = '22023';
  end case;
  return jsonb_build_object(
    'fra', extract(epoch from v_fra)::bigint, 'til', extract(epoch from now())::bigint, 'steg', extract(epoch from v_steg)::bigint, 'regnsteg', v_regn,
    'serier', (select coalesce(jsonb_object_agg(q.modul, q.punkter), '{}') from (
      select b.modul, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('t', extract(epoch from b.t)::bigint, 'temp', round(b.temp::numeric, 1),
          'fukt', round(b.fukt::numeric), 'co2', round(b.co2::numeric), 'trykk', round(b.trykk::numeric, 1),
          'vind', round(b.vind::numeric, 1), 'kast', round(b.kast::numeric, 1))) order by b.t) as punkter
      from (select x.modul, date_bin(v_steg, x.tid, timestamptz '2020-01-01 00:00+01') as t, avg(x.temp) temp, avg(x.fukt) fukt, avg(x.co2) co2,
              avg(x.trykk) trykk, avg(x.vind) vind, max(x.kast) kast
            from netatmo.malinger x join netatmo.moduler m on m.id = x.modul
            where x.tid >= v_fra and m.type <> 'NAModule3' group by 1, 2) b
      group by b.modul) q),
    -- regn_dag er en teller som nullstilles ved midnatt. Økningen fra forrige måling er regnet som falt.
    'regn', (select coalesce(jsonb_agg(jsonb_build_object('t', extract(epoch from r.t)::bigint, 'mm', round(r.mm::numeric, 1)) order by r.t), '[]') from (
      select date_trunc(v_regn, o.tid, 'Europe/Oslo') as t, sum(o.mm) as mm from (
        select x.tid, case
            when lag(x.regn_dag) over w is null or x.regn_dag < lag(x.regn_dag) over w then x.regn_dag
            when date_trunc('day', x.tid, 'Europe/Oslo') <> date_trunc('day', lag(x.tid) over w, 'Europe/Oslo')
              and x.tid - lag(x.tid) over w > interval '30 minutes' then x.regn_dag
            else x.regn_dag - lag(x.regn_dag) over w end as mm
        from netatmo.malinger x join netatmo.moduler m on m.id = x.modul
        where m.type = 'NAModule3' and x.regn_dag is not null and x.tid >= v_fra - interval '1 day'
        window w as (partition by x.modul order by x.tid)) o
      where o.tid >= v_fra group by 1) r));
end $$;

create function netatmo.kjor() returns bigint
language sql security definer set search_path to '' as $$
  select net.http_post(
    url := 'https://xgijzzboplladoshjhek.supabase.co/functions/v1/netatmo-hent',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-netatmo-cron', (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'netatmo_cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
$$;

revoke all on function netatmo.kjor() from public;
revoke all on function public.netatmo_start(text), public.netatmo_token_lagre(jsonb), public.netatmo_lagre(jsonb), public.netatmo_ferdig(text),
  public.netatmo_naa(), public.netatmo_historikk(text) from public, anon, authenticated;
grant execute on function public.netatmo_start(text), public.netatmo_token_lagre(jsonb), public.netatmo_lagre(jsonb), public.netatmo_ferdig(text) to service_role;
grant execute on function public.netatmo_naa(), public.netatmo_historikk(text) to anon, authenticated, service_role;
