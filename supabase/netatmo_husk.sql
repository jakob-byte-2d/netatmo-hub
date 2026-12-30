-- Frost og vanning i huskelisten i Hjemmehub. Funksjonen netatmo-husk avgjør, databasen gir målingene og legger inn.
-- Hjemmehub endres ikke: påminnelsene er vanlige rader i hjem.oppgaver, og netatmo.husk husker hvilke som er våre.
create table netatmo.husk_valg (
  id boolean primary key default true check (id),
  lat numeric(5, 2) not null,
  lon numeric(5, 2) not null,
  met_navn text not null,
  frost_grense real not null default 1,
  frost_milde_dogn integer not null default 3,
  vann_regn_uke real not null default 10,
  vann_regn_varsel real not null default 5,
  vann_pause_dager integer not null default 7,
  vann_fra_mnd integer not null default 5,
  vann_til_mnd integer not null default 9
);
comment on table netatmo.husk_valg is 'Grensene for påminnelsene. Stedet er et avrundet område (to desimaler), aldri adressen, og skal ikke i repoet.';
comment on column netatmo.husk_valg.frost_grense is 'Varsle når natten kan bli så kald (°C) eller kaldere.';
comment on column netatmo.husk_valg.frost_milde_dogn is 'November til april varsles bare etter så mange døgn uten frost.';
comment on column netatmo.husk_valg.vann_regn_uke is 'Vann når det har regnet mindre enn dette (mm) siste sju døgn …';
comment on column netatmo.husk_valg.vann_regn_varsel is '… og det er meldt mindre enn dette (mm) de neste tre.';

create table netatmo.husk (
  oppgave uuid primary key,
  type text not null check (type in ('frost', 'vann')),
  dag date not null,
  laget_tid timestamptz not null default now()
);
comment on table netatmo.husk is 'Påminnelsene vi har lagt i hjem.oppgaver. Bare disse kan fjernes av seg selv.';
alter table netatmo.husk_valg enable row level security;
alter table netatmo.husk enable row level security;

-- null: feil nøkkel. Mangler egne målinger, brukes Blindern. regn_uke er null når ingen av dem har nok data.
create function public.netatmo_husk_start(p_nokkel text) returns jsonb
language sql stable security definer set search_path to '' as $$
  with regn as (
    select n.met, sum(n.mm) as mm, count(distinct date_trunc('hour', n.tid)) as timer from netatmo.nedbor(now() - interval '7 days') n group by n.met),
  temp as (
    select m.type = 'MET' as met, count(distinct date_trunc('hour', x.tid)) as timer,
      extract(epoch from now() - coalesce(max(x.tid) filter (where x.temp <= v.frost_grense), now() - interval '30 days')) / 3600 as siden
    from netatmo.malinger x join netatmo.moduler m on m.id = x.modul cross join netatmo.husk_valg v
    where m.type in ('NAModule1', 'MET') and x.tid > now() - make_interval(days => v.frost_milde_dogn) group by 1),
  vaare as (select h.*, o.id is not null and o.gjort_tid is null as apen, o.gjort_tid from netatmo.husk h left join hjem.oppgaver o on o.id = h.oppgave)
  select jsonb_build_object(
    'valg', to_jsonb(v) - 'id',
    'regn_uke', (select r.mm from regn r where r.timer >= 140 order by r.met limit 1),
    'timer_siden_frost', (select t.siden from temp t where t.timer >= v.frost_milde_dogn * 20 order by t.met limit 1),
    'frost_apen', (select max(h.dag) from vaare h where h.type = 'frost' and h.apen),
    'frost_sist', (select max(h.dag) from vaare h where h.type = 'frost'),
    'vann_apen', exists (select 1 from vaare h where h.type = 'vann' and h.apen),
    'dager_siden_vann', (select extract(epoch from now() - max(coalesce(h.gjort_tid, h.laget_tid))) / 86400 from vaare h where h.type = 'vann'))
  from netatmo.husk_valg v
  where exists (select 1 from vault.decrypted_secrets s where s.name = 'netatmo_cron' and s.decrypted_secret = p_nokkel)
$$;

create function public.netatmo_husk_lagre(p_nye jsonb, p_fjern text[]) returns void
language plpgsql security definer set search_path to '' as $$
declare r record; v_id uuid;
begin
  delete from hjem.oppgaver o using netatmo.husk h where h.oppgave = o.id and h.type = any(p_fjern) and o.gjort_tid is null;
  for r in select * from jsonb_to_recordset(p_nye) as x(type text, dag date, frist date, tekst text) loop
    insert into hjem.oppgaver (tekst, frist) values (r.tekst, r.frist) returning id into v_id;
    insert into netatmo.husk (oppgave, type, dag) values (v_id, r.type, r.dag);
  end loop;
end $$;

create function netatmo.husk_kjor() returns bigint
language sql security definer set search_path to '' as $$
  select net.http_post(
    url := 'https://xgijzzboplladoshjhek.supabase.co/functions/v1/netatmo-husk',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-netatmo-cron', (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'netatmo_cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
$$;

revoke all on function netatmo.husk_kjor() from public;
revoke all on function public.netatmo_husk_start(text), public.netatmo_husk_lagre(jsonb, text[]) from public, anon, authenticated;
grant execute on function public.netatmo_husk_start(text), public.netatmo_husk_lagre(jsonb, text[]) to service_role;

-- Etterpå, når netatmo-husk er rullet ut (verify_jwt av). Stedet fylles inn for hånd:
-- insert into netatmo.husk_valg (lat, lon, met_navn) values (…, …, '…');
-- select cron.schedule('netatmo-husk', '17 10,15 * * *', 'select netatmo.husk_kjor()'); -- kl. 11 og 16 om vinteren, 12 og 17 om sommeren
