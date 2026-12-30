-- Sammenligning med Blindern (SN18700, MET Norge). Timesverdier fra Frost, hentet av funksjonen netatmo-blindern.
-- Blindern ligger som to «moduler»: MET (været) og METREGN (nedbør per time). Vind lagres i km/t, som fra Netatmo.
alter table netatmo.malinger add column regn_mm real;
comment on column netatmo.malinger.regn_mm is 'Nedbør i timen rundt tid. Bare for Blindern. Netatmo har regn_dag.';
insert into netatmo.moduler (netatmo_id, type, navn) values ('SN18700', 'MET', 'Blindern'), ('SN18700-regn', 'METREGN', 'Blindern');

-- Hvor langt tilbake det skal hentes. null: feil nøkkel. Alt hentes til historikken rekker like langt som vår egen.
create function public.netatmo_blindern_start(p_nokkel text) returns bigint
language sql stable security definer set search_path to '' as $$
  select extract(epoch from case when b.min is null or b.min > e.min + interval '2 days' then e.min else least(now() - interval '3 days', b.maks - interval '1 hour') end)::bigint
  from (select min(x.tid) as min from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type not like 'MET%') e,
       (select min(x.tid) as min, max(x.tid) as maks from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type = 'MET') b
  where exists (select 1 from vault.decrypted_secrets s where s.name = 'netatmo_cron' and s.decrypted_secret = p_nokkel)
$$;

-- MET retter målinger i ettertid, så nye verdier erstatter gamle.
create function public.netatmo_blindern_lagre(p_vaer jsonb, p_regn jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_a integer; v_b integer;
begin
  insert into netatmo.malinger (modul, tid, temp, fukt, trykk, vind, vind_retning, kast)
    select m.id, to_timestamp(k.tid), k.temp, k.fukt, k.trykk, k.vind, k.vind_retning, k.kast
    from netatmo.moduler m cross join jsonb_to_recordset(p_vaer) as k(tid bigint, temp real, fukt real, trykk real, vind real, vind_retning real, kast real)
    where m.type = 'MET'
  on conflict (modul, tid) do update set temp = excluded.temp, fukt = excluded.fukt, trykk = excluded.trykk, vind = excluded.vind,
    vind_retning = excluded.vind_retning, kast = excluded.kast;
  get diagnostics v_a = row_count;
  insert into netatmo.malinger (modul, tid, regn_mm)
    select m.id, to_timestamp(k.tid), k.regn_mm from netatmo.moduler m cross join jsonb_to_recordset(p_regn) as k(tid bigint, regn_mm real) where m.type = 'METREGN'
  on conflict (modul, tid) do update set regn_mm = excluded.regn_mm;
  get diagnostics v_b = row_count;
  return v_a + v_b;
end $$;

-- Nedbør siden p_fra. Netatmos regn_dag er en teller som nullstilles ved midnatt, så økningen fra forrige måling er det som har falt.
create function netatmo.nedbor(p_fra timestamptz) returns table (met boolean, tid timestamptz, mm real)
language sql stable set search_path to '' as $$
  select o.met, o.tid, o.mm from (
    select m.type = 'METREGN' as met, x.tid, case
        when m.type = 'METREGN' then x.regn_mm
        when lag(x.regn_dag) over w is null or x.regn_dag < lag(x.regn_dag) over w then x.regn_dag
        when date_trunc('day', x.tid, 'Europe/Oslo') <> date_trunc('day', lag(x.tid) over w, 'Europe/Oslo')
          and x.tid - lag(x.tid) over w > interval '30 minutes' then x.regn_dag
        else x.regn_dag - lag(x.regn_dag) over w end as mm
    from netatmo.malinger x join netatmo.moduler m on m.id = x.modul
    where (m.type = 'METREGN' or (m.type = 'NAModule3' and x.regn_dag is not null)) and x.tid >= p_fra - interval '1 day'
    window w as (partition by x.modul order by x.tid)) o
  where o.tid >= p_fra
$$;

-- Snitt hjemme og på Blindern, regnet bare av timene der begge har målt. Verdiene fra MET gjelder hel time, så våre avrundes til nærmeste.
create function netatmo.sammenlign(p_fra timestamptz) returns jsonb
language sql stable set search_path to '' as $$
  with timer as (
    select date_trunc('hour', x.tid + interval '30 minutes') as t,
      avg(x.temp) filter (where m.type = 'NAModule1') as temp_h, avg(x.temp) filter (where m.type = 'MET') as temp_b,
      avg(x.fukt) filter (where m.type = 'NAModule1') as fukt_h, avg(x.fukt) filter (where m.type = 'MET') as fukt_b,
      avg(x.trykk) filter (where m.type = 'NAMain') as trykk_h, avg(x.trykk) filter (where m.type = 'MET') as trykk_b,
      avg(x.vind) filter (where m.type = 'NAModule2') as vind_h, avg(x.vind) filter (where m.type = 'MET') as vind_b
    from netatmo.malinger x join netatmo.moduler m on m.id = x.modul
    where x.tid >= p_fra and m.type in ('NAModule1', 'NAModule2', 'NAMain', 'MET') group by 1),
  regn as (
    select sum(o.mm) filter (where not o.met) as h, sum(o.mm) filter (where o.met) as b from netatmo.nedbor(p_fra) o group by date_trunc('hour', o.tid)),
  par as (
    select 1 as nr, 'temp' as hva, avg(temp_h) as h, avg(temp_b) as b, count(*) as n from timer where temp_h is not null and temp_b is not null
    union all select 2, 'regn', sum(h), sum(b), count(*) from regn where h is not null and b is not null
    union all select 3, 'vind', avg(vind_h), avg(vind_b), count(*) from timer where vind_h is not null and vind_b is not null
    union all select 4, 'fukt', avg(fukt_h), avg(fukt_b), count(*) from timer where fukt_h is not null and fukt_b is not null
    union all select 5, 'trykk', avg(trykk_h), avg(trykk_b), count(*) from timer where trykk_h is not null and trykk_b is not null)
  select coalesce(jsonb_agg(jsonb_build_object('hva', hva, 'hjemme', round(h::numeric, 2), 'blindern', round(b::numeric, 2), 'timer', n) order by nr), '[]') from par where n > 0
$$;

-- Siste måling per utvendig modul, med høyest og lavest så langt i dag. Innemålingene gis aldri ut (Jakob, 30.12.2026).
-- Bare lufttrykket tas med fra innemodulen, for det beskriver været.
create or replace function public.netatmo_naa() returns jsonb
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
      where m.type in ('NAModule1', 'NAModule2', 'NAModule3') and m.sett_tid > now() - interval '30 days'),
    'trykk', (select jsonb_build_object('tid', x.tid, 'trykk', x.trykk, 'trend', m.trend_trykk) from netatmo.malinger x join netatmo.moduler m on m.id = x.modul
      where m.type = 'NAMain' and x.trykk is not null and x.tid > now() - interval '45 minutes' order by x.tid desc limit 1),
    'blindern', (select to_jsonb(x) - 'modul' from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type = 'MET' order by x.tid desc limit 1))
  from netatmo.tilstand t
$$;

-- p_periode: dogn, uke, maned eller aar. Faste valg, så ingen kan be om tunge spørringer.
create or replace function public.netatmo_historikk(p_periode text) returns jsonb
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
          'fukt', round(b.fukt::numeric),
          'vind', round(b.vind::numeric, 1), 'kast', round(b.kast::numeric, 1))) order by b.t) as punkter
      from (select x.modul, date_bin(v_steg, x.tid, timestamptz '2020-01-01 00:00+01') as t, avg(x.temp) temp, avg(x.fukt) fukt,
              avg(x.vind) vind, max(x.kast) kast
            from netatmo.malinger x join netatmo.moduler m on m.id = x.modul
            where x.tid >= v_fra and m.type in ('NAModule1', 'NAModule2') group by 1, 2) b
      group by b.modul) q),
    'trykk', (select coalesce(jsonb_agg(jsonb_build_object('t', extract(epoch from b.t)::bigint, 'trykk', round(b.trykk::numeric, 1)) order by b.t), '[]')
      from (select date_bin(v_steg, x.tid, timestamptz '2020-01-01 00:00+01') as t, avg(x.trykk) trykk
            from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type = 'NAMain' and x.trykk is not null and x.tid >= v_fra group by 1) b),
    'regn', (select coalesce(jsonb_agg(jsonb_build_object('t', extract(epoch from r.t)::bigint, 'mm', round(r.mm::numeric, 1)) order by r.t), '[]')
      from (select date_trunc(v_regn, o.tid, 'Europe/Oslo') as t, sum(o.mm) as mm from netatmo.nedbor(v_fra) o where not o.met group by 1) r),
    'blindern', jsonb_build_object(
      'punkter', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('t', extract(epoch from b.t)::bigint, 'temp', round(b.temp::numeric, 1),
          'fukt', round(b.fukt::numeric), 'trykk', round(b.trykk::numeric, 1), 'vind', round(b.vind::numeric, 1), 'kast', round(b.kast::numeric, 1))) order by b.t), '[]')
        from (select date_bin(v_steg, x.tid, timestamptz '2020-01-01 00:00+01') as t, avg(x.temp) temp, avg(x.fukt) fukt, avg(x.trykk) trykk, avg(x.vind) vind, max(x.kast) kast
              from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type = 'MET' and x.tid >= v_fra group by 1) b),
      'regn', (select coalesce(jsonb_agg(jsonb_build_object('t', extract(epoch from r.t)::bigint, 'mm', round(r.mm::numeric, 1)) order by r.t), '[]')
        from (select date_trunc(v_regn, o.tid, 'Europe/Oslo') as t, sum(o.mm) as mm from netatmo.nedbor(v_fra) o where o.met group by 1) r)),
    'sammenlign', netatmo.sammenlign(v_fra));
end $$;

create function netatmo.hent_blindern() returns bigint
language sql security definer set search_path to '' as $$
  select net.http_post(
    url := 'https://xgijzzboplladoshjhek.supabase.co/functions/v1/netatmo-blindern',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-netatmo-cron', (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'netatmo_cron')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$$;

revoke all on function netatmo.nedbor(timestamptz), netatmo.sammenlign(timestamptz), netatmo.hent_blindern() from public;
revoke all on function public.netatmo_blindern_start(text), public.netatmo_blindern_lagre(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.netatmo_blindern_start(text), public.netatmo_blindern_lagre(jsonb, jsonb) to service_role;
