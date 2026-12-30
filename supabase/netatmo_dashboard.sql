-- Dashbordet: alt siden trenger ligger ferdig i én rad, som lages på nytt etter hver henting. Da koster et besøk nesten ingenting.
alter table netatmo.tilstand add column finregn_til timestamptz;
comment on column netatmo.tilstand.finregn_til is 'Siste måling fra regnmåleren med full oppløsning, også uten regn.';
update netatmo.tilstand set finregn_til = (select max(tid) from netatmo.regn_fin);

-- Ett døgns overlapp, for målinger som kommer sent.
create or replace function public.netatmo_regn_fin_start() returns bigint
language sql stable security definer set search_path to '' as $$
  select extract(epoch from coalesce((select finregn_til - interval '1 day' from netatmo.tilstand),
    (select min(x.tid) from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type = 'NAModule3')))::bigint
$$;

create function public.netatmo_regn_fin_til(p_til bigint) returns void
language sql security definer set search_path to '' as $$
  update netatmo.tilstand set finregn_til = greatest(finregn_til, to_timestamp(p_til)) where id
$$;

-- Værvarselet fra MET, time for time. Stedet er det avrundede området i netatmo.husk_valg og gis aldri ut.
create table netatmo.varsel (tid timestamptz primary key, temp real, fukt real, trykk real, vind real, vind_retning real, kast real, regn real);
comment on table netatmo.varsel is 'Vind i m/s, ikke km/t som i netatmo.malinger. regn gjelder timen etter tid.';
alter table netatmo.varsel enable row level security;

create function public.netatmo_varsel_sted() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('lat', lat, 'lon', lon, 'navn', met_navn) from netatmo.husk_valg
$$;

create function public.netatmo_varsel_lagre(p_timer jsonb) returns void
language sql security definer set search_path to '' as $$
  insert into netatmo.varsel select to_timestamp(k.tid), k.temp, k.fukt, k.trykk, k.vind, k.vind_retning, k.kast, k.regn
    from jsonb_to_recordset(p_timer) as k(tid bigint, temp real, fukt real, trykk real, vind real, vind_retning real, kast real, regn real)
  on conflict (tid) do update set temp = excluded.temp, fukt = excluded.fukt, trykk = excluded.trykk, vind = excluded.vind,
    vind_retning = excluded.vind_retning, kast = excluded.kast, regn = excluded.regn
$$;

create table netatmo.side (id boolean primary key default true check (id), data json not null);
alter table netatmo.side enable row level security;

create function netatmo.liste(p numeric[]) returns json
language sql immutable set search_path to '' as $$ select ('[' || array_to_string(p, ',', 'null') || ']')::json $$;

-- Time for time siden start, som heltall: tideler, og hele prosent og grader. Bare utvendige målinger og lufttrykket.
-- Målingene hører til nærmeste hele time. Regnet gjelder timen etter klokkeslettet.
create function netatmo.lag_side() returns void
language plpgsql security definer set search_path to '' as $$
begin
  insert into netatmo.side (data)
  with g as (
    select generate_series(date_trunc('hour', min(x.tid)), date_trunc('hour', now()), interval '1 hour') as t
    from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type = 'NAModule1'),
  v as (
    select date_trunc('hour', x.tid + interval '30 minutes') as t,
      avg(x.temp) filter (where m.type = 'NAModule1') as temp, min(x.temp) filter (where m.type = 'NAModule1') as tmin, max(x.temp) filter (where m.type = 'NAModule1') as tmax,
      avg(x.fukt) filter (where m.type = 'NAModule1') as fukt, avg(x.trykk) filter (where m.type = 'NAMain') as trykk,
      avg(x.vind) filter (where m.type = 'NAModule2') as vind, max(x.kast) filter (where m.type = 'NAModule2') as kast,
      degrees(atan2(avg(sin(radians(x.vind_retning))) filter (where m.type = 'NAModule2' and x.vind > 0), avg(cos(radians(x.vind_retning))) filter (where m.type = 'NAModule2' and x.vind > 0))) as retn,
      avg(x.temp) filter (where m.type = 'MET') as btemp, avg(x.fukt) filter (where m.type = 'MET') as bfukt, avg(x.trykk) filter (where m.type = 'MET') as btrykk,
      avg(x.vind) filter (where m.type = 'MET') as bvind
    from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type in ('NAMain', 'NAModule1', 'NAModule2', 'MET') group by 1),
  r as (
    select date_trunc('hour', o.tid) as t, sum(o.mm) filter (where not o.met) as regn, sum(o.mm) filter (where o.met) as bregn
    from netatmo.nedbor((select min(t) from g)) o group by 1),
  timer as (
    select json_build_object('start', extract(epoch from min(g.t))::bigint, 'n', count(*),
      'temp', netatmo.liste(array_agg(round(v.temp::numeric * 10) order by g.t)), 'tmin', netatmo.liste(array_agg(round(v.tmin::numeric * 10) order by g.t)), 'tmax', netatmo.liste(array_agg(round(v.tmax::numeric * 10) order by g.t)),
      'fukt', netatmo.liste(array_agg(round(v.fukt::numeric) order by g.t)), 'trykk', netatmo.liste(array_agg(round(v.trykk::numeric * 10) order by g.t)),
      'vind', netatmo.liste(array_agg(round(v.vind::numeric / 0.36) order by g.t)), 'kast', netatmo.liste(array_agg(round(v.kast::numeric / 0.36) order by g.t)),
      'retn', netatmo.liste(array_agg((round(v.retn::numeric) + 360) % 360 order by g.t)), 'regn', netatmo.liste(array_agg(round(r.regn::numeric * 10) order by g.t)),
      'btemp', netatmo.liste(array_agg(round(v.btemp::numeric * 10) order by g.t)), 'bfukt', netatmo.liste(array_agg(round(v.bfukt::numeric) order by g.t)),
      'btrykk', netatmo.liste(array_agg(round(v.btrykk::numeric * 10) order by g.t)), 'bvind', netatmo.liste(array_agg(round(v.bvind::numeric / 0.36) order by g.t)),
      'bregn', netatmo.liste(array_agg(round(r.bregn::numeric * 10) order by g.t))) as d
    from g left join v on v.t = g.t left join r on r.t = g.t),
  f as (
    select json_build_object('temp', netatmo.liste(array_agg(round(w.temp::numeric * 10) order by h.t)), 'fukt', netatmo.liste(array_agg(round(w.fukt::numeric) order by h.t)),
      'trykk', netatmo.liste(array_agg(round(w.trykk::numeric * 10) order by h.t)), 'vind', netatmo.liste(array_agg(round(w.vind::numeric * 10) order by h.t)),
      'kast', netatmo.liste(array_agg(round(w.kast::numeric * 10) order by h.t)), 'regn', netatmo.liste(array_agg(round(w.regn::numeric * 10) order by h.t))) as d
    from (select generate_series(date_trunc('hour', now()) + interval '1 hour', (select max(tid) from netatmo.varsel), interval '1 hour') as t) h left join netatmo.varsel w on w.tid = h.t)
  select json_build_object('timer', timer.d, 'varsel', f.d,
    'regn', (select coalesce(json_agg(json_build_array(extract(epoch from x.tid)::bigint, round(x.mm::numeric * 1000)::int) order by x.tid), '[]') from netatmo.regn_fin x))
  from timer, f
  on conflict (id) do update set data = excluded.data;
end $$;

create function public.netatmo_side_lag() returns void
language sql security definer set search_path to '' as $$ select netatmo.lag_side() $$;

create function public.netatmo_alt() returns json
language sql stable security definer set search_path to '' as $$ select data from netatmo.side $$;

revoke all on function netatmo.liste(numeric[]), netatmo.lag_side() from public;
revoke all on function public.netatmo_regn_fin_til(bigint), public.netatmo_varsel_sted(), public.netatmo_varsel_lagre(jsonb), public.netatmo_side_lag(), public.netatmo_alt() from public, anon, authenticated;
grant execute on function public.netatmo_regn_fin_til(bigint), public.netatmo_varsel_sted(), public.netatmo_varsel_lagre(jsonb), public.netatmo_side_lag() to service_role;
grant execute on function public.netatmo_alt() to anon, authenticated, service_role;

-- Ikke lenger i bruk: netatmo.hent_finregn(). Regnet hentes nå sammen med de andre målingene.
